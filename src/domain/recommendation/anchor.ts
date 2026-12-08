import type { Work } from "../catalog/types";
import { REACTION_WEIGHTS } from "../profile/constants";
import type { Reaction } from "../profile/types";
import { CONSENSUS_BONUS_CAP, CONSENSUS_CLUSTER_THRESHOLD } from "./constants";
import { clamp, compareFloatingPoint, compareText, meetsFloatingPointThreshold } from "./math";
import { createSimilarityKernel, type SimilarityKernel } from "./similarity";
import type { WorkSimilarityResult } from "./types";

export type PositiveReaction = Extract<Reaction, "favorite" | "liked">;

export type PositiveAnchorInput = {
  work: Work;
  reaction: PositiveReaction;
};

export type SupporterMatch = {
  match: number;
  workId: string;
};

export type PositiveAnchorScoreResult = {
  appliedConsensusBonus: number;
  bestAnchorId: string;
  bestAnchorReactionWeight: number;
  bestAnchorSimilarity: WorkSimilarityResult;
  bestMatch: number;
  consensusBonus: number;
  positiveAnchorScore: number;
  support: number;
  supporterMatches: SupporterMatch[];
};

export type PositiveAnchorScorer = (candidate: Work) => PositiveAnchorScoreResult | null;

function normalizedAnchors(anchors: readonly PositiveAnchorInput[]) {
  const sorted = [...anchors].sort((left, right) => {
    const idOrder = compareText(left.work.id, right.work.id);
    if (idOrder !== 0) {
      return idOrder;
    }
    return REACTION_WEIGHTS[right.reaction] - REACTION_WEIGHTS[left.reaction];
  });
  const byWorkId = new Map<string, PositiveAnchorInput>();
  for (const anchor of sorted) {
    if (!byWorkId.has(anchor.work.id)) {
      byWorkId.set(anchor.work.id, anchor);
    }
  }
  return [...byWorkId.values()];
}

const SUPPORTER_LIMIT = 2;

/**
 * The strongest supporters: highest match first, floating-point ties by Work ID. `eligible` is in
 * Work ID order, so the first index inside a leader's tolerance is that tie's smallest ID.
 */
function strongestSupporters(eligible: readonly number[], matches: Float64Array) {
  const selected: number[] = [];
  while (selected.length < SUPPORTER_LIMIT) {
    let leader = -Infinity;
    for (const index of eligible) {
      if (matches[index]! > leader && !selected.includes(index)) leader = matches[index]!;
    }
    if (leader === -Infinity) break;
    for (const index of eligible) {
      if (selected.includes(index) || compareFloatingPoint(leader, matches[index]!) !== 0) continue;
      selected.push(index);
      if (selected.length === SUPPORTER_LIMIT) break;
    }
  }
  return selected;
}

export function preparePositiveAnchorScorer(
  anchors: readonly PositiveAnchorInput[],
  kernel: SimilarityKernel = createSimilarityKernel(),
): PositiveAnchorScorer {
  const positiveAnchors = normalizedAnchors(anchors);
  const compiled = positiveAnchors.map((anchor) => kernel.compile(anchor.work));
  const weights = positiveAnchors.map((anchor) => REACTION_WEIGHTS[anchor.reaction]);
  const supportersByBest = new Map<number, number[]>();
  // Scratch space reused across candidates; the scorer is synchronous.
  const matches = new Float64Array(positiveAnchors.length);

  function supportersOf(best: number) {
    let supporters = supportersByBest.get(best);
    if (supporters !== undefined) return supporters;
    supporters = [];
    for (let index = 0; index < positiveAnchors.length; index += 1) {
      if (
        index !== best &&
        meetsFloatingPointThreshold(
          kernel.score(compiled[best]!, compiled[index]!),
          CONSENSUS_CLUSTER_THRESHOLD,
        )
      ) {
        supporters.push(index);
      }
    }
    supportersByBest.set(best, supporters);
    return supporters;
  }

  return (candidate) => {
    if (positiveAnchors.length === 0) {
      return null;
    }

    const compiledCandidate = kernel.compile(candidate);
    let highestMatch = -Infinity;
    for (let index = 0; index < positiveAnchors.length; index += 1) {
      const match = kernel.score(compiledCandidate, compiled[index]!) * weights[index]!;
      matches[index] = match;
      highestMatch = Math.max(highestMatch, match);
    }
    // Anchors are already ordered by Work ID. The first within the leader cohort wins.
    let best = 0;
    while (
      best < positiveAnchors.length &&
      compareFloatingPoint(highestMatch, matches[best]!) !== 0
    ) {
      best += 1;
    }
    if (best === positiveAnchors.length) {
      return null;
    }

    const supporterMatches = strongestSupporters(supportersOf(best), matches).map<SupporterMatch>(
      (index) => ({ match: matches[index]!, workId: positiveAnchors[index]!.work.id }),
    );
    const bestMatch = matches[best]!;
    const support =
      supporterMatches.length === 0
        ? 0.5
        : supporterMatches.reduce((sum, supporter) => sum + supporter.match, 0) /
          supporterMatches.length;
    const consensusBonus = Math.min(CONSENSUS_BONUS_CAP, Math.max(0, support - 0.5) * 0.1);
    const positiveAnchorScore = clamp(bestMatch + consensusBonus, 0, 1);

    return {
      appliedConsensusBonus: positiveAnchorScore - bestMatch,
      bestAnchorId: positiveAnchors[best]!.work.id,
      bestAnchorReactionWeight: weights[best]!,
      bestAnchorSimilarity: kernel.similarity(compiledCandidate, compiled[best]!),
      bestMatch,
      consensusBonus,
      positiveAnchorScore,
      support,
      supporterMatches,
    };
  };
}

export function calculatePositiveAnchorScore(
  candidate: Work,
  anchors: readonly PositiveAnchorInput[],
): PositiveAnchorScoreResult | null {
  return preparePositiveAnchorScorer(anchors)(candidate);
}
