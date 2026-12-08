import type { Work } from "../catalog/types";
import { REACTION_WEIGHTS } from "../profile/constants";
import type { Reaction } from "../profile/types";
import { CONSENSUS_BONUS_CAP, CONSENSUS_CLUSTER_THRESHOLD } from "./constants";
import { clamp, compareFloatingPoint, compareText, meetsFloatingPointThreshold } from "./math";
import { prepareWorkSimilarityScorer, workSimilarity } from "./similarity";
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

type CandidateAnchorMatch = {
  anchor: PositiveAnchorInput;
  match: number;
  reactionWeight: number;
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

function sortMatchCohorts<Value>(
  values: readonly Value[],
  matchFor: (value: Value) => number,
  workIdFor: (value: Value) => string,
) {
  const byMatch = [...values].sort((left, right) => {
    const matchDifference = matchFor(right) - matchFor(left);
    return matchDifference === 0 ? compareText(workIdFor(left), workIdFor(right)) : matchDifference;
  });
  const sorted: Value[] = [];

  for (let index = 0; index < byMatch.length;) {
    const leader = byMatch[index];
    if (leader === undefined) {
      break;
    }
    let end = index + 1;
    while (end < byMatch.length) {
      const candidate = byMatch[end];
      if (
        candidate === undefined ||
        compareFloatingPoint(matchFor(leader), matchFor(candidate)) !== 0
      ) {
        break;
      }
      end += 1;
    }
    sorted.push(
      ...byMatch
        .slice(index, end)
        .sort((left, right) => compareText(workIdFor(left), workIdFor(right))),
    );
    index = end;
  }

  return sorted;
}

function calculatePositiveAnchorScoreWithPreparedAnchors(
  candidate: Work,
  positiveAnchors: readonly PositiveAnchorInput[],
  similarityScore: (left: Work, right: Work) => number,
  supporterIdsFor?: (best: Work) => ReadonlySet<string>,
): PositiveAnchorScoreResult | null {
  if (positiveAnchors.length === 0) {
    return null;
  }

  let highestMatch = -Infinity;
  const candidateMatches = positiveAnchors.map<CandidateAnchorMatch>((anchor) => {
    const reactionWeight = REACTION_WEIGHTS[anchor.reaction];
    const match = similarityScore(candidate, anchor.work) * reactionWeight;
    highestMatch = Math.max(highestMatch, match);
    return { anchor, match, reactionWeight };
  });
  // Anchors are already ordered by Work ID. The first within the leader cohort wins.
  const best = candidateMatches.find(
    ({ match }) => compareFloatingPoint(highestMatch, match) === 0,
  );
  if (best === undefined) {
    return null;
  }

  const preparedSupporterIds = supporterIdsFor?.(best.anchor.work);

  const supporterMatches = sortMatchCohorts(
    candidateMatches
      .filter(
        (candidateMatch) =>
          candidateMatch.anchor.work.id !== best.anchor.work.id &&
          (preparedSupporterIds?.has(candidateMatch.anchor.work.id) ??
            meetsFloatingPointThreshold(
              similarityScore(best.anchor.work, candidateMatch.anchor.work),
              CONSENSUS_CLUSTER_THRESHOLD,
            )),
      )
      .map<SupporterMatch>((candidateMatch) => ({
        match: candidateMatch.match,
        workId: candidateMatch.anchor.work.id,
      })),
    (supporter) => supporter.match,
    (supporter) => supporter.workId,
  ).slice(0, 2);
  const support =
    supporterMatches.length === 0
      ? 0.5
      : supporterMatches.reduce((sum, supporter) => sum + supporter.match, 0) /
        supporterMatches.length;
  const consensusBonus = Math.min(CONSENSUS_BONUS_CAP, Math.max(0, support - 0.5) * 0.1);
  const positiveAnchorScore = clamp(best.match + consensusBonus, 0, 1);

  return {
    appliedConsensusBonus: positiveAnchorScore - best.match,
    bestAnchorId: best.anchor.work.id,
    bestAnchorReactionWeight: best.reactionWeight,
    bestAnchorSimilarity: workSimilarity(candidate, best.anchor.work),
    bestMatch: best.match,
    consensusBonus,
    positiveAnchorScore,
    support,
    supporterMatches,
  };
}

export function preparePositiveAnchorScorer(
  anchors: readonly PositiveAnchorInput[],
): PositiveAnchorScorer {
  const positiveAnchors = normalizedAnchors(anchors);
  const supporterIdsByBestAnchorId = new Map<string, ReadonlySet<string>>();
  const similarityScore = prepareWorkSimilarityScorer();

  function supporterIdsFor(best: Work) {
    const cached = supporterIdsByBestAnchorId.get(best.id);
    if (cached !== undefined) return cached;
    const supporterIds = new Set<string>();
    for (const { work } of positiveAnchors) {
      if (
        work.id !== best.id &&
        (supporterIdsByBestAnchorId.get(work.id)?.has(best.id) ??
          meetsFloatingPointThreshold(similarityScore(best, work), CONSENSUS_CLUSTER_THRESHOLD))
      ) {
        supporterIds.add(work.id);
      }
    }
    supporterIdsByBestAnchorId.set(best.id, supporterIds);
    return supporterIds;
  }

  return (candidate) =>
    calculatePositiveAnchorScoreWithPreparedAnchors(
      candidate,
      positiveAnchors,
      similarityScore,
      supporterIdsFor,
    );
}

export function calculatePositiveAnchorScore(
  candidate: Work,
  anchors: readonly PositiveAnchorInput[],
): PositiveAnchorScoreResult | null {
  return calculatePositiveAnchorScoreWithPreparedAnchors(
    candidate,
    normalizedAnchors(anchors),
    prepareWorkSimilarityScorer(),
  );
}
