import {
  ART_AXIS_IDS,
  GENRE_TAGS,
  NARRATIVE_AXIS_IDS,
  THEME_TAGS,
  TONE_AXIS_IDS,
} from "../catalog/constants";
import type {
  AxisId,
  CoverageGroup,
  GenreTag,
  ScaleValue,
  ThemeFactor,
  ThemeTag,
  Work,
} from "../catalog/types";
import { adjustScoreForCoverage, calculateAxisPairCoverage } from "./coverage";
import { GROUP_WEIGHTS, PRESENCE_SENSITIVE_AXIS_IDS } from "./constants";
import type { GroupSimilarityResult, SimilarityContribution, WorkSimilarityResult } from "./types";

type AxisCoverageGroup = Exclude<CoverageGroup, "genre" | "theme">;

function isPresenceSensitiveAxis(axisId: AxisId) {
  return PRESENCE_SENSITIVE_AXIS_IDS.some((candidate) => candidate === axisId);
}

function axisIdsForGroup(group: AxisCoverageGroup): readonly AxisId[] {
  switch (group) {
    case "narrative":
      return NARRATIVE_AXIS_IDS;
    case "tone":
      return TONE_AXIS_IDS;
    case "art":
      return ART_AXIS_IDS;
  }
}

export function calculateAxisValueSimilarity(axisId: AxisId, left: ScaleValue, right: ScaleValue) {
  let distance = Math.abs(left - right) / 4;
  if (isPresenceSensitiveAxis(axisId) && ((left === 0 && right > 0) || (right === 0 && left > 0))) {
    distance = Math.min(1, distance * 1.5);
  }
  return 1 - distance;
}

function axisGroupStats(left: Work, right: Work, group: AxisCoverageGroup) {
  const axisIds = axisIdsForGroup(group);
  const { coverage } = calculateAxisPairCoverage(left.axes, right.axes, axisIds);
  let totalWeight = 0;
  let weightedSimilarity = 0;
  for (const axisId of axisIds) {
    const a = left.axes[axisId];
    const b = right.axes[axisId];
    if (a.state !== "known" || b.state !== "known") continue;
    const weight = Math.min(a.confidence, b.confidence);
    totalWeight += weight;
    weightedSimilarity += calculateAxisValueSimilarity(axisId, a.value, b.value) * weight;
  }
  const rawScore = totalWeight === 0 ? 0.5 : weightedSimilarity / totalWeight;
  const { coverageScale, adjustedScore } = adjustScoreForCoverage(group, rawScore, coverage);
  return { totalWeight, rawScore, coverage, coverageScale, adjustedScore };
}

export function calculateAxisGroupSimilarity(
  left: Work,
  right: Work,
  group: AxisCoverageGroup,
): GroupSimilarityResult {
  const { totalWeight, rawScore, coverage, coverageScale, adjustedScore } = axisGroupStats(
    left,
    right,
    group,
  );
  const contributions: SimilarityContribution[] = [];
  if (totalWeight !== 0 && coverageScale !== 0) {
    for (const axisId of axisIdsForGroup(group)) {
      const a = left.axes[axisId];
      const b = right.axes[axisId];
      if (a.state !== "known" || b.state !== "known") continue;
      const value =
        (calculateAxisValueSimilarity(axisId, a.value, b.value) - 0.5) *
        (Math.min(a.confidence, b.confidence) / totalWeight) *
        GROUP_WEIGHTS[group] *
        coverageScale;
      if (value !== 0) contributions.push({ group, factorId: axisId, value });
    }
  }
  return { group, rawScore, coverage, coverageScale, adjustedScore, contributions };
}

