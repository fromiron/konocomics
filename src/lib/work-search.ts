import Fuse from "fuse.js";

import {
  foldKatakanaToHiragana,
  normalizeCreator,
  normalizeTitle,
} from "@/domain/catalog/normalize";
import type { Work } from "@/domain/catalog/types";

import { WORK_QUERY_MAX_LENGTH } from "./search-query";

const FUZZY_THRESHOLD = 0.3;

/**
 * A fuzzy match within the threshold has at most `edits` errors, so at least one of `edits + 1`
 * slices of the query appears literally in it. Only documents containing a slice need the costly
 * approximate match; Fuse scores each document on its own, so results and order do not change.
 */
function literalSlices(query: string) {
  let edits = 0;
  while ((edits + 1) / query.length <= FUZZY_THRESHOLD) edits += 1;
  const count = edits + 1;
  return Array.from({ length: count }, (_, index) =>
    query.slice(
      Math.floor((index * query.length) / count),
      Math.floor(((index + 1) * query.length) / count),
    ),
  );
}

export function normalizeWorkQuery(value: string) {
  return normalizeTitle(value).kanaFolded.replace(/\s+/gu, "");
}

function titleTerms(work: Work) {
  return [work.title, work.titleKana, ...work.aliases]
    .filter((value): value is string => value !== undefined)
    .map(normalizeWorkQuery);
}

function creatorTerms(work: Work) {
  return work.creators.map((creator) =>
    foldKatakanaToHiragana(normalizeCreator(creator)).replace(/\s+/gu, ""),
  );
}

type SearchDocument = {
  work: Work;
  titles: string[];
  terms: string[];
  normalizedText: string;
};

// Onboarding and Library use different subsets and orders of the same Catalog works.
const searchDocuments = new WeakMap<Work, SearchDocument>();

function searchDocument(work: Work): SearchDocument {
  const existing = searchDocuments.get(work);
  if (existing !== undefined) return existing;
  const titles = titleTerms(work);
  const terms = [...titles, ...creatorTerms(work)];
  const document = { work, titles, terms, normalizedText: terms.join(" ") };
  searchDocuments.set(work, document);
  return document;
}

export function workSearchText(work: Work) {
  return searchDocument(work).normalizedText;
}

export function createWorkSearchIndex(works: readonly Work[], defaultLimit: number) {
  let documents: SearchDocument[] | undefined;

  return {
    search(query: string, limit = defaultLimit): Work[] {
      if (query.length > WORK_QUERY_MAX_LENGTH) return [];
      const normalized = normalizeWorkQuery(query);
      if (normalized.length === 0) return [];
      documents ??= works.map(searchDocument);
      const exact: Work[] = [];
      const prefix: Work[] = [];
      const substring: Work[] = [];
      for (const { work, titles, terms } of documents) {
        if (titles.includes(normalized)) {
          exact.push(work);
          continue;
        }
        let position = -1;
        for (const term of terms) {
          const match = term.indexOf(normalized);
          if (match < 0) continue;
          position = match;
          if (position === 0) break;
        }
        if (position === 0) prefix.push(work);
        else if (position > 0) substring.push(work);
      }
      const matches = exact.concat(prefix, substring).slice(0, limit);
      // One edit already exceeds the threshold for short queries. Long patterns
      // stay literal to avoid matches against individual Fuse chunks.
      if (
        matches.length >= limit ||
        normalized.length * FUZZY_THRESHOLD < 1 ||
        normalized.length > 32
      )
        return matches;
      const slices = literalSlices(normalized);
      const fuse = new Fuse(
        documents.filter(({ normalizedText }) =>
          slices.some((slice) => normalizedText.includes(slice)),
        ),
        {
          keys: ["normalizedText"],
          threshold: FUZZY_THRESHOLD,
          ignoreLocation: true,
          shouldSort: true,
        },
      );
      const matchedIds = new Set(matches.map((work) => work.id));
      for (const { item } of fuse.search(normalized, { limit })) {
        if (!matchedIds.has(item.work.id)) matches.push(item.work);
        if (matches.length >= limit) break;
      }
      return matches;
    },
  };
}
