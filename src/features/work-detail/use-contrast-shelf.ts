import { useEffect, useMemo, useState } from "react";
import * as z from "zod/v4";
import { catalogIdSchema } from "@/domain/catalog/schema";
import { MAX_CONTRASTING_WORKS, selectContrastingWorks } from "@/domain/recommendation/contrast";
import { loadCatalogSelection } from "@/features/catalog/catalog-assets";
import { runtimeManifest } from "@/features/catalog/runtime-manifest";
import { createRecommendationCoverTargets } from "@/features/recommendations/recommendation-cover-resolver";
import { detailAssetPath, type ContrastCard, type WorkDetailAsset } from "./detail-asset";

export async function loadContrastContinuation(
  detail: WorkDetailAsset,
  excluded: ReadonlySet<string>,
  count: number,
  signal: AbortSignal,
): Promise<ContrastCard[]> {
  const response = await fetch("/" + detailAssetPath(detail.catalogVersion, detail.work.id, true), {
    signal,
  });
  if (!response.ok) throw new Error("Contrast shelf request failed");
  const rankedIds = z.array(catalogIdSchema).parse(await response.json());
  const ids = rankedIds.filter((id) => !excluded.has(id)).slice(0, count);
  const { catalog } = await loadCatalogSelection(runtimeManifest, ids);
  if (catalog.works.length !== ids.length) throw new Error("Missing contrast shelf work");
  const isbns = new Map(
    createRecommendationCoverTargets(catalog, ids).map(({ workId, isbn }) => [workId, isbn]),
  );
  return selectContrastingWorks({ source: detail.work, candidates: catalog.works }).map(
    ({ work, contributions }) => ({
      id: work.id,
      title: work.title,
      creators: work.creators,
      isbn: isbns.get(work.id),
      axisId: contributions[0]!.axisId,
      direction: contributions[0]!.direction,
    }),
  );
}

export function useContrastShelf(detail: WorkDetailAsset, excluded: ReadonlySet<string> | null) {
  const prefix = useMemo(
    () =>
      excluded === null
        ? []
        : detail.contrast
            .filter((other) => !excluded.has(other.id))
            .slice(0, MAX_CONTRASTING_WORKS),
    [detail, excluded],
  );
  const request = useMemo(
    () =>
      excluded !== null && detail.hasMoreContrast && prefix.length < MAX_CONTRASTING_WORKS
        ? { detail, excluded, count: MAX_CONTRASTING_WORKS - prefix.length }
        : null,
    [detail, excluded, prefix],
  );
  const [result, setResult] = useState<{
    request: typeof request;
    cards: ContrastCard[];
    error: boolean;
  } | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (request === null) return;
    const controller = new AbortController();
    void loadContrastContinuation(
      request.detail,
      request.excluded,
      request.count,
      controller.signal,
    ).then(
      (cards) => {
        if (!controller.signal.aborted) setResult({ request, cards, error: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ request, cards: [], error: true });
      },
    );
    return () => controller.abort();
  }, [request, attempt]);
  return {
    cards: useMemo(
      () =>
        request !== null && result?.request === request ? [...prefix, ...result.cards] : prefix,
      [prefix, request, result],
    ),
    error: result !== null && result.request === request && result.error,
    retry: () => retry((value) => value + 1),
  };
}
