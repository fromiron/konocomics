import {
  ART_AXIS_IDS,
  AXIS_IDS,
  COVERAGE_THRESHOLDS,
  GENRE_TAGS,
  NARRATIVE_AXIS_IDS,
  THEME_TAGS,
  TONE_AXIS_IDS,
} from "../catalog/constants";
import type { AxisId, CoverageGroup, GenreTag, ScaleValue, ThemeTag, Work } from "../catalog/types";
import { adjustScoreForCoverage, calculateCoverageScale } from "./coverage";
import { GROUP_WEIGHTS, PRESENCE_SENSITIVE_AXIS_IDS } from "./constants";
import type { GroupSimilarityResult, SimilarityContribution, WorkSimilarityResult } from "./types";

function isPresenceSensitiveAxis(axisId: AxisId) {
  return PRESENCE_SENSITIVE_AXIS_IDS.some((candidate) => candidate === axisId);
}

type AxisCoverageGroup = Exclude<CoverageGroup, "genre" | "theme">;

export function calculateAxisValueSimilarity(axisId: AxisId, left: ScaleValue, right: ScaleValue) {
  let distance = Math.abs(left - right) / 4;
  if (isPresenceSensitiveAxis(axisId) && ((left === 0 && right > 0) || (right === 0 && left > 0))) {
    distance = Math.min(1, distance * 1.5);
  }
  return 1 - distance;
}

/*
 * Scoring compares tens of thousands of pairs per plan (candidates x anchors), so each Work is
 * compiled once into bit masks and a flat number array. Bit order is the canonical tag order and
 * AXIS_IDS order, which keeps contribution order and floating-point summation order.
 */
const SCALE_SIZE = 5;
const AXIS_COUNT = AXIS_IDS.length;

function axisMask(axisIds: readonly AxisId[]) {
  return axisIds.reduce((mask, axisId) => mask | (1 << AXIS_IDS.indexOf(axisId)), 0);
}

const AXIS_GROUPS = {
  narrative: { mask: axisMask(NARRATIVE_AXIS_IDS), threshold: COVERAGE_THRESHOLDS.narrative },
  tone: { mask: axisMask(TONE_AXIS_IDS), threshold: COVERAGE_THRESHOLDS.tone },
  art: { mask: axisMask(ART_AXIS_IDS), threshold: COVERAGE_THRESHOLDS.art },
} as const satisfies Record<AxisCoverageGroup, { mask: number; threshold: number }>;

// One value-similarity table per axis, indexed by [axis][left * 5 + right].
const SCALE_VALUES: readonly ScaleValue[] = [0, 1, 2, 3, 4];
const AXIS_VALUE_SIMILARITY = Float64Array.from(
  AXIS_IDS.flatMap((axisId) =>
    SCALE_VALUES.flatMap((left) =>
      SCALE_VALUES.map((right) => calculateAxisValueSimilarity(axisId, left, right)),
    ),
  ),
);

const GENRE_BITS = new Map<GenreTag, number>(GENRE_TAGS.map((tag, index) => [tag, 1 << index]));
const THEME_BITS = new Map<ThemeTag, number>(THEME_TAGS.map((tag, index) => [tag, 1 << index]));

export type CompiledWork = Readonly<{
  genres: number;
  themes: number;
  /** Themes whose centrality is 2; a subset of `themes`. */
  majorThemes: number;
  /** Axes that are not `notApplicable`, and the subset with a known value. */
  applicableAxes: number;
  knownAxes: number;
  /** Known values at [axis], their confidences at [AXIS_COUNT + axis]. */
  axes: Float64Array;
}>;

function compileWork(work: Work): CompiledWork {
  let genres = 0;
  for (const genre of work.genres) genres |= GENRE_BITS.get(genre) ?? 0;
  let themes = 0;
  let majorThemes = 0;
  for (const theme of work.themes) {
    const bit = THEME_BITS.get(theme.id) ?? 0;
    themes |= bit;
    if (theme.centrality === 2) majorThemes |= bit;
  }
  let applicableAxes = 0;
  let knownAxes = 0;
  const axes = new Float64Array(AXIS_COUNT * 2);
  for (let index = 0; index < AXIS_COUNT; index += 1) {
    const factor = work.axes[AXIS_IDS[index]!];
    if (factor.state === "notApplicable") continue;
    applicableAxes |= 1 << index;
    if (factor.state !== "known") continue;
    knownAxes |= 1 << index;
    axes[index] = factor.value;
    axes[AXIS_COUNT + index] = factor.confidence;
  }
  return { genres, themes, majorThemes, applicableAxes, knownAxes, axes };
}

