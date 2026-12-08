import { isbnIdentityKey, stripVolumeAndEditionTokens } from "@/domain/catalog/normalize";
import type { ExternalWorkRecord } from "@/infrastructure/db";
import { searchRakutenBooks, type RakutenBookItem } from "@/infrastructure/rakuten";

import { popularWorkKey, type PopularCatalogMatches } from "./popular-catalog";

export function selectPopularWork(
  items: readonly RakutenBookItem[],
  catalog: PopularCatalogMatches,
  externalWorks: readonly ExternalWorkRecord[],
  answered: readonly string[],
): RakutenBookItem | undefined {
  const excludedKeys = new Set(externalWorks.map((work) => work.normalizedKey));
  const excludedIsbns = new Set(
    externalWorks.flatMap((work) => work.isbnSamples.map(isbnIdentityKey)),
  );
  const answeredIds = new Set(answered);
  const recordedIsbns = new Set(catalog.excludedIsbns);
  return items.find(
    (item) =>
      !recordedIsbns.has(item.isbn) &&
      !answeredIds.has(catalog.matches[item.isbn]?.id ?? item.isbn) &&
      !excludedKeys.has(popularWorkKey(item)) &&
      !excludedIsbns.has(isbnIdentityKey(item.isbn)),
  );
}

export async function resolvePopularWork(item: RakutenBookItem): Promise<RakutenBookItem> {
  const title = stripVolumeAndEditionTokens(item.title);
  if (title === item.title) return item;
  const results = await searchRakutenBooks(title);
  const key = popularWorkKey(item);
  return (
    results.find(
      (candidate) =>
        popularWorkKey(candidate) === key &&
        /(?:\s+1|[（(]1[）)]|第?1巻)\s*$/u.test(candidate.title.normalize("NFKC")),
    ) ?? item
  );
}
