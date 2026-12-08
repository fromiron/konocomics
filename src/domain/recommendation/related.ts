import type { Work } from "../catalog/types";
import { compareFloatingPoint, compareText } from "./math";
import { createSimilarityKernel } from "./similarity";
import type { SimilarityContribution } from "./types";

export type RelatedWork = Readonly<{
  work: Work;
  score: number;
  contributions: readonly SimilarityContribution[];
}>;

/** Work-to-work relationships only; personal records and recommendation policies do not apply. */
export function selectRelatedWorks({
  source,
  candidates,
  kernel = createSimilarityKernel(),
}: Readonly<{
  source: Work;
  candidates: readonly Work[];
  kernel?: ReturnType<typeof createSimilarityKernel>;
}>): readonly RelatedWork[] {
  if (!source.eligibility.recommendationEligible) return [];

  const compiledSource = kernel.compile(source);
  const ranked: Pick<RelatedWork, "work" | "score">[] = [];
  for (const work of candidates) {
    if (work.id === source.id || !work.eligibility.recommendationEligible) continue;
    const score = kernel.score(compiledSource, kernel.compile(work));
    if (compareFloatingPoint(score, 0.5) > 0) ranked.push({ work, score });
  }
  ranked.sort(
    (left, right) => right.score - left.score || compareText(left.work.id, right.work.id),
  );

  const result: RelatedWork[] = [];
  for (const { work, score } of ranked) {
    const similarity = kernel.similarity(compiledSource, kernel.compile(work));
    const contributions = similarity.contributions
      .filter((entry) => entry.value > 0 && similarity.groups[entry.group].coverageScale === 1)
      .sort(
        (left, right) =>
          right.value - left.value ||
          compareText(left.group, right.group) ||
          compareText(left.factorId, right.factorId),
      );
    if (contributions.length === 0) continue;
    result.push({ work, score, contributions });
    if (result.length === 16) break;
  }
  return result;
}
