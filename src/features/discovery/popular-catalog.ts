import { createExternalWorkNormalizedKeyV1 } from "@/domain/catalog/external-work";
import type { CatalogV1, Work } from "@/domain/catalog/types";
import { catalogWorkForRakutenItem } from "@/features/library/search";
import type { RakutenBookItem } from "@/infrastructure/rakuten";

export type PopularBookIdentity = Pick<RakutenBookItem, "isbn" | "title" | "author">;
export type PopularCatalogMatches = {
  matches: Record<string, Pick<Work, "id" | "title">>;
  excludedIsbns: string[];
};

export function popularWorkKey(item: Pick<PopularBookIdentity, "title" | "author">) {
  return createExternalWorkNormalizedKeyV1(item.title, item.author);
}

/** Other editions can belong to a recorded series even without a matching Catalog ISBN. */
export function lookupPopularCatalog(
  catalog: CatalogV1,
  items: readonly PopularBookIdentity[],
  recordedWorkIds: readonly string[],
): PopularCatalogMatches {
  const recorded = new Set(recordedWorkIds);
  const seriesKeys = new Set<string>();
  for (const work of catalog.works) {
    if (!recorded.has(work.id)) continue;
    for (const title of [work.title, ...work.aliases]) {
      for (const creator of [...work.creators, work.creators.join("/")]) {
        if (creator.trim()) seriesKeys.add(popularWorkKey({ title, author: creator }));
      }
    }
  }
  const matches: PopularCatalogMatches["matches"] = {};
  const excludedIsbns: string[] = [];
  for (const item of items) {
    const work = catalogWorkForRakutenItem(catalog, item);
    if (work !== undefined) matches[item.isbn] = { id: work.id, title: work.title };
    if ((work !== undefined && recorded.has(work.id)) || seriesKeys.has(popularWorkKey(item))) {
      excludedIsbns.push(item.isbn);
    }
  }
  return { matches, excludedIsbns };
}
