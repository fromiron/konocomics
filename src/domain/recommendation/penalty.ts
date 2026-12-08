import type { AxisId, ScaleValue, Work } from "../catalog/types";
import { FACTOR_BACKED_NEGATIVE_REASON_IDS } from "../profile/constants";
import type {
  FactorBackedNegativeReasonId,
  NegativeReasonId,
  UserWorkRecord,
} from "../profile/types";
import {
  FACTOR_PENALTY_AMOUNTS,
  FACTOR_PENALTY_CAP,
  FACTOR_PENALTY_GROUPS,
  VAGUE_PENALTY_WEIGHT,
} from "./constants";
import {
  compareFloatingPoint,
  compareText,
  meetsFloatingPointThreshold,
  ownRecordValue,
} from "./math";
import { createSimilarityKernel, type SimilarityKernel } from "./similarity";
import type { GroupContribution } from "./types";

type AxisNegativeReasonId = Exclude<
  FactorBackedNegativeReasonId,
  "artStyleDislike" | "genericStory"
>;

export type CalculateNegativePenaltiesInput = {
  candidate: Work;
  bestAnchor: Work;
  negativeRecords: readonly UserWorkRecord[];
  worksById: Readonly<Record<string, Work>>;
};

export type NegativePenaltyResult = {
  factorPenalty: number;
  vaguePenalty: number;
  totalPenalty: number;
  contributions: GroupContribution[];
  penaltiesApplied: NegativeReasonId[];
};

type TriggeredFactorPenalty = {
  reasonId: FactorBackedNegativeReasonId;
  sourceWorkIds: string[];
  nominalAmount: number;
};

function knownAxisValue(work: Work, axisId: AxisId) {
  const factor = work.axes[axisId];
  return factor.state === "known" ? factor.value : undefined;
}

function atMost(value: ScaleValue | undefined, threshold: ScaleValue) {
  return value !== undefined && value <= threshold;
}

function atLeast(value: ScaleValue | undefined, threshold: ScaleValue) {
  return value !== undefined && value >= threshold;
}

function matchesAxisReason(candidate: Work, reasonId: AxisNegativeReasonId) {
  const value = (axisId: AxisId) => knownAxisValue(candidate, axisId);

  switch (reasonId) {
    case "tooSlow":
      return atMost(value("pacing"), 1);
    case "tooRepetitiveProgression":
      return value("progression") === 4 && atMost(value("problemSolving"), 1);
    case "tooDark":
      return atLeast(value("darkness"), 3);
    case "tooStressful":
      return atLeast(value("mentalStress"), 3);
    case "tooMuchRomance":
      return atLeast(value("romance"), 3);
    case "tooMuchComedy":
      return atLeast(value("comedy"), 3);
    case "notEnoughSeriousness":
      return atMost(value("darkness"), 1) && atMost(value("mentalStress"), 1);
    case "tooComplex":
      return value("worldBuilding") === 4 || value("relationshipStructure") === 4;
    case "powerInflation":
      return value("progression") === 4;
  }
}

function normalizedReasons(record: UserWorkRecord) {
  return new Set<NegativeReasonId>([
    ...(record.negativeReasons ?? []),
    ...(record.droppedReasons ?? []),
  ]);
}

function collectReasonSources(negativeRecords: readonly UserWorkRecord[]) {
  const factorSources = new Map<FactorBackedNegativeReasonId, Set<string>>();
  const vagueSources = new Set<string>();

  for (const record of negativeRecords) {
    const reasons = normalizedReasons(record);

    for (const reasonId of FACTOR_BACKED_NEGATIVE_REASON_IDS) {
      if (!reasons.has(reasonId)) {
        continue;
      }
      const sourceIds = factorSources.get(reasonId) ?? new Set<string>();
      sourceIds.add(record.workId);
      factorSources.set(reasonId, sourceIds);
    }

    if (reasons.size === 1 && reasons.has("vagueDislike")) {
      vagueSources.add(record.workId);
    }
  }

  return { factorSources, vagueSources };
}

function matchedSourceIds(
  candidate: Work,
  reasonId: FactorBackedNegativeReasonId,
  sourceWorkIds: readonly string[],
  worksById: Readonly<Record<string, Work>>,
  kernel: SimilarityKernel,
) {
  if (reasonId === "artStyleDislike") {
    return sourceWorkIds.filter((workId) => {
      const source = ownRecordValue(worksById, workId);
      return (
        source !== undefined &&
        meetsFloatingPointThreshold(
          kernel.artScore(kernel.compile(candidate), kernel.compile(source)),
          0.75,
        )
      );
    });
  }

  if (reasonId === "genericStory") {
    return sourceWorkIds.filter((workId) => {
      const source = ownRecordValue(worksById, workId);
      return (
        source !== undefined &&
        meetsFloatingPointThreshold(
          kernel.themeScore(kernel.compile(candidate), kernel.compile(source)),
          0.7,
        )
      );
    });
  }

  return matchesAxisReason(candidate, reasonId) ? [...sourceWorkIds] : [];
}

