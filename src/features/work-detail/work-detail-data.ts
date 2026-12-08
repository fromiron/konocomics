import { normalizeCreator } from "../../domain/catalog/normalize";
import type { CatalogV1, Volume, Work } from "@/domain/catalog/types";
import type { ProviderCacheState } from "@/infrastructure/rakuten";
import type { TasteRecommendationExplanation } from "@/domain/explanation";
import type { GroupContribution } from "@/domain/recommendation/types";

export type WorkEvidence = Readonly<{
  work: Work;
  contribution: number;
  reasons: readonly string[];
}>;

/** Detail presentation keeps all real evidence; the engine and shared explanation cap stay intact. */
export function collectWorkEvidence(
  catalog: CatalogV1,
  contributions: readonly GroupContribution[],
  explanation: TasteRecommendationExplanation,
): WorkEvidence[] {
  const sentences = [
    ...explanation.positiveReasons,
    ...(explanation.caution === undefined ? [] : [explanation.caution]),
  ].filter((reason) => reason.source === "similarity");
  const shownIds = new Set(sentences.flatMap((reason) => reason.anchorWorkIds));
  const values = new Map<string, number>([...shownIds].map((id) => [id, 0]));
  for (const entry of contributions) {
    if (entry.value <= 0 || (entry.source !== "similarity" && entry.source !== "consensus"))
      continue;
    for (const workId of new Set(entry.anchorWorkIds)) {
      if (entry.source === "similarity" && !shownIds.has(workId)) continue;
      // A shared consensus bonus has no supporter-specific split: its supporters remain tied.
      values.set(workId, (values.get(workId) ?? 0) + entry.value);
    }
  }
  return catalog.works
    .flatMap((work) => {
      const contribution = values.get(work.id);
      return contribution === undefined || work.title.trim() === ""
        ? []
        : [
            {
              work,
              contribution,
              reasons: [
                ...new Set(
                  sentences
                    .filter((reason) => reason.anchorWorkIds.includes(work.id))
                    .map((reason) => reason.text),
                ),
              ],
            },
          ];
    })
    .sort(
      (left, right) =>
        right.contribution - left.contribution ||
        (left.work.id < right.work.id ? -1 : left.work.id > right.work.id ? 1 : 0),
    );
}

function text(value: string | undefined) {
  return value?.trim() || undefined;
}

export function resolveWorkBookMetadata(
  work: Work,
  volume: Volume | undefined,
  provider: ProviderCacheState["metadata"],
) {
  const matchingVolume = volume?.workId === work.id ? volume : undefined;
  const collected = matchingVolume?.metadata;
  const providerText = text(provider?.itemCaption);
  const collectedText = text(collected?.itemCaption);
  // Reject clear chapter lists only; prose mentioning a chapter remains a valid introduction.
  const chapterList = (value: string | undefined) =>
    value !== undefined &&
    !/[。！？!?]/u.test(value) &&
    (value.match(/(?:FILE[.．]?|第)\s*[0-9０-９]+(?:話|章)?/giu)?.length ?? 0) >= 2;
  const providerCaption = chapterList(providerText) ? undefined : providerText;
  const collectedCaption = chapterList(collectedText) ? undefined : collectedText;
  const captionSource: "publisher" | "rakuten" =
    collectedCaption === undefined ? "rakuten" : "publisher";
  return {
    itemCaption: collectedCaption ?? providerCaption,
    captionRejected: chapterList(collectedText) || chapterList(providerText),
    captionSource,
    captionSourceUrl: collectedCaption === undefined ? provider?.itemUrl : collected?.sourceUrl,
    publisherName: text(provider?.publisherName) ?? collected?.publisherName ?? work.publisher,
    salesDate: text(provider?.salesDate) ?? collected?.salesDate ?? matchingVolume?.releaseDate,
    imageUrl: text(provider?.imageUrl) ?? collected?.imageUrl,
    imprint: collected?.imprint,
    pageCount: collected?.pageCount,
    collectedSourceUrl: collected?.sourceUrl,
  };
}

// Bibliographic links tolerate spacing differences without changing Catalog identity rules.
const creatorKey = (name: string) => normalizeCreator(name).replace(/\s+/gu, "");
const worksByCreatorForCatalog = new WeakMap<CatalogV1, Map<string, Work[]>>();

function worksByCreator(catalog: CatalogV1) {
  const existing = worksByCreatorForCatalog.get(catalog);
  if (existing !== undefined) return existing;
  const index = new Map<string, Work[]>();
  for (const work of catalog.works) {
    for (const key of new Set(work.creators.map(creatorKey))) {
      if (key === "") continue;
      const works = index.get(key);
      if (works === undefined) index.set(key, [work]);
      else works.push(work);
    }
  }
  worksByCreatorForCatalog.set(catalog, index);
  return index;
}

/**
 * The author's other Catalog works for the detail page. The featured work is the recommendable
 * one with the most Rakuten reviews (ties by work ID); the rest follow in the same order and
 * may include library-only works. Deterministic so prerendered and hydrated output match.
 */
export function selectSameAuthorWorks(
  catalog: CatalogV1,
  source: Work,
  reviewCountOf: (workId: string) => number | undefined,
) {
  const authors = new Map<string, string>();
  for (const name of source.creators) {
    const key = creatorKey(name);
    if (key !== "" && !authors.has(key)) authors.set(key, name);
  }
  const index = worksByCreator(catalog);
  const matchingWorks = new Set<Work>();
  const sharedAuthorsByWorkId = new Map<string, string[]>();
  const connectedAuthors: string[] = [];
  for (const [key, name] of authors) {
    let connected = false;
    for (const work of index.get(key) ?? []) {
      if (work.id === source.id) continue;
      connected = true;
      matchingWorks.add(work);
      const shared = sharedAuthorsByWorkId.get(work.id);
      if (shared === undefined) sharedAuthorsByWorkId.set(work.id, [name]);
      else shared.push(name);
    }
    if (connected) connectedAuthors.push(name);
  }
  const byReviewsThenId = (left: Work, right: Work) =>
    (reviewCountOf(right.id) ?? -1) - (reviewCountOf(left.id) ?? -1) ||
    (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  if (matchingWorks.size === 0) return null;
  const candidates = [...matchingWorks].sort(byReviewsThenId);
  const featured = candidates.find((work) => work.eligibility.recommendationEligible);
  const others = candidates.filter((work) => work !== featured);
  return {
    authors: connectedAuthors,
    sharedAuthorsByWorkId,
    featured: featured ?? null,
    others,
  };
}
