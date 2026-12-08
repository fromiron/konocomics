import { isbnIdentityKey } from "@/domain/catalog/normalize";
import type { CatalogV1, Work } from "@/domain/catalog/types";
import type { RakutenBookItem } from "@/infrastructure/rakuten";
import { createWorkSearchIndex } from "@/lib/work-search";

export {
  normalizeWorkQuery as normalizeLibraryQuery,
  workSearchText as libraryWorkSearchText,
} from "@/lib/work-search";

export type LibraryWorkSearch = Readonly<{ search(query: string, limit?: number): Work[] }>;

export function createLibraryWorkSearch(works: readonly Work[]): LibraryWorkSearch {
  return createWorkSearchIndex(works, 20);
}

type SearchCatalog = Pick<CatalogV1, "volumes" | "works">;
const catalogIsbnIndexes = new WeakMap<SearchCatalog, Map<string, Work | undefined>>();

export function catalogWorkForRakutenItem(
  catalog: SearchCatalog,
  item: Pick<RakutenBookItem, "isbn">,
): Work | undefined {
  let index = catalogIsbnIndexes.get(catalog);
  if (index === undefined) {
    const worksById = new Map<string, Work>();
    for (const work of catalog.works) {
      if (!worksById.has(work.id)) worksById.set(work.id, work);
    }
    index = new Map();
    for (const volume of catalog.volumes) {
      const isbn = isbnIdentityKey(volume.isbn);
      // Keep the first matching edition, even if its associated work is unavailable.
      if (!index.has(isbn)) index.set(isbn, worksById.get(volume.workId));
    }
    catalogIsbnIndexes.set(catalog, index);
  }
  return index.get(isbnIdentityKey(item.isbn));
}