function prepareVaguePenalty(
  sourceWorkIds: readonly string[],
  worksById: Readonly<Record<string, Work>>,
  kernel: SimilarityKernel,
) {
  // `sourceWorkIds` is sorted, so the first source inside the leader's tolerance wins a tie.
  const sources = sourceWorkIds.flatMap((sourceWorkId) => {
    const work = ownRecordValue(worksById, sourceWorkId);
    return work === undefined ? [] : [{ sourceWorkId, compiled: kernel.compile(work) }];
  });
  const scores = new Float64Array(sources.length);

  return (candidate: Work) => {
    if (sources.length === 0) return { amount: 0, sourceWorkId: undefined };
    const compiledCandidate = kernel.compile(candidate);
    let leader = -Infinity;
    for (let index = 0; index < sources.length; index += 1) {
      const score = kernel.score(compiledCandidate, sources[index]!.compiled);
      scores[index] = score;
      leader = Math.max(leader, score);
    }
    let best = 0;
    while (best < sources.length - 1 && compareFloatingPoint(leader, scores[best]!) !== 0) {
      best += 1;
    }
    const score = scores[best]!;
    return score <= 0
      ? { amount: 0, sourceWorkId: undefined }
      : { amount: score * VAGUE_PENALTY_WEIGHT, sourceWorkId: sources[best]!.sourceWorkId };
  };
}

export function prepareNegativePenaltyScorer(
  negativeRecords: readonly UserWorkRecord[],
  worksById: Readonly<Record<string, Work>>,
  kernel: SimilarityKernel = createSimilarityKernel(),
) {
  const { factorSources, vagueSources } = collectReasonSources(negativeRecords);
  const sourcesByReason = FACTOR_BACKED_NEGATIVE_REASON_IDS.flatMap((reasonId) => {
    const ids = factorSources.get(reasonId);
    return ids === undefined ? [] : [{ reasonId, ids: [...ids].sort(compareText) }];
  });
  const vagueSourceIds = [...vagueSources].sort(compareText);
  const vaguePenaltyFor = prepareVaguePenalty(vagueSourceIds, worksById, kernel);
  const genericSourcesByAnchor = new Map<Work, string[]>();

  return (candidate: Work, bestAnchor: Work): NegativePenaltyResult => {
    const triggeredFactorPenalties: TriggeredFactorPenalty[] = [];
    for (const { reasonId, ids } of sourcesByReason) {
      let eligibleIds: readonly string[] = ids;
      if (reasonId === "genericStory") {
        let anchorMatches = genericSourcesByAnchor.get(bestAnchor);
        if (anchorMatches === undefined) {
          anchorMatches = matchedSourceIds(bestAnchor, reasonId, ids, worksById, kernel);
          genericSourcesByAnchor.set(bestAnchor, anchorMatches);
        }
        eligibleIds = anchorMatches;
      }
      const sourceWorkIds = matchedSourceIds(candidate, reasonId, eligibleIds, worksById, kernel);
      if (sourceWorkIds.length !== 0) {
        triggeredFactorPenalties.push({
          reasonId,
          sourceWorkIds,
          nominalAmount: FACTOR_PENALTY_AMOUNTS[reasonId],
        });
      }
    }

    const rawFactorPenalty = triggeredFactorPenalties.reduce(
      (sum, penalty) => sum + penalty.nominalAmount,
      0,
    );
    const factorPenalty = Math.min(FACTOR_PENALTY_CAP, rawFactorPenalty);
    const factorScale = rawFactorPenalty === 0 ? 0 : factorPenalty / rawFactorPenalty;
    const factorContributions = triggeredFactorPenalties.map<GroupContribution>((penalty) => ({
      source: "penalty",
      group: FACTOR_PENALTY_GROUPS[penalty.reasonId],
      factorId: penalty.reasonId,
      value: -penalty.nominalAmount * factorScale,
      anchorWorkIds: penalty.sourceWorkIds,
      negativeReasonId: penalty.reasonId,
      explainable: true,
    }));

    const vague = vaguePenaltyFor(candidate);
    const vagueContribution: GroupContribution[] =
      vague.sourceWorkId === undefined || vague.amount === 0
        ? []
        : [
            {
              source: "penalty",
              group: "overall",
              factorId: "vagueDislike",
              value: -vague.amount,
              anchorWorkIds: [vague.sourceWorkId],
              negativeReasonId: "vagueDislike",
              explainable: false,
            },
          ];

    const penaltiesApplied: NegativeReasonId[] = triggeredFactorPenalties.map(
      (penalty) => penalty.reasonId,
    );
    if (vague.amount > 0) {
      penaltiesApplied.push("vagueDislike");
    }

    return {
      factorPenalty,
      vaguePenalty: vague.amount,
      totalPenalty: factorPenalty + vague.amount,
      contributions: [...factorContributions, ...vagueContribution],
      penaltiesApplied,
    };
  };
}

export function calculateNegativePenalties({
  bestAnchor,
  candidate,
  negativeRecords,
  worksById,
}: CalculateNegativePenaltiesInput): NegativePenaltyResult {
  return prepareNegativePenaltyScorer(negativeRecords, worksById)(candidate, bestAnchor);
}
