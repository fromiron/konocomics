import { summarizeMangaDna } from "@/domain/profile/dna-summary";
import { createRecommendationInputProjection } from "@/domain/recommendation/input-hash";
import { sha256 } from "@/features/catalog/catalog-assets";
import { confirmedSeriesVolumeCounts } from "@/domain/catalog/series";
import {
  generateTasteExplanation,
  generateVariedTasteExplanations,
} from "@/domain/explanation/generate";
import {
  groupRecommendationLenses,
  RECOMMENDATION_LENS_CANDIDATE_LIMIT,
} from "@/domain/explanation/lens";
import type { TasteRecommendationExplanation } from "@/domain/explanation/types";
import { filterPlanForMood, workMatchesMood } from "@/domain/recommendation/mood";
import {
  backfillRecommendationPlanEntries,
  selectRecommendationPlanEntries,
} from "@/domain/recommendation/ordering";
import type { RecommendationInput, RecommendationPlanEntry } from "@/domain/recommendation/types";
import { explanationLexicon, recommendationStrings } from "@/lib/strings";
import { createRecommendationCoverTargets } from "./recommendation-cover-targets";
import type {
  RecommendationScreenItem,
  RecommendationScreenProfile,
  RecommendationScreenQuery,
  RecommendationScreenResult,
} from "./recommendation-plan-worker-protocol";

const SHELF_SIZE = 10;

export async function createRecommendationScreenProfile(
  input: RecommendationInput,
): Promise<RecommendationScreenProfile> {
  const projection = createRecommendationInputProjection(input);
  const dna = summarizeMangaDna(input.catalog.works, input.records);
  return {
    inputHash: await sha256(JSON.stringify(projection)),
    analyzedWorkCount: dna.analyzedWorkIds.length,
    negativeWorkCount: new Set(projection.negativeRecords.map((record) => record.workId)).size,
    excludedWorkCount: new Set([
      ...projection.anchors.map((anchor) => anchor.workId),
      ...projection.eligibilityExclusions,
    ]).size,
    topPreferences: dna.topPreferences.map(({ kind, factorId }) => ({ kind, factorId })),
  };
}

