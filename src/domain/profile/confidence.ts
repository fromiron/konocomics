import { isFactorBackedNegativeReason } from "./constants";
import type { UserWorkRecord } from "./types";
import { AXIS_IDS } from "../catalog/constants";
import type { Work } from "../catalog/types";

export type ConfidenceLevel = "high" | "normal" | "low";

function canonicalSum(values: readonly number[]) {
  const sorted = [...values].sort((left, right) => left - right);
  let total = 0;
  for (const value of sorted) total += value;
  return total;
}

function isPositiveAnchor(record: UserWorkRecord) {
  return record.reaction === "favorite" || record.reaction === "liked";
}

function hasFactorBackedReason(record: UserWorkRecord) {
  return [...(record.negativeReasons ?? []), ...(record.droppedReasons ?? [])].some(
    isFactorBackedNegativeReason,
  );
}

export function countPositiveAnchors(records: readonly UserWorkRecord[]) {
  return new Set(records.filter(isPositiveAnchor).map((record) => record.workId)).size;
}

export function countReasonedNegativeWorks(records: readonly UserWorkRecord[]) {
  return new Set(records.filter(hasFactorBackedReason).map((record) => record.workId)).size;
}

export function calculateConfidenceFromCounts(
  positiveAnchorCount: number,
  reasonedNegativeCount: number,
) {
  const anchorConfidence = Math.min(positiveAnchorCount / 8, 1) * 0.8;
  const negativeConfidence = Math.min(reasonedNegativeCount / 2, 1) * 0.2;
  return canonicalSum([anchorConfidence, negativeConfidence]);
}

export function calculateProfileConfidence(records: readonly UserWorkRecord[]) {
  return calculateConfidenceFromCounts(
    countPositiveAnchors(records),
    countReasonedNegativeWorks(records),
  );
}

export function calculateAverageFactorConfidence(work: Work) {
  const confidences: number[] = [];
  for (const axisId of AXIS_IDS) {
    const factor = work.axes[axisId];
    if (factor.state === "known") confidences.push(factor.confidence);
  }
  // The first entry per Theme counts once; `canonicalSum` makes the order irrelevant.
  const themeIds = new Set<string>();
  for (const theme of work.themes) {
    if (themeIds.has(theme.id)) continue;
    themeIds.add(theme.id);
    confidences.push(theme.confidence);
  }

  if (confidences.length === 0) {
    return 0;
  }

  return canonicalSum(confidences) / confidences.length;
}

export function calculateWorkConfidence(work: Work) {
  return canonicalSum([
    calculateAverageFactorConfidence(work) * 0.6,
    work.evidence.groupingConfidence * 0.2,
    work.evidence.sourceAgreement * 0.2,
  ]);
}

export function calculateRecommendationConfidence(
  profileConfidence: number,
  workConfidence: number,
) {
  return Math.sqrt(profileConfidence * workConfidence);
}

export function getConfidenceLevel(confidence: number): ConfidenceLevel {
  if (confidence >= 0.75) {
    return "high";
  }
  if (confidence >= 0.5) {
    return "normal";
  }
  return "low";
}

export type ProjectedProfileClarity = Readonly<{
  confidence: number;
  level: ConfidenceLevel;
  positiveAnchorCount: number;
  reasonedNegativeCount: number;
  anchorsToNextLevel: number | null;
}>;

export type ProfileClarityProjection = Readonly<{
  addedPositiveWorkIds: readonly string[];
  /** Unsaved negative works that carry at least one factor-backed reason. */
  addedReasonedNegativeWorkIds?: readonly string[];
  /** How many more positive works may still be added in this session. */
  additionalPositiveCapacity: number;
}>;

/**
 * Projects the profile confidence after adding not-yet-saved onboarding works, and how many more
 * positive works (within the remaining capacity) would move it to the next confidence level.
 */
export function projectProfileClarity(
  records: readonly UserWorkRecord[],
  {
    addedPositiveWorkIds,
    addedReasonedNegativeWorkIds = [],
    additionalPositiveCapacity,
  }: ProfileClarityProjection,
): ProjectedProfileClarity {
  const positiveAnchorCount = new Set([
    ...records.filter(isPositiveAnchor).map((record) => record.workId),
    ...addedPositiveWorkIds,
  ]).size;
  const reasonedNegativeCount = new Set([
    ...records.filter(hasFactorBackedReason).map((record) => record.workId),
    ...addedReasonedNegativeWorkIds,
  ]).size;
  const confidence = calculateConfidenceFromCounts(positiveAnchorCount, reasonedNegativeCount);
  const level = getConfidenceLevel(confidence);
  let anchorsToNextLevel: number | null = null;
  for (let extra = 1; extra <= additionalPositiveCapacity; extra += 1) {
    const nextLevel = getConfidenceLevel(
      calculateConfidenceFromCounts(positiveAnchorCount + extra, reasonedNegativeCount),
    );
    if (nextLevel !== level) {
      anchorsToNextLevel = extra;
      break;
    }
  }
  return { confidence, level, positiveAnchorCount, reasonedNegativeCount, anchorsToNextLevel };
}
