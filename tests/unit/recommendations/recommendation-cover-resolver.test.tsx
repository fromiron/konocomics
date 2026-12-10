// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { COVER_LOOKUP_PENDING } from "@/components/cover/cover-source";
import catalogJson from "@/data/generated/catalog-v1.json";
import { catalogV1Schema } from "@/domain/catalog/schema";
import {
  createRecommendationCoverTargets,
  resolveRecommendationCover,
  useRecommendationCovers,
  type RecommendationCoverTarget,
} from "@/features/recommendations/recommendation-cover-resolver";
import type { ProviderCacheRecord } from "@/infrastructure/db";
import type { RakutenBookItem } from "@/infrastructure/rakuten";

const NOW = "2026-08-15T00:00:00.000Z";
const catalog = catalogV1Schema.parse(catalogJson);
const targets = createRecommendationCoverTargets(
  catalog,
  catalog.works.slice(5, 12).map((work) => work.id),
);

function itemFor(target: RecommendationCoverTarget, image = true): RakutenBookItem {
  return {
    title: target.workId,
    author: "作者",
    publisherName: "出版社",
    isbn: target.isbn,
    itemCaption: `${target.workId}の作品紹介です。`,
    itemPrice: 770,
    itemUrl: `https://books.rakuten.co.jp/rb/${target.workId}/`,
    availability: 1,
    reviewAverage: 4.5,
    reviewCount: 12,
    ...(image ? { imageUrl: `https://thumbnail.image.rakuten.co.jp/${target.workId}.jpg` } : {}),
  };
}