export function projectRecommendationScreen(
  input: RecommendationInput,
  plan: readonly RecommendationPlanEntry[],
  query: RecommendationScreenQuery,
): RecommendationScreenResult {
  const { catalog, context, policies } = input;
  const { genre, mood } = query;
  const works = new Map(catalog.works.map((work) => [work.id, work]));
  const excluded = new Set(query.excludedWorkIds);
  const survivorIds = query.survivorWorkIds && new Set(query.survivorWorkIds);
  const visible =
    survivorIds === undefined
      ? selectRecommendationPlanEntries(plan, policies)
      : backfillRecommendationPlanEntries({
          plan,
          survivors: plan.filter((entry) => survivorIds.has(entry.workId)),
          excludedWorkIds: query.excludedWorkIds,
          policies,
        });
  const moodPlan =
    mood === null
      ? null
      : filterPlanForMood({
          plan,
          worksById: works,
          mood,
          dismissedWorkIds: new Set(query.dismissedWorkIds),
          excludedWorkIds: excluded,
        });
  const displayed =
    moodPlan === null ? visible : selectRecommendationPlanEntries(moodPlan, policies);
  const hasData = (entry: RecommendationPlanEntry) =>
    !excluded.has(entry.workId) &&
    works.has(entry.workId) &&
    context.constraintByWorkId[entry.workId] !== undefined;
  const matchesGenre = (entry: RecommendationPlanEntry) =>
    genre === undefined || works.get(entry.workId)?.genres.includes(genre) === true;
  const rendered = displayed.filter(hasData);
  const pool = moodPlan ?? plan;
  const candidates = pool.filter(hasData);
  const displayedIds = new Set(rendered.map((entry) => entry.workId));
  const ranking =
    rendered.length < SHELF_SIZE
      ? []
      : selectRecommendationPlanEntries(
          candidates.filter((entry) => !displayedIds.has(entry.workId)),
          policies,
          SHELF_SIZE,
        );
  const featured =
    genre === undefined ? rendered : candidates.filter(matchesGenre).slice(0, SHELF_SIZE);
  const featuredIds = new Set(featured.map((entry) => entry.workId));
  const auxiliary = candidates.filter(
    (entry) => !featuredIds.has(entry.workId) && matchesGenre(entry),
  );

  const resolveTitle = (workId: string) => works.get(workId)?.title;
  const explanationInput = (entry: RecommendationPlanEntry) => ({
    workId: entry.workId,
    contributions: entry.contributions,
    confidenceLevel: entry.confidenceLevel,
    lexicon: explanationLexicon,
    resolveTitle,
  });
  const varied = generateVariedTasteExplanations(
    [
      ...displayed,
      ...pool.filter(matchesGenre).slice(0, RECOMMENDATION_LENS_CANDIDATE_LIMIT),
      ...ranking,
    ].map(explanationInput),
  );
  const unvaried = new Map<string, TasteRecommendationExplanation>();
  const explain = (entry: RecommendationPlanEntry) => {
    const cached = varied.get(entry.workId) ?? unvaried.get(entry.workId);
    if (cached !== undefined) return cached;
    const explanation = generateTasteExplanation(explanationInput(entry));
    unvaried.set(entry.workId, explanation);
    return explanation;
  };
  const lenses = groupRecommendationLenses({
    items: auxiliary,
    leadReasonOf: (entry) => explain(entry).positiveReasons[0],
    lexicon: explanationLexicon,
    resolveTitle,
  });
  const lensIds = new Set(lenses.flatMap((lens) => lens.items.map((entry) => entry.workId)));
  const discovery = auxiliary
    .filter((entry) => entry.isDiscovery && !lensIds.has(entry.workId))
    .slice(0, 6);
  const preview =
    query.previewWorkId === undefined
      ? undefined
      : plan.find((entry) => entry.workId === query.previewWorkId && hasData(entry));

  // Keep rich entries, works and lens candidates in this realm. Repeated appearances of a
  // card share one object (structured clone preserves these references).
  const items = new Map<string, RecommendationScreenItem>();
  const titleById = new Map<string, string>();
  const item = (entry: RecommendationPlanEntry): RecommendationScreenItem => {
    const cached = items.get(entry.workId);
    if (cached !== undefined) return cached;
    const work = works.get(entry.workId)!;
    const { id, title, creators, status, genres } = work;
    const explanation = explain(entry);
    const leadReason = explanation.positiveReasons[0];
    const card = {
      entry: { workId: id },
      work: { id, title, creators, status, genres },
      leadReason,
      confidenceLabel: explanation.confidence.label,
    };
    titleById.set(id, title);
    for (const anchorId of leadReason?.anchorWorkIds ?? []) {
      const anchorTitle = resolveTitle(anchorId);
      if (anchorTitle !== undefined) titleById.set(anchorId, anchorTitle);
    }
    items.set(id, card);
    return card;
  };

  const featuredEntries = featured.map(item);
  const rankingEntries = ranking.map(item);
  const lensShelves = lenses.map((lens, index) => {
    const variant = lens.kind;
    const label = lens.kind === "factor" ? lens.factorLabel : lens.anchorTitle;
    const copy = recommendationStrings.lensShelves[variant];
    return {
      key: variant === "factor" ? "factor" : index === 0 ? "anchor" : `anchor-${index + 1}`,
      variant,
      title: copy.title(label),
      navigationLabel: copy.navigationLabel(label),
      items: lens.items.map(item),
    };
  });
  const discoveryEntries = discovery.map(item);
  const previewEntry =
    preview === undefined ? null : { ...item(preview), explanation: explain(preview) };
  const coverIds = [...items.keys()];
  return {
    visibleEntries: visible.map(({ workId }) => ({ workId })),
    displayedEntries: displayed.map(({ workId }) => ({ workId })),
    renderedEntries: rendered.map(({ workId }) => ({ workId })),
    featuredEntries,
    rankingEntries,
    lensShelves,
    discoveryEntries,
    previewEntry,
    previewMatchesMood:
      mood !== null && preview !== undefined && workMatchesMood(works.get(preview.workId)!, mood),
    moodCandidateCount: moodPlan?.length ?? 0,
    titleById,
    volumeCounts: confirmedSeriesVolumeCounts(
      catalog,
      (id) => context.constraintByWorkId[id]?.volumeCount,
      coverIds,
    ),
    coverTargets: createRecommendationCoverTargets(catalog, coverIds),
  };
}
