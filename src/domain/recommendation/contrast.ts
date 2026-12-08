import type { ScaleValue, Work } from "../catalog/types";
import { compareText } from "./math";
import { calculateAxisValueSimilarity } from "./similarity";

export const CONTRAST_AXIS_IDS = [
  "pacing",
  "comedy",
  "darkness",
  "mentalStress",
  "romance",
] as const;

export type ContrastAxisId = (typeof CONTRAST_AXIS_IDS)[number];

/** Observed work-to-work differences, independent of personalized score contributions. */
export type ContrastContribution = Readonly<{
  axisId: ContrastAxisId;
  sourceValue: ScaleValue;
  targetValue: ScaleValue;
  direction: "higher" | "lower";
  distance: number;
}>;

export type ContrastingWork = Readonly<{
  work: Work;
  observedCount: number;
  distance: number;
  contributions: readonly ContrastContribution[];
}>;

// Starting policy values from 02 §6.12; sparse results never relax these thresholds.
const MIN_OBSERVED_AXES = 3;
const MIN_CONTRAST_AXES = 2;
const MIN_RAW_DIFFERENCE = 2;
export const MAX_CONTRASTING_WORKS = 6;

export function rankContrastingWorks({
  source,
  candidates,
  excludedWorkIds = [],
}: Readonly<{
  source: Work;
  candidates: readonly Work[];
  excludedWorkIds?: readonly string[];
}>) {
  if (!source.eligibility.recommendationEligible) return [];
  const excluded = new Set([source.id, ...excludedWorkIds]);

  const ranked: Omit<ContrastingWork, "contributions">[] = [];
  for (const work of candidates) {
    if (!work.eligibility.recommendationEligible || excluded.has(work.id)) continue;
    let observedCount = 0;
    let contrastCount = 0;
    let totalDistance = 0;
    for (const axisId of CONTRAST_AXIS_IDS) {
      const from = source.axes[axisId];
      const to = work.axes[axisId];
      if (from.state !== "known" || to.state !== "known") continue;
      observedCount += 1;
      if (Math.abs(from.value - to.value) >= MIN_RAW_DIFFERENCE) contrastCount += 1;
      totalDistance += 1 - calculateAxisValueSimilarity(axisId, from.value, to.value);
    }
    if (observedCount >= MIN_OBSERVED_AXES && contrastCount >= MIN_CONTRAST_AXES) {
      ranked.push({ work, observedCount, distance: totalDistance / observedCount });
    }
  }

  return ranked.sort(
    (left, right) =>
      right.distance - left.distance ||
      right.observedCount - left.observedCount ||
      compareText(left.work.id, right.work.id),
  );
}

export function describeContrast(
  source: Work,
  match: Omit<ContrastingWork, "contributions">,
): ContrastingWork {
  const contributions: ContrastContribution[] = [];
  for (const axisId of CONTRAST_AXIS_IDS) {
    const from = source.axes[axisId];
    const to = match.work.axes[axisId];
    if (
      from.state !== "known" ||
      to.state !== "known" ||
      Math.abs(from.value - to.value) < MIN_RAW_DIFFERENCE
    ) {
      continue;
    }
    contributions.push({
      axisId,
      sourceValue: from.value,
      targetValue: to.value,
      distance: 1 - calculateAxisValueSimilarity(axisId, from.value, to.value),
      direction: to.value > from.value ? "higher" : "lower",
    });
  }
  // Stable sort keeps the documented axis order for equal distances and raw differences.
  contributions.sort(
    (left, right) =>
      right.distance - left.distance ||
      Math.abs(right.targetValue - right.sourceValue) -
        Math.abs(left.targetValue - left.sourceValue),
  );
  return { ...match, contributions };
}

export function selectContrastingWorks(
  input: Parameters<typeof rankContrastingWorks>[0],
): readonly ContrastingWork[] {
  return rankContrastingWorks(input)
    .slice(0, MAX_CONTRASTING_WORKS)
    .map((match) => describeContrast(input.source, match));
}