function bitCount(value: number) {
  let bits = value - ((value >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

function lowestBitIndex(mask: number) {
  return 31 - Math.clz32(mask & -mask);
}

function tagCoverage(left: number, right: number) {
  return left === 0 || right === 0 ? 0 : 1;
}

/** Weighted union of two tag sets; `major` bits add the second unit of a central Theme. */
function tagUnion(left: number, right: number, leftMajor: number, rightMajor: number) {
  return bitCount(left | right) + bitCount(leftMajor | rightMajor);
}

function tagRawScore(
  union: number,
  left: number,
  right: number,
  leftMajor: number,
  rightMajor: number,
) {
  return union === 0 ? 0.5 : (bitCount(left & right) + bitCount(leftMajor & rightMajor)) / union;
}

function tagScore(
  group: "genre" | "theme",
  left: number,
  right: number,
  leftMajor: number,
  rightMajor: number,
) {
  // A side without tags has no coverage, which shrinks the score to neutral.
  if (left === 0 || right === 0) return 0.5;
  const union = tagUnion(left, right, leftMajor, rightMajor);
  const rawScore = tagRawScore(union, left, right, leftMajor, rightMajor);
  return 0.5 + (rawScore - 0.5) * calculateCoverageScale(group, 1);
}

function genreScore(left: CompiledWork, right: CompiledWork) {
  return tagScore("genre", left.genres, right.genres, 0, 0);
}

function themeScore(left: CompiledWork, right: CompiledWork) {
  return tagScore("theme", left.themes, right.themes, left.majorThemes, right.majorThemes);
}

function valueSimilarityAt(left: CompiledWork, right: CompiledWork, index: number) {
  // `| 0` keeps the table index an int32; the values are the integers 0..4.
  const row = index * SCALE_SIZE + (left.axes[index]! | 0);
  return AXIS_VALUE_SIMILARITY[row * SCALE_SIZE + (right.axes[index]! | 0)]!;
}

function pairWeight(left: CompiledWork, right: CompiledWork, index: number) {
  return Math.min(left.axes[AXIS_COUNT + index]!, right.axes[AXIS_COUNT + index]!);
}

/** The coverage-adjusted score only, without allocating: the hot path of every plan. */
function axisScore(left: CompiledWork, right: CompiledWork, group: AxisCoverageGroup) {
  const { mask, threshold } = AXIS_GROUPS[group];
  const observed = left.knownAxes & right.knownAxes & mask;
  if (observed === 0) return 0.5;
  let totalWeight = 0;
  let weightedSimilaritySum = 0;
  for (let rest = observed; rest !== 0; rest &= rest - 1) {
    const index = lowestBitIndex(rest);
    const weight = pairWeight(left, right, index);
    totalWeight += weight;
    weightedSimilaritySum += valueSimilarityAt(left, right, index) * weight;
  }
  if (totalWeight === 0) return 0.5;
  const coverage = bitCount(observed) / bitCount(left.applicableAxes & right.applicableAxes & mask);
  return 0.5 + (weightedSimilaritySum / totalWeight - 0.5) * Math.min(1, coverage / threshold);
}

function axisGroupResult(
  left: CompiledWork,
  right: CompiledWork,
  group: AxisCoverageGroup,
): GroupSimilarityResult {
  const { mask } = AXIS_GROUPS[group];
  const observed = left.knownAxes & right.knownAxes & mask;
  const expectedCount = bitCount(left.applicableAxes & right.applicableAxes & mask);
  let totalWeight = 0;
  let weightedSimilaritySum = 0;
  for (let rest = observed; rest !== 0; rest &= rest - 1) {
    const index = lowestBitIndex(rest);
    const weight = pairWeight(left, right, index);
    totalWeight += weight;
    weightedSimilaritySum += valueSimilarityAt(left, right, index) * weight;
  }
  const rawScore = totalWeight === 0 ? 0.5 : weightedSimilaritySum / totalWeight;
  const coverage = expectedCount === 0 ? 0 : bitCount(observed) / expectedCount;
  const { coverageScale, adjustedScore } = adjustScoreForCoverage(group, rawScore, coverage);
  const contributions: SimilarityContribution[] = [];
  if (totalWeight !== 0 && coverageScale !== 0) {
    for (let rest = observed; rest !== 0; rest &= rest - 1) {
      const index = lowestBitIndex(rest);
      const value =
        (valueSimilarityAt(left, right, index) - 0.5) *
        (pairWeight(left, right, index) / totalWeight) *
        GROUP_WEIGHTS[group] *
        coverageScale;
      if (value !== 0) contributions.push({ group, factorId: AXIS_IDS[index]!, value });
    }
  }
  return { group, rawScore, coverage, coverageScale, adjustedScore, contributions };
}

function tagGroupResult(
  group: "genre" | "theme",
  orderedTags: readonly (GenreTag | ThemeTag)[],
  left: number,
  right: number,
  leftMajor: number,
  rightMajor: number,
): GroupSimilarityResult {
  const union = tagUnion(left, right, leftMajor, rightMajor);
  const rawScore =
    union === 0 ? 0.5 : (bitCount(left & right) + bitCount(leftMajor & rightMajor)) / union;
  const coverage = tagCoverage(left, right);
  const { coverageScale, adjustedScore } = adjustScoreForCoverage(group, rawScore, coverage);
  const contributions: SimilarityContribution[] = [];
  if (union !== 0 && coverageScale !== 0) {
    // Only tags on either side can contribute; walk those bits from the lowest (canonical order).
    for (let rest = left | right; rest !== 0; rest &= rest - 1) {
      const index = lowestBitIndex(rest);
      const a = ((left >>> index) & 1) + ((leftMajor >>> index) & 1);
      const b = ((right >>> index) & 1) + ((rightMajor >>> index) & 1);
      const value =
        ((Math.min(a, b) - 0.5 * Math.max(a, b)) / union) * GROUP_WEIGHTS[group] * coverageScale;
      if (value !== 0) contributions.push({ group, factorId: orderedTags[index]!, value });
    }
  }
  return { group, rawScore, coverage, coverageScale, adjustedScore, contributions };
}

function genreGroupResult(left: CompiledWork, right: CompiledWork) {
  return tagGroupResult("genre", GENRE_TAGS, left.genres, right.genres, 0, 0);
}

function themeGroupResult(left: CompiledWork, right: CompiledWork) {
  return tagGroupResult(
    "theme",
    THEME_TAGS,
    left.themes,
    right.themes,
    left.majorThemes,
    right.majorThemes,
  );
}

function weightedSimilarity(
  genre: number,
  theme: number,
  narrative: number,
  tone: number,
  art: number,
) {
  return (
    genre * GROUP_WEIGHTS.genre +
    theme * GROUP_WEIGHTS.theme +
    narrative * GROUP_WEIGHTS.narrative +
    tone * GROUP_WEIGHTS.tone +
    art * GROUP_WEIGHTS.art
  );
}

function compiledScore(left: CompiledWork, right: CompiledWork) {
  return weightedSimilarity(
    genreScore(left, right),
    themeScore(left, right),
    axisScore(left, right, "narrative"),
    axisScore(left, right, "tone"),
    axisScore(left, right, "art"),
  );
}

function compiledSimilarity(left: CompiledWork, right: CompiledWork): WorkSimilarityResult {
  const genre = genreGroupResult(left, right);
  const theme = themeGroupResult(left, right);
  const narrative = axisGroupResult(left, right, "narrative");
  const tone = axisGroupResult(left, right, "tone");
  const art = axisGroupResult(left, right, "art");
  const groups = { genre, theme, narrative, tone, art };
  const contributions = [genre, theme, narrative, tone, art].flatMap(
    (result) => result.contributions,
  );
  const score = weightedSimilarity(
    genre.adjustedScore,
    theme.adjustedScore,
    narrative.adjustedScore,
    tone.adjustedScore,
    art.adjustedScore,
  );
  return { score, groups, contributions };
}

export function calculateAxisGroupSimilarity(left: Work, right: Work, group: AxisCoverageGroup) {
  return axisGroupResult(compileWork(left), compileWork(right), group);
}

export function calculateGenreGroupSimilarity(left: Work, right: Work) {
  return genreGroupResult(compileWork(left), compileWork(right));
}

export function calculateThemeGroupSimilarity(left: Work, right: Work) {
  return themeGroupResult(compileWork(left), compileWork(right));
}

export function workSimilarity(left: Work, right: Work): WorkSimilarityResult {
  return compiledSimilarity(compileWork(left), compileWork(right));
}

/**
 * Compiles each Work once within one scoring operation. Scores are allocation-free; build evidence
 * (`similarity`) only for matches that are shown or recorded.
 */
export function createSimilarityKernel() {
  const compiledByWork = new WeakMap<Work, CompiledWork>();
  function compile(work: Work) {
    let compiled = compiledByWork.get(work);
    if (compiled === undefined) {
      compiled = compileWork(work);
      compiledByWork.set(work, compiled);
    }
    return compiled;
  }
  return {
    compile,
    score: compiledScore,
    similarity: compiledSimilarity,
    themeScore,
    artScore: (left: CompiledWork, right: CompiledWork) => axisScore(left, right, "art"),
  };
}

export type SimilarityKernel = ReturnType<typeof createSimilarityKernel>;