function cacheFor(
  target: RecommendationCoverTarget,
  options: Readonly<{
    image?: boolean;
    workId?: string;
    metadataExpiresAt?: string;
  }> = {},
): ProviderCacheRecord {
  const item = itemFor(target, options.image ?? true);
  return {
    workId: options.workId ?? target.workId,
    provider: "rakuten",
    isbn: target.isbn,
    imageUrl: item.imageUrl,
    itemCaption: item.itemCaption,
    fetchedAt: NOW,
    commercialExpiresAt: "2099-08-15T00:00:00.000Z",
    metadataExpiresAt: options.metadataExpiresAt ?? "2099-08-15T00:00:00.000Z",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("recommendation cover resolver", () => {
  it("maps visible work IDs to normalized representative-volume ISBNs in display order", () => {
    const orderedWorkIds = [catalog.works[12]!.id, catalog.works[6]!.id, catalog.works[10]!.id];
    const result = createRecommendationCoverTargets(catalog, orderedWorkIds);

    expect(result.map((target) => target.workId)).toEqual(orderedWorkIds);
    result.forEach((target) => {
      const volumeId = catalog.representativeVolumeByWorkId[target.workId];
      expect(target.isbn).toBe(catalog.volumes.find((volume) => volume.id === volumeId)?.isbn);
    });
  });

  it("uses fresh exact-work metadata and treats a fresh no-image record as terminal", async () => {
    const target = targets[0]!;
    const requestBook = vi.fn();
    const saveProviderCache = vi.fn();

    await expect(
      resolveRecommendationCover(target, {
        getProviderCache: vi.fn(async () => cacheFor(target)),
        saveProviderCache,
        requestBook,
        now: () => NOW,
      }),
    ).resolves.toMatchObject({
      coverUrl: `https://thumbnail.image.rakuten.co.jp/${target.workId}.jpg`,
      itemCaption: itemFor(target).itemCaption,
      source: "fresh-cache",
    });
    await expect(
      resolveRecommendationCover(target, {
        getProviderCache: vi.fn(async () => cacheFor(target, { image: false })),
        saveProviderCache,
        requestBook,
        now: () => NOW,
      }),
    ).resolves.toMatchObject({ coverUrl: null, source: "fresh-cache" });
    expect(requestBook).not.toHaveBeenCalled();
    expect(saveProviderCache).not.toHaveBeenCalled();
  });

  it.each(["miss", "expired", "mismatched-work"] as const)(
    "refreshes a %s before exposing provider metadata",
    async (cacheState) => {
      const target = targets[0]!;
      const staleCache =
        cacheState === "miss"
          ? null
          : cacheFor(target, {
              ...(cacheState === "expired" ? { metadataExpiresAt: NOW } : {}),
              ...(cacheState === "mismatched-work" ? { workId: "another-work" } : {}),
            });
      const requestBook = vi.fn(async () => itemFor(target));
      const saveProviderCache = vi.fn(async (record: ProviderCacheRecord) => record);

      const result = await resolveRecommendationCover(target, {
        getProviderCache: vi.fn(async () => staleCache),
        saveProviderCache,
        requestBook,
        now: () => NOW,
      });

      expect(result).toMatchObject({
        coverUrl: `https://thumbnail.image.rakuten.co.jp/${target.workId}.jpg`,
        itemCaption: itemFor(target).itemCaption,
        source: "refreshed",
      });
      expect(requestBook).toHaveBeenCalledWith(target.isbn);
      expect(saveProviderCache).toHaveBeenCalledWith(
        expect.objectContaining({ workId: target.workId, isbn: target.isbn }),
      );
    },
  );

  it("reports a failed lookup, not a missing cover, after cache and provider failures", async () => {
    const target = targets[0]!;
    const saveProviderCache = vi.fn();
    const result = await resolveRecommendationCover(target, {
      getProviderCache: vi.fn(async () => {
        throw new Error("cache unavailable");
      }),
      saveProviderCache,
      requestBook: vi.fn(async () => {
        throw new Error("provider unavailable");
      }),
      now: () => NOW,
    });

    expect(result).toMatchObject({ coverUrl: null, source: "failed" });
    expect(result.itemCaption).toBeUndefined();
    expect(saveProviderCache).not.toHaveBeenCalled();
  });

  it("does not persist a provider response after its consumer becomes inactive", async () => {
    const target = targets[0]!;
    const saveProviderCache = vi.fn(async (record: ProviderCacheRecord) => record);

    await expect(
      resolveRecommendationCover(target, {
        getProviderCache: vi.fn(async () => null),
        isActive: () => false,
        saveProviderCache,
        requestBook: vi.fn(async () => itemFor(target)),
        now: () => NOW,
      }),
    ).resolves.toMatchObject({ coverUrl: null, source: "unavailable" });
    expect(saveProviderCache).not.toHaveBeenCalled();
  });

  it("starts only the first metadata, then caps visible requests at four", async () => {
    const caches = new Map(
      targets.map((target) => [target.isbn, deferred<ProviderCacheRecord | null>()]),
    );
    let active = 0;
    let maximumActive = 0;
    const getProviderCache = vi.fn((isbn: string) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      return caches.get(isbn)!.promise.finally(() => {
        active -= 1;
      });
    });
    const saveProviderCache = vi.fn(async (record: ProviderCacheRecord) => record);
    const visibleTargets = targets.slice(0, 7);
    const { result } = renderHook(() =>
      useRecommendationCovers({ targets: visibleTargets, getProviderCache, saveProviderCache }),
    );

    await waitFor(() => expect(getProviderCache).toHaveBeenCalledOnce());
    expect(getProviderCache).toHaveBeenCalledWith(visibleTargets[0]!.isbn);
    // Every target reads as a pending lookup until its own lookup settles.
    visibleTargets.forEach((target) =>
      expect(result.current.coverUrls.get(target.workId)).toBe(COVER_LOOKUP_PENDING),
    );

    act(() => {
      visibleTargets.slice(1).forEach((target) => result.current.requestCover(target.workId));
    });
    await waitFor(() => expect(getProviderCache).toHaveBeenCalledTimes(4));
    expect(maximumActive).toBe(4);

    const outOfOrderTarget = visibleTargets[2]!;
    act(() =>
      caches.get(outOfOrderTarget.isbn)!.resolve(cacheFor(outOfOrderTarget, { image: false })),
    );
    await waitFor(() => expect(getProviderCache).toHaveBeenCalledTimes(5));
    await waitFor(() => expect(result.current.coverUrls.get(outOfOrderTarget.workId)).toBeNull());
    expect(result.current.coverUrls.get(visibleTargets[0]!.workId)).toBe(COVER_LOOKUP_PENDING);
    expect(maximumActive).toBe(4);

    act(() => caches.get(visibleTargets[0]!.isbn)!.resolve(cacheFor(visibleTargets[0]!)));
    await waitFor(() => expect(getProviderCache).toHaveBeenCalledTimes(6));
    await waitFor(() =>
      expect(result.current.coverUrls.get(visibleTargets[0]!.workId)).toContain(
        visibleTargets[0]!.workId,
      ),
    );
    expect(maximumActive).toBe(4);

    act(() => {
      visibleTargets.slice(1).forEach((target) => {
        caches.get(target.isbn)!.resolve(cacheFor(target));
      });
    });
    await waitFor(() => expect(result.current.coverUrls.size).toBe(visibleTargets.length));
    expect(result.current.itemCaptions.get(visibleTargets[0]!.workId)).toBe(
      itemFor(visibleTargets[0]!).itemCaption,
    );
    expect(maximumActive).toBe(4);
    expect(getProviderCache).toHaveBeenCalledTimes(visibleTargets.length);
    act(() => result.current.requestCover(outOfOrderTarget.workId));
    expect(getProviderCache).toHaveBeenCalledTimes(visibleTargets.length);
  });

  it("retains survivor URLs and resolves only a newly backfilled work", async () => {
    const getProviderCache = vi.fn(async (isbn: string) => {
      const target = targets.find((candidate) => candidate.isbn === isbn)!;
      return cacheFor(target);
    });
    const saveProviderCache = vi.fn(async (record: ProviderCacheRecord) => record);
    const initial = targets.slice(0, 2);
    const { result, rerender } = renderHook(
      ({ visibleTargets }) =>
        useRecommendationCovers({
          targets: visibleTargets,
          getProviderCache,
          saveProviderCache,
        }),
      { initialProps: { visibleTargets: initial } },
    );
    act(() => result.current.requestCover(initial[1]!.workId));
    await waitFor(() =>
      initial.forEach((target) =>
        expect(result.current.coverUrls.get(target.workId)).toContain(target.workId),
      ),
    );
    const survivorUrl = result.current.coverUrls.get(initial[1]!.workId);
    act(() => result.current.requestCover(targets[2]!.workId));
    getProviderCache.mockClear();

    rerender({ visibleTargets: [initial[1]!, targets[2]!] });
    await waitFor(() =>
      expect(result.current.coverUrls.get(targets[2]!.workId)).toContain(targets[2]!.workId),
    );

    expect(result.current.coverUrls.get(initial[1]!.workId)).toBe(survivorUrl);
    expect(getProviderCache).toHaveBeenCalledOnce();
    expect(getProviderCache).toHaveBeenCalledWith(targets[2]!.isbn);
  });

  it("fences stale-generation results without advancing their pending lane", async () => {
    const initial = targets.slice(0, 5);
    const staleCaches = new Map(
      initial.slice(0, 4).map((target) => [target.isbn, deferred<ProviderCacheRecord | null>()]),
    );
    const getProviderCache = vi.fn((isbn: string) => {
      const target = targets.find((candidate) => candidate.isbn === isbn)!;
      return staleCaches.get(isbn)?.promise ?? Promise.resolve(cacheFor(target));
    });
    const saveProviderCache = vi.fn(async (record: ProviderCacheRecord) => record);
    const { result, rerender } = renderHook(
      ({ visibleTargets }) =>
        useRecommendationCovers({
          targets: visibleTargets,
          getProviderCache,
          saveProviderCache,
        }),
      { initialProps: { visibleTargets: initial } },
    );
    act(() => {
      initial.slice(1).forEach((target) => result.current.requestCover(target.workId));
    });
    await waitFor(() => expect(getProviderCache).toHaveBeenCalledTimes(4));
    expect(getProviderCache).not.toHaveBeenCalledWith(initial[4]!.isbn);

    rerender({ visibleTargets: [targets[5]!] });
    await waitFor(() =>
      expect(result.current.coverUrls.get(targets[5]!.workId)).toContain(targets[5]!.workId),
    );
    await act(async () => {
      initial.slice(0, 4).forEach((target) => {
        staleCaches.get(target.isbn)!.resolve(cacheFor(target));
      });
      await Promise.all([...staleCaches.values()].map(({ promise }) => promise));
    });

    initial.slice(0, 4).forEach((target) => {
      expect(result.current.coverUrls.has(target.workId)).toBe(false);
    });
    expect(getProviderCache).not.toHaveBeenCalledWith(initial[4]!.isbn);
  });

  it("restarts a stale provider resolution when its target becomes current again", async () => {
    const providerResponse = deferred<Response>();
    vi.spyOn(globalThis, "fetch").mockImplementation(() => providerResponse.promise);
    const getProviderCache = vi.fn((isbn: string) => {
      const target = targets.find((candidate) => candidate.isbn === isbn)!;
      return target === targets[0]
        ? Promise.resolve<ProviderCacheRecord | null>(null)
        : Promise.resolve<ProviderCacheRecord | null>(cacheFor(target));
    });
    const saveProviderCache = vi.fn(async (record: ProviderCacheRecord) => record);
    const { result, rerender } = renderHook(
      ({ visibleTargets }) =>
        useRecommendationCovers({
          targets: visibleTargets,
          getProviderCache,
          saveProviderCache,
        }),
      { initialProps: { visibleTargets: [targets[0]!] } },
    );
    await waitFor(() => expect(getProviderCache).toHaveBeenCalledWith(targets[0]!.isbn));

    rerender({ visibleTargets: [targets[1]!] });
    await waitFor(() => expect(result.current.coverUrls.has(targets[1]!.workId)).toBe(true));
    rerender({ visibleTargets: [targets[0]!] });
    await waitFor(() => {
      expect(
        getProviderCache.mock.calls.filter(([isbn]) => isbn === targets[0]!.isbn),
      ).toHaveLength(2);
    });
    act(() => providerResponse.resolve(Response.json({ listing: itemFor(targets[0]!) })));

    await waitFor(() => {
      expect(result.current.coverUrls.get(targets[0]!.workId)).toContain(targets[0]!.workId);
    });
    expect(saveProviderCache).toHaveBeenCalledOnce();
  });
});