function tagGroupStats<Tag extends GenreTag | ThemeTag>(
  group: "genre" | "theme",
  left: ReadonlyMap<Tag, number>,
  right: ReadonlyMap<Tag, number>,
) {
  const coverage = left.size === 0 || right.size === 0 ? 0 : 1;
  let union = 0;
  let intersection = 0;
  for (const [tag, a] of left) {
    const b = right.get(tag) ?? 0;
    union += Math.max(a, b);
    intersection += Math.min(a, b);
  }
  for (const [tag, b] of right) {
    if (!left.has(tag)) union += b;
  }
  const rawScore = union === 0 ? 0.5 : intersection / union;
  const { coverageScale, adjustedScore } = adjustScoreForCoverage(group, rawScore, coverage);
  return { union, rawScore, coverage, coverageScale, adjustedScore };
}

function calculateTagGroupSimilarity<Tag extends GenreTag | ThemeTag>(options: {
  group: "genre" | "theme";
  orderedTags: readonly Tag[];
  leftWeights: ReadonlyMap<Tag, number>;
  rightWeights: ReadonlyMap<Tag, number>;
}): GroupSimilarityResult {
  const { group, leftWeights, orderedTags, rightWeights } = options;
  const { union, rawScore, coverage, coverageScale, adjustedScore } = tagGroupStats(
    group,
    leftWeights,
    rightWeights,
  );
  const contributions: SimilarityContribution[] = [];
  if (union !== 0 && coverageScale !== 0) {
    for (const factorId of orderedTags) {
      const a = leftWeights.get(factorId) ?? 0;
      const b = rightWeights.get(factorId) ?? 0;
      const value =
        ((Math.min(a, b) - 0.5 * Math.max(a, b)) / union) * GROUP_WEIGHTS[group] * coverageScale;
      if (value !== 0) contributions.push({ group, factorId, value });
    }
  }
  return { group, rawScore, coverage, coverageScale, adjustedScore, contributions };
}

function genreWeights(genres: readonly GenreTag[]) {
  return new Map(genres.map((genre) => [genre, 1]));
}

function themeWeights(themes: readonly ThemeFactor[]) {
  const weights = new Map<ThemeTag, number>();
  for (const theme of themes) {
    weights.set(theme.id, Math.max(weights.get(theme.id) ?? 0, theme.centrality));
  }
  return weights;
}

export function calculateGenreGroupSimilarity(left: Work, right: Work) {
  return calculateTagGroupSimilarity({
    group: "genre",
    orderedTags: GENRE_TAGS,
    leftWeights: genreWeights(left.genres),
    rightWeights: genreWeights(right.genres),
  });
}

export function calculateThemeGroupSimilarity(left: Work, right: Work) {
  return calculateTagGroupSimilarity({
    group: "theme",
    orderedTags: THEME_TAGS,
    leftWeights: themeWeights(left.themes),
    rightWeights: themeWeights(right.themes),
  });
}

export function workSimilarity(left: Work, right: Work): WorkSimilarityResult {
  const genre = calculateGenreGroupSimilarity(left, right);
  const theme = calculateThemeGroupSimilarity(left, right);
  const narrative = calculateAxisGroupSimilarity(left, right, "narrative");
  const tone = calculateAxisGroupSimilarity(left, right, "tone");
  const art = calculateAxisGroupSimilarity(left, right, "art");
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

/** Reuse tag weights within one scoring operation. Build evidence only for displayed matches. */
export function prepareWorkSimilarityScorer() {
  const weights = new WeakMap<
    Work,
    { genre: Map<GenreTag, number>; theme: Map<ThemeTag, number> }
  >();
  function tags(work: Work) {
    const cached = weights.get(work);
    if (cached !== undefined) return cached;
    const prepared = { genre: genreWeights(work.genres), theme: themeWeights(work.themes) };
    weights.set(work, prepared);
    return prepared;
  }
  return (left: Work, right: Work) => {
    const a = tags(left);
    const b = tags(right);
    return weightedSimilarity(
      tagGroupStats("genre", a.genre, b.genre).adjustedScore,
      tagGroupStats("theme", a.theme, b.theme).adjustedScore,
      axisGroupStats(left, right, "narrative").adjustedScore,
      axisGroupStats(left, right, "tone").adjustedScore,
      axisGroupStats(left, right, "art").adjustedScore,
    );
  };
}
