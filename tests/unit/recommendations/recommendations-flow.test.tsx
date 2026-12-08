// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, type MouseEventHandler, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import catalogJson from "@/data/generated/catalog-v1.json";
import recommendationContextJson from "@/data/generated/recommendation-context-v1.json";
import { createExternalWorkNormalizedKeyV1 } from "@/domain/catalog/external-work";
import { catalogV1Schema } from "@/domain/catalog/schema";
import type {
  ProfileAdjustments,
  RecommendationPolicies,
  UserWorkRecord,
} from "@/domain/profile/types";
import { recommendationContextSchema } from "@/domain/recommendation/context-schema";
import { workMatchesMood } from "@/domain/recommendation/mood";
import type { RecommendationPlanEntry } from "@/domain/recommendation/types";
import { resetMoodSession } from "@/features/recommendations/mood-session";
import type { RecommendationMotionListProps } from "@/features/recommendations/recommendation-motion-list";
import { RecommendationsFlow as RecommendationsFlowComponent } from "@/features/recommendations/recommendations-flow";
import { resetSessionPlan } from "@/features/recommendations/session-plan";
import type * as PersistenceModule from "@/infrastructure/db";
import { parseExternalWork, parseUserWork } from "@/infrastructure/db/validation";
import { onboardingStrings, recommendationStrings } from "@/lib/strings";

const featuredItemSelector = "li[data-recommendation-work-id]:not([data-carousel-clone])";

vi.mock("@tanstack/react-router", () => ({
  useRouterState: () => testState.searchStr,
  Link: ({
    "aria-label": ariaLabel,
    children,
    className,
    "data-recommendation-identity-rail": identityRail,
    "data-recommendation-select": recommendationSelect,
    onClick,
    params,
    search,
    to,
  }: {
    "aria-label"?: string;
    children: ReactNode;
    className?: string;
    "data-recommendation-identity-rail"?: boolean;
    "data-recommendation-select"?: boolean;
    onClick?: MouseEventHandler<HTMLAnchorElement>;
    params?: { workId: string };
    search?: Record<string, string>;
    to: string;
  }) => (
    <a
      aria-label={ariaLabel}
      className={className}
      data-recommendation-identity-rail={identityRail || undefined}
      data-recommendation-select={recommendationSelect || undefined}
      href={`${params === undefined ? to : to.replace("$workId", params.workId)}${
        search === undefined ? "" : `?${new URLSearchParams(search).toString()}`
      }`}
      onClick={onClick}
    >
      {children}
    </a>
  ),
}));

const testState = vi.hoisted(() => ({
  buildPlan: vi.fn(),
  coverPriorities: [] as boolean[],
  coverUrls: [] as Array<string | null | undefined>,
  adjustments: { axes: {}, themes: {} } as ProfileAdjustments,
  getRecommendationCache: vi.fn(),
  getProviderCache: vi.fn(),
  loadMotionList: vi.fn(),
  motionListRenders: [] as string[][],
  searchStr: "",
  policies: {
    preferCompleted: false,
    preferHidden: false,
    preferVerified: false,
    excludeIncomplete: false,
  } as RecommendationPolicies,
  savePolicies: vi.fn(),
  saveProviderCache: vi.fn(),
  saveRecommendationCache: vi.fn(),
  saveUserWork: vi.fn(),
  removeUserWorkIfUnchanged: vi.fn(),
  addUserWorkIfAbsent: vi.fn(),
  userWorks: [] as UserWorkRecord[],
  externalWorks: [] as PersistenceModule.ExternalWorkRecord[],
  catalog: null as unknown,
}));

let motionPreferenceListener: ((event: { matches: boolean }) => void) | null = null;
const motionPreferenceListeners = new Set<(event: { matches: boolean }) => void>();

function TestMotionList({ items, shortage }: RecommendationMotionListProps) {
  testState.motionListRenders.push(items.map((item) => item.workId));
  return (
    <>
      {items.map((item) => (
        <li data-recommendation-work-id={item.workId} key={item.workId}>
          {item.content}
        </li>
      ))}
      {shortage}
    </>
  );
}

vi.mock("@/domain/recommendation/rank", () => ({
  buildRecommendationPlan: testState.buildPlan,
}));

vi.mock("@/domain/recommendation/ordering", () => ({
  selectRecommendationPlanEntries: (plan: readonly RecommendationPlanEntry[]) => plan.slice(0, 10),
  backfillRecommendationPlanEntries: ({
    excludedWorkIds,
    plan,
    survivors,
  }: {
    excludedWorkIds: readonly string[];
    plan: readonly RecommendationPlanEntry[];
    survivors: readonly RecommendationPlanEntry[];
  }) => {
    const excluded = new Set(excludedWorkIds);
    const survivorIds = new Set(survivors.map((entry) => entry.workId));
    const next = [...survivors];
    for (const entry of plan) {
      if (next.length >= 10) break;
      if (!excluded.has(entry.workId) && !survivorIds.has(entry.workId)) next.push(entry);
    }
    return next;
  },
}));

vi.mock("@/components/cover/CoverImage", () => ({
  coverSourceForSize: (source: string, size: number) =>
    `${source}${source.includes("?") ? "&" : "?"}_ex=${String(size)}x${String(size)}`,
  CoverImage: function MockCoverImage({
    className,
    coverUrl,
    onVisible,
    priority = false,
    title,
  }: {
    className?: string;
    coverUrl?: string | null;
    onVisible?: () => void;
    priority?: boolean;
    title: string;
  }) {
    testState.coverPriorities.push(priority);
    testState.coverUrls.push(coverUrl);
    useEffect(() => {
      onVisible?.();
    }, [onVisible]);
    return (
      <span
        aria-label={title}
        className={className}
        data-cover-priority={priority ? "high" : "normal"}
        data-cover-visibility={onVisible === undefined ? "untracked" : "tracked"}
        data-cover-url={coverUrl ?? undefined}
        role="img"
      />
    );
  },
}));

vi.mock("@/features/catalog/catalog-provider", () => ({
  useCatalog: () => testState.catalog,
}));

vi.mock("@/features/recommendations/recommendation-motion-loader", () => ({
  loadRecommendationMotionList: testState.loadMotionList,
}));

vi.mock("@/infrastructure/db", async (importOriginal) => ({
  ...(await importOriginal<typeof PersistenceModule>()),
  usePersistence: () => ({
    status: { state: "ready", mode: "indexeddb", warning: null },
    userWorks: testState.userWorks,
    externalWorks: testState.externalWorks,
    adjustments: testState.adjustments,
    policies: testState.policies,
    getRecommendationCache: testState.getRecommendationCache,
    getProviderCache: testState.getProviderCache,
    saveRecommendationCache: testState.saveRecommendationCache,
    savePolicies: testState.savePolicies,
    saveProviderCache: testState.saveProviderCache,
    saveUserWork: testState.saveUserWork,
    removeUserWorkIfUnchanged: testState.removeUserWorkIfUnchanged,
    addUserWorkIfAbsent: testState.addUserWorkIfAbsent,
  }),
}));

const catalog = catalogV1Schema.parse(catalogJson);
const recommendationContext = recommendationContextSchema.parse(recommendationContextJson);
const INPUT_HASH = "0".repeat(64);

function externalFixture(
  digit: string,
  readingState: UserWorkRecord["readingState"] = "completed",
) {
  const title = `外部作品${digit}`;
  const id = `ext:rakuten:v1:${digit.repeat(64)}`;
  return parseExternalWork({
    id,
    normalizedKey: createExternalWorkNormalizedKeyV1(title, "著者"),
    title,
    creators: ["著者"],
    isbnSamples: ["9784088725093"],
    record: { workId: id, readingState, reaction: "liked", updatedAt: "2026-10-12T00:00:00.000Z" },
  });
}

function RecommendationsFlow(
  props: Omit<ComponentProps<typeof RecommendationsFlowComponent>, "context"> = {},
) {
  return <RecommendationsFlowComponent {...props} context={recommendationContext} />;
}

const representativeWorkByIsbn = new Map(
  catalog.works.flatMap((work) => {
    const representativeVolumeId = catalog.representativeVolumeByWorkId[work.id];
    const volume = catalog.volumes.find((candidate) => candidate.id === representativeVolumeId);
    return volume === undefined ? [] : [[volume.isbn, work] as const];
  }),
);

function freshProviderRecord(isbn: string) {
  const work = representativeWorkByIsbn.get(isbn);
  if (work === undefined) return null;
  return {
    workId: work.id,
    provider: "rakuten" as const,
    isbn,
    imageUrl: `https://thumbnail.image.rakuten.co.jp/${work.id}.jpg`,
    itemCaption: `${work.title}の作品紹介です。`,
    fetchedAt: "2026-08-15T00:00:00.000Z",
    commercialExpiresAt: "2099-08-15T00:00:00.000Z",
    metadataExpiresAt: "2099-08-15T00:00:00.000Z",
  };
}

function makePlan(count = 12): RecommendationPlanEntry[] {
  const eligible = catalog.works.filter(
    (work) =>
      work.eligibility.recommendationEligible &&
      recommendationContext.constraintByWorkId[work.id] !== undefined,
  );
  const anchor = eligible[0];
  if (anchor === undefined) throw new Error("Expected an anchor fixture");
  return eligible.slice(5, 5 + count).map((work, index) => {
    const metadata = recommendationContext.constraintByWorkId[work.id];
    if (metadata === undefined) throw new Error(`Missing recommendation metadata: ${work.id}`);
    return {
      workId: work.id,
      tasteScore: 0.9 - index * 0.01,
      confidence: 0.8,
      confidenceLevel: "normal",
      bestAnchorId: anchor.id,
      contributions: [
        {
          source: "similarity",
          group: "narrative",
          factorId: "strategy",
          value: 0.2,
          anchorWorkIds: [anchor.id],
          explainable: true,
        },
      ],
      penaltiesApplied: [],
      isDiscovery: metadata.catalogRole === "discovery",
      majorThemeKey: `fixture:${work.id}`,
      seriesGroupId: metadata.seriesGroupId ?? work.id,
    };
  });
}

function makePlanWithExpandedEvidence(includeCaution: boolean): RecommendationPlanEntry[] {
  const plan = makePlan();
  const first = plan[0];
  if (first === undefined) throw new Error("Expected an expanded evidence fixture");
  const anchorWorkIds = first.bestAnchorId === null ? [] : [first.bestAnchorId];
  const contributions: RecommendationPlanEntry["contributions"] = [
    {
      source: "similarity",
      group: "narrative",
      factorId: "strategy",
      value: 0.3,
      anchorWorkIds,
      explainable: true,
    },
    {
      source: "similarity",
      group: "theme",
      factorId: "adventure",
      value: 0.2,
      anchorWorkIds,
      explainable: true,
    },
    {
      source: "similarity",
      group: "art",
      factorId: "artDensity",
      value: 0.1,
      anchorWorkIds,
      explainable: true,
    },
    ...(includeCaution
      ? [
          {
            source: "similarity" as const,
            group: "tone" as const,
            factorId: "darkness" as const,
            value: -0.4,
            anchorWorkIds,
            explainable: true,
          },
        ]
      : []),
  ];

  return plan.map((entry, index) => (index === 0 ? { ...entry, contributions } : entry));
}

function cacheRecord(plan: readonly RecommendationPlanEntry[], inputHash = INPUT_HASH) {
  return {
    schemaVersion: 1 as const,
    engineVersion: "taste-v1" as const,
    inputHash,
    plan: [...plan],
    computedAt: "2026-08-14T10:00:00+09:00",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

beforeEach(() => {
  const plan = makePlan();
  const anchorIds = catalog.works.slice(0, 5).map((work) => work.id);
  testState.catalog = catalog;
  testState.externalWorks = [];
  testState.userWorks = anchorIds.map((workId) => ({
    workId,
    readingState: "completed",
    reaction: "liked",
    updatedAt: "2026-08-14T09:00:00+09:00",
  }));
  testState.adjustments = { axes: {}, themes: {} };
  testState.policies = {
    preferCompleted: false,
    preferHidden: false,
    preferVerified: false,
    excludeIncomplete: false,
  };
  testState.buildPlan.mockReset();
  testState.coverPriorities.length = 0;
  testState.coverUrls.length = 0;
  testState.buildPlan.mockReturnValue(plan);
  testState.getRecommendationCache.mockReset();
  testState.getRecommendationCache.mockResolvedValue(cacheRecord(plan));
  testState.saveRecommendationCache.mockReset();
  testState.saveRecommendationCache.mockResolvedValue(undefined);
  testState.getProviderCache.mockReset();
  testState.getProviderCache.mockImplementation(async (isbn: string) => freshProviderRecord(isbn));
  testState.saveProviderCache.mockReset();
  testState.saveProviderCache.mockImplementation(async (record) => record);
  testState.savePolicies.mockReset();
  testState.savePolicies.mockResolvedValue(undefined);
  testState.saveUserWork.mockReset();
  testState.saveUserWork.mockImplementation(async (record: UserWorkRecord) =>
    parseUserWork(record),
  );
  testState.removeUserWorkIfUnchanged.mockReset();
  testState.removeUserWorkIfUnchanged.mockResolvedValue("removed");
  testState.addUserWorkIfAbsent.mockReset();
  testState.addUserWorkIfAbsent.mockImplementation(async (record: UserWorkRecord) => ({
    kind: "added",
    record,
  }));
  testState.loadMotionList.mockReset();
  testState.loadMotionList.mockResolvedValue(TestMotionList);
  testState.motionListRenders.length = 0;
  testState.searchStr = "";
  motionPreferenceListener = null;
  motionPreferenceListeners.clear();
  vi.stubGlobal("crypto", {
    subtle: {
      digest: vi.fn().mockResolvedValue(new Uint8Array(32).buffer),
    },
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    return window.setTimeout(() => callback(performance.now()), 0);
  });
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => window.clearTimeout(handle));
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
      motionPreferenceListeners.add(listener);
      motionPreferenceListener = (event) =>
        [...motionPreferenceListeners].forEach((notify) => notify(event));
    },
    removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
      motionPreferenceListeners.delete(listener);
    },
  }));
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value() {
      this.removeAttribute("open");
    },
  });
});

afterEach(() => {
  cleanup();
  resetMoodSession();
  resetSessionPlan();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("RecommendationsFlow", () => {
  it("restores controlled URL moods on history changes without saving a profile", async () => {
    const onMoodChange = vi.fn();
    const { container, rerender } = render(
      <RecommendationsFlow mood="warm" onMoodChange={onMoodChange} />,
    );
    await waitFor(() =>
      expect(
        container
          .querySelector("[data-recommendation-mood]")
          ?.getAttribute("data-recommendation-mood"),
      ).toBe("warm"),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: "テンポが速い話" }).getAttribute("aria-disabled"),
      ).not.toBe("true"),
    );
    fireEvent.click(screen.getByRole("radio", { name: "テンポが速い話" }));
    await waitFor(() => expect(onMoodChange).toHaveBeenCalledWith("fastPaced"));
    rerender(<RecommendationsFlow mood="fastPaced" onMoodChange={onMoodChange} />);
    expect(
      container
        .querySelector("[data-recommendation-mood]")
        ?.getAttribute("data-recommendation-mood"),
    ).toBe("fastPaced");
    rerender(<RecommendationsFlow mood="warm" onMoodChange={onMoodChange} />);
    expect(
      container
        .querySelector("[data-recommendation-mood]")
        ?.getAttribute("data-recommendation-mood"),
    ).toBe("warm");
    rerender(<RecommendationsFlow mood={null} onMoodChange={onMoodChange} />);
    expect(
      container
        .querySelector("[data-recommendation-mood]")
        ?.getAttribute("data-recommendation-mood"),
    ).toBe("none");
    expect(testState.saveUserWork).not.toHaveBeenCalled();
  });

  it("counts both persistence stores while keeping external records outside recommendation input", async () => {
    testState.externalWorks = [externalFixture("1"), externalFixture("2", "hidden")];
    const { rerender } = render(<RecommendationsFlow />);
    const region = await screen.findByRole("region", {
      name: recommendationStrings.criteria.heading,
    });
    expect(region.textContent).toContain("好きな 5作品の分析");
    expect(region.textContent).toContain(
      "全記録 7作品・苦手／中断の入力 0作品・記録による候補除外 5作品",
    );
    expect(screen.getByRole("link", { name: /読んだ 6作品/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /興味なし 1作品/ })).toBeTruthy();
    const hashCalls = vi.mocked(globalThis.crypto.subtle.digest).mock.calls.length;
    testState.externalWorks = [testState.externalWorks[0]!];
    rerender(<RecommendationsFlow />);
    expect(region.textContent).toContain(
      "全記録 6作品・苦手／中断の入力 0作品・記録による候補除外 5作品",
    );
    expect(region.textContent).toContain("好きな 5作品の分析");
    expect(screen.queryByRole("link", { name: /興味なし 1作品/ })).toBeNull();
    expect(vi.mocked(globalThis.crypto.subtle.digest).mock.calls).toHaveLength(hashCalls);
  });

  it("counts liked analysis separately from planned, unrated, negative and external records", async () => {
    const ids = catalog.works
      .filter(
        (work) =>
          work.eligibility.recommendationEligible &&
          !testState.userWorks.some((record) => record.workId === work.id),
      )
      .slice(0, 6)
      .map((work) => work.id);
    testState.userWorks = [
      ...testState.userWorks,
      ...ids.map((workId, index) => ({
        workId,
        readingState: (
          ["planned", "completed", "completed", "completed", "dropped", "hidden"] as const
        )[index]!,
        ...(index === 2
          ? { reaction: "neutral" as const }
          : index === 3
            ? { reaction: "disliked" as const }
            : {}),
        updatedAt: "2026-10-09T00:00:00.000Z",
      })),
    ];
    testState.externalWorks = [externalFixture("1")];
    render(<RecommendationsFlow />);
    const region = await screen.findByRole("region", {
      name: recommendationStrings.criteria.heading,
    });
    expect(region.textContent).toContain("好きな 5作品の分析");
    expect(region.textContent).toContain(
      "全記録 12作品・苦手／中断の入力 2作品・記録による候補除外 10作品",
    );
    expect(region.textContent).toContain("外部作品は分析の対象外");
    expect(screen.getByRole("link", { name: /途中でやめた 1作品/ })).toBeTruthy();
  });

  it("reuses the exact cached plan when Update applies a changed input hash", async () => {
    const nextHash = "01".repeat(32);
    const plan = makePlan();
    vi.mocked(globalThis.crypto.subtle.digest)
      .mockReset()
      .mockResolvedValueOnce(new Uint8Array(32).buffer)
      .mockResolvedValue(new Uint8Array(32).fill(1).buffer);
    testState.getRecommendationCache.mockImplementation(async (inputHash: string) =>
      cacheRecord(plan, inputHash),
    );

    const { container, rerender } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(
        container
          .querySelector("main[data-recommendation-input-hash]")
          ?.getAttribute("data-recommendation-input-hash"),
      ).toBe(INPUT_HASH);
    });

    expect(screen.queryByRole("button", { name: "更新" })).toBeNull();
    testState.userWorks = testState.userWorks.map((record, index) =>
      index === 0 ? { ...record, reaction: "favorite" } : record,
    );
    rerender(<RecommendationsFlow />);
    const update = await screen.findByRole<HTMLButtonElement>("button", { name: "更新" });
    await waitFor(() => expect(update.disabled).toBe(false));
    update.focus();
    fireEvent.click(update);

    await waitFor(() => {
      expect(
        container
          .querySelector("main[data-recommendation-input-hash]")
          ?.getAttribute("data-recommendation-input-hash"),
      ).toBe(nextHash);
    });
    expect(testState.getRecommendationCache).toHaveBeenCalledWith(nextHash);
    expect(testState.buildPlan).not.toHaveBeenCalled();
    expect(testState.saveRecommendationCache).not.toHaveBeenCalled();
    expect(screen.getByText(recommendationStrings.announcements.updatedUnchanged)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "更新" })).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })),
    );
  });

  it("keeps the displayed plan while a changed input recomputes", async () => {
    const nextHash = "01".repeat(32);
    const initialPlan = makePlan();
    const nextPlan = [...initialPlan].reverse();
    const pendingCache = deferred<ReturnType<typeof cacheRecord>>();
    vi.mocked(globalThis.crypto.subtle.digest)
      .mockReset()
      .mockResolvedValueOnce(new Uint8Array(32).buffer)
      .mockResolvedValue(new Uint8Array(32).fill(1).buffer);
    testState.getRecommendationCache.mockImplementation((inputHash: string) =>
      inputHash === INPUT_HASH ? Promise.resolve(cacheRecord(initialPlan)) : pendingCache.promise,
    );

    const { container, rerender } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const initialIds = [...container.querySelectorAll<HTMLElement>(featuredItemSelector)].map(
      (element) => element.dataset.recommendationWorkId,
    );

    testState.userWorks = testState.userWorks.map((record, index) =>
      index === 0 ? { ...record, reaction: "favorite" } : record,
    );
    rerender(<RecommendationsFlow />);
    const update = await screen.findByRole<HTMLButtonElement>("button", { name: "更新" });
    await waitFor(() => expect(update.disabled).toBe(false));
    update.focus();
    fireEvent.click(update);

    const updating = await screen.findByRole<HTMLButtonElement>("button", {
      name: "更新しています…",
    });
    expect(updating.disabled).toBe(true);
    expect(updating.getAttribute("aria-busy")).toBe("true");
    const tasteLink = screen.getByRole("link", { name: "Manga DNA" });
    tasteLink.focus();
    await act(() => new Promise((resolve) => window.setTimeout(resolve, 225)));
    expect(screen.queryByText("おすすめを計算しています…")).toBeNull();
    expect(
      [...container.querySelectorAll<HTMLElement>(featuredItemSelector)].map(
        (element) => element.dataset.recommendationWorkId,
      ),
    ).toEqual(initialIds);
    expect(container.querySelector("main")?.getAttribute("data-recommendation-input-hash")).toBe(
      INPUT_HASH,
    );

    await act(async () => {
      pendingCache.resolve(cacheRecord(nextPlan, nextHash));
      await pendingCache.promise;
    });
    await waitFor(() => {
      expect(container.querySelector("main")?.getAttribute("data-recommendation-input-hash")).toBe(
        nextHash,
      );
    });
    expect(
      [...container.querySelectorAll<HTMLElement>(featuredItemSelector)].map(
        (element) => element.dataset.recommendationWorkId,
      ),
    ).toEqual(nextPlan.slice(0, 10).map((entry) => entry.workId));
    expect(screen.getByText(recommendationStrings.announcements.updated)).toBeTruthy();
    expect(document.activeElement).toBe(tasteLink);
  });

  it("does not start a calculation after unmounting during a cache read", async () => {
    const pendingCache = deferred<ReturnType<typeof cacheRecord> | null>();
    testState.getRecommendationCache.mockReturnValue(pendingCache.promise);
    const { unmount } = render(<RecommendationsFlow />);

    await waitFor(() => expect(testState.getRecommendationCache).toHaveBeenCalledOnce());
    unmount();
    await act(async () => {
      pendingCache.resolve(null);
      await pendingCache.promise;
    });

    expect(testState.buildPlan).not.toHaveBeenCalled();
  });

  it("renders a cache hit as a grounded list with stable provenance hooks", async () => {
    const plan = makePlan(14);
    testState.getRecommendationCache.mockResolvedValue(cacheRecord(plan));
    const { container } = render(<RecommendationsFlow />);

    const list = await waitFor(() => {
      const element = container.querySelector("ul.recommendations-list");
      expect(element).toBeTruthy();
      return element as HTMLUListElement;
    });
    expect(list.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    expect(list.querySelectorAll("[data-carousel-clone]")).toHaveLength(0);
    for (const clone of list.querySelectorAll("[data-carousel-clone]")) {
      expect(clone.getAttribute("aria-hidden")).toBe("true");
      expect(clone.hasAttribute("inert")).toBe(true);
    }
    expect(
      list.querySelectorAll("[data-carousel-clone] [data-cover-visibility='tracked']"),
    ).toHaveLength(0);
    expect(
      list.querySelectorAll("[data-carousel-clone] [data-cover-priority='high']"),
    ).toHaveLength(0);
    expect(testState.buildPlan).not.toHaveBeenCalled();
    const cards = list.querySelectorAll(featuredItemSelector);
    expect(cards).toHaveLength(10);
    const lead = cards[0]?.querySelector("[data-contribution-summary]");
    expect(lead?.textContent).toContain("頭脳で解決する展開");
    expect(JSON.parse(lead?.getAttribute("data-contribution-summary") ?? "null")).toMatchObject({
      text: lead?.textContent,
      source: "similarity",
      group: "narrative",
      factorId: "strategy",
    });
    const firstCard = cards[0] as HTMLElement;
    const selectedWorkId = firstCard.getAttribute("data-recommendation-work-id");
    const selectButton = firstCard.querySelector<HTMLAnchorElement>("[data-recommendation-select]");
    if (selectButton === null || selectedWorkId === null) {
      throw new Error("Expected a selectable personalized recommendation");
    }
    const article = firstCard.querySelector("article");
    expect(article?.getAttribute("data-personalized-recommendation-card")).toBe(selectedWorkId);
    expect(article?.getAttribute("tabindex")).toBe("-1");
    expect(article?.hasAttribute("data-expanded")).toBe(false);
    expect(selectButton.getAttribute("href")).toBe(`/works/${selectedWorkId}`);
    expect(within(firstCard).getByText(/分析の確信度: ふつう/u)).toBeTruthy();
    expect(firstCard.querySelector("details")).toBeNull();
    expect(within(firstCard).getAllByRole("button")).toHaveLength(4);
    expect(container.querySelector("[data-personalized-recommendation-detail]")).toBeNull();
    expect(firstCard.querySelector(".lucide-bookmark")?.getAttribute("aria-hidden")).toBe("true");
    const plannedAction = within(firstCard).getByRole("button", { name: "読みたい" });
    expect(plannedAction.className).toContain("cover-save-toggle");
    expect(plannedAction.className).toContain("size-[var(--control-min-size)]");
    expect(plannedAction.getAttribute("aria-pressed")).toBe("false");
    expect(firstCard.querySelector("h3")?.className).toContain("line-clamp-2");
    expect(lead?.className).toContain("stage-card__reason");
    expect(lead?.className).toContain("line-clamp-3");
    expect(selectButton.className).toContain("stage-card__artwork");
    expect(selectButton.className).toContain("w-fit");
    expect(selectButton.querySelector('[role="img"]')?.className).toContain(
      "shadow-[var(--shadow-cover-featured)]",
    );
    expect(article?.className).toContain("md:h-[28rem]");
    expect(article?.className).toContain("overflow-hidden");
    expect(article?.className).not.toContain("hover:border");
    const title = firstCard.querySelector("h3");
    const actionRail = firstCard.querySelector(".stage-card__actions");
    if (title === null || lead === null || lead === undefined || actionRail === null) {
      throw new Error("Expected featured card title, reason, and action rail");
    }
    expect(title.className).toContain("h-[3.25rem]");
    expect(title.compareDocumentPosition(selectButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(selectButton.compareDocumentPosition(lead) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(lead.compareDocumentPosition(actionRail) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(actionRail?.className).toContain("flex-nowrap");
    expect(actionRail?.className).toContain("min-h-[var(--control-min-size)]");
    expect(actionRail?.contains(plannedAction)).toBe(true);
    expect(
      actionRail?.contains(within(firstCard).getByRole("button", { name: /をクイック表示$/u })),
    ).toBe(true);
    expect(firstCard.querySelector(".lucide-bookmark")?.getAttribute("class")).toContain("size-5");
    expect(plannedAction.className).not.toContain("absolute");
    expect(within(firstCard).getByRole("button", { name: "読んだ" })).toBeTruthy();
    expect(within(firstCard).getByRole("button", { name: "興味なし" })).toBeTruthy();
    expect(container.querySelector("main")?.getAttribute("data-recommendation-input-hash")).toBe(
      INPUT_HASH,
    );
    expect(screen.getAllByRole("checkbox", { name: /優先|重視/u })).toHaveLength(3);
    expect(screen.queryByRole("checkbox", { name: /未完/u })).toBeNull();
    expect(container.querySelectorAll('[data-cover-priority="high"]')).toHaveLength(1);
    const ranking = screen.getByRole("list", { name: "あなたの 11〜20位" });
    expect(within(ranking).getAllByRole("link", { name: /^\d+位/u })).toHaveLength(
      plan.length - 10,
    );
    // Ranks 11-20 are expand cards: Quick Preview stands in where they cannot expand.
    expect(within(ranking).getAllByRole("button", { name: /クイック表示/u })).toHaveLength(
      plan.length - 10,
    );
    expect(within(list).queryAllByRole("link", { name: /^\d+位/u })).toHaveLength(0);
    const firstRankingCard = within(ranking).getAllByRole("listitem")[0];
    // The article owns the width so it can widen; the list item only holds the place.
    expect(firstRankingCard?.className).not.toContain("w-44");
    expect(firstRankingCard?.className).not.toContain("md:min-w-[4.5rem]");
    expect(firstRankingCard?.getAttribute("data-ranking-kind")).toBe("personalized-ranking");
    expect(firstRankingCard?.getAttribute("data-ranking-position")).toBe("11");
    const firstRankingArticle = firstRankingCard?.querySelector<HTMLElement>(
      '[data-recommendation-shelf-card="ranking"]',
    );
    expect(firstRankingArticle?.className).toContain("w-44");
    expect(
      firstRankingArticle?.querySelector("[data-expandable-panel]")?.hasAttribute("inert"),
    ).toBe(true);
    expect(
      firstRankingArticle?.querySelector("[data-expandable-panel] [data-contribution-summary]"),
    ).toBeTruthy();
    expect([...ranking.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual(
      plan.slice(10).map((entry) => `/works/${entry.workId}`),
    );
    expect(firstRankingCard?.querySelector('[data-ranking-editorial-position="true"]')).toBeNull();
    const firstRankingWork = catalog.works.find((work) => work.id === plan[10]?.workId);
    if (firstRankingWork === undefined) throw new Error("Missing first ranking work");
    expect(firstRankingCard?.querySelector('[data-ranking-label="true"]')?.textContent).toBe(
      firstRankingWork.genres
        .slice(0, 3)
        .map((genre) => onboardingStrings.step1.genreLabels[genre])
        .join(" · "),
    );
    const anchorCards = container.querySelectorAll<HTMLElement>(
      '[data-recommendation-shelf-card="anchor"]',
    );
    expect(anchorCards).toHaveLength(Math.min(plan.length - 10, 8));
    const lensAnchorTitle = catalog.works.find((work) => work.id === plan[0]?.bestAnchorId)?.title;
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: recommendationStrings.lensShelves.anchor.title(lensAnchorTitle ?? ""),
      }),
    ).toBeTruthy();
    for (const anchorCard of anchorCards) {
      expect(anchorCard.getAttribute("data-lead-anchor-work-ids")).not.toBe("");
      expect(within(anchorCard).getByRole("button", { name: /クイック表示/u })).toBeTruthy();
      expect(within(anchorCard).queryByText(/^(高い|ふつう|低め)$/u)).toBeNull();
      expect(within(anchorCard).queryByText("好きな作品との接点")).toBeNull();
      const title = within(anchorCard).getByRole("heading", { level: 3 });
      expect(within(anchorCard).getByRole("link").contains(title)).toBe(true);
      const reason = anchorCard.querySelector("[data-contribution-summary]");
      const anchorTitle = reason?.querySelector("strong")?.textContent;
      expect(anchorTitle).toBe(lensAnchorTitle);
      await waitFor(() => {
        expect(anchorCard.querySelector("[data-expandable-panel]")?.textContent).toContain(
          `${title.textContent}の作品紹介です。`,
        );
      });
    }
    expect(list.getAttribute("data-recommendation-motion")).toBe("static");
    expect(testState.loadMotionList).not.toHaveBeenCalled();
    expect(
      firstCard
        .querySelector("[data-recommendation-select] [role='img']")
        ?.getAttribute("data-cover-priority"),
    ).toBe("high");
    expect(
      cards[1]
        ?.querySelector("[data-recommendation-select] [role='img']")
        ?.getAttribute("data-cover-priority"),
    ).toBe("normal");
    expect(
      cards[1]
        ?.querySelector("[data-recommendation-select] [role='img']")
        ?.getAttribute("data-cover-visibility"),
    ).toBe("tracked");
    await waitFor(() => {
      expect(
        firstCard
          .querySelector("[data-recommendation-select] [role='img']")
          ?.getAttribute("data-cover-url"),
      ).toBe(`https://thumbnail.image.rakuten.co.jp/${makePlan()[0]!.workId}.jpg`);
      expect(
        firstCard
          .querySelector("[data-recommendation-select] [role='img']")
          ?.getAttribute("data-cover-visibility"),
      ).toBe("tracked");
      expect(firstCard.querySelector('[data-recommendation-backdrop="true"]')).toBeNull();
      expect(firstCard.querySelectorAll("[data-recommendation-select] [role='img']")).toHaveLength(
        1,
      );
      const backdrop = firstCard.querySelector<HTMLImageElement>(
        "[data-recommendation-card-backdrop]",
      );
      expect(backdrop?.getAttribute("src")).toBe(
        `https://thumbnail.image.rakuten.co.jp/${makePlan()[0]!.workId}.jpg?_ex=400x400`,
      );
      expect(backdrop?.getAttribute("alt")).toBe("");
      expect(backdrop?.getAttribute("aria-hidden")).toBe("true");
      expect(backdrop?.getAttribute("loading")).toBe("lazy");
      expect(firstCard.querySelector("[data-recommendation-card-scrim]")?.className).toContain(
        "bg-hero-scrim",
      );
    });

    const completed = within(firstCard).getByRole("button", { name: "読んだ" });
    fireEvent.mouseOver(completed);
    fireEvent.focus(completed);
    expect(testState.loadMotionList).not.toHaveBeenCalled();
  });

  it("keeps lead evidence visible and the full mobile preview reachable", async () => {
    const plan = makePlanWithExpandedEvidence(true);
    const first = plan[0];
    if (first === undefined) throw new Error("Missing caution fixture entry");
    testState.getRecommendationCache.mockResolvedValue(cacheRecord(plan));

    const onPreviewClose = vi.fn();
    const onPreviewOpen = vi.fn();
    const view = render(
      <RecommendationsFlow onPreviewClose={onPreviewClose} onPreviewOpen={onPreviewOpen} />,
    );
    const { container } = view;
    const firstCard = await waitFor(() => {
      const element = container.querySelector<HTMLElement>(
        `ul.recommendations-list ${featuredItemSelector}`,
      );
      expect(element).toBeTruthy();
      return element as HTMLElement;
    });
    const selectButton = firstCard.querySelector<HTMLAnchorElement>("[data-recommendation-select]");
    if (selectButton === null) throw new Error("Missing recommendation identity link");
    expect(selectButton.getAttribute("href")).toBe(`/works/${first.workId}`);
    expect(firstCard.querySelectorAll("[data-contribution-summary]")).toHaveLength(1);
    expect(firstCard.querySelectorAll("[data-recommendation-select] [role='img']")).toHaveLength(1);

    const featuredTitle = firstCard.querySelector("h3")?.textContent ?? "";
    const previewButton = within(firstCard).getByRole("button", {
      name: `「${featuredTitle}」をクイック表示`,
    });
    expect(previewButton.getAttribute("aria-label")).toBe(`「${featuredTitle}」をクイック表示`);
    expect(previewButton.textContent?.replaceAll(/\s+/gu, "")).toBe("");
    expect(previewButton.textContent).not.toContain(featuredTitle);
    expect(previewButton.className).toContain("size-[var(--control-min-size)]");
    expect(previewButton.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    previewButton.focus();
    expect(document.activeElement).toBe(previewButton);
    fireEvent.click(previewButton);
    expect(onPreviewOpen).toHaveBeenCalledWith(first.workId);
    view.rerender(
      <RecommendationsFlow
        onPreviewClose={onPreviewClose}
        onPreviewOpen={onPreviewOpen}
        previewWorkId={first.workId}
      />,
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "おすすめ理由" })).toBeTruthy();
    expect(within(dialog).getByText(/描き込みの密度/u)).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "好みと異なる点" })).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "作品詳細を見る" }).getAttribute("href")).toBe(
      `/works/${first.workId}`,
    );
    expect(within(dialog).getAllByRole("button")).toHaveLength(4);

    view.rerender(
      <RecommendationsFlow onPreviewClose={onPreviewClose} onPreviewOpen={onPreviewOpen} />,
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(previewButton));
  });

  it("signals asynchronous plan readiness without overriding a restored history scroll with a shelf jump", async () => {
    const cached = deferred<ReturnType<typeof cacheRecord>>();
    testState.getRecommendationCache.mockReturnValueOnce(cached.promise);
    const onReady = vi.fn();
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });
    const view = render(
      <RecommendationsFlow onReady={onReady} restoreShelfFromUrl={false} shelf="ranking" />,
    );
    await waitFor(() => expect(testState.getRecommendationCache).toHaveBeenCalled());
    expect(onReady).not.toHaveBeenCalled();
    await act(async () => {
      cached.resolve(cacheRecord(makePlan()));
      await cached.promise;
    });
    await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1));
    expect(scrollIntoView).not.toHaveBeenCalled();
    view.rerender(<RecommendationsFlow restoreShelfFromUrl={false} shelf="discovery" />);
    expect(scrollIntoView).not.toHaveBeenCalled();
    view.rerender(<RecommendationsFlow restoreShelfFromUrl shelf="ranking" />);
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
  });

  it("restores a URL preview to a current trigger after remount and uses a heading fallback", async () => {
    const first = makePlan()[0]!;
    const view = render(<RecommendationsFlow previewWorkId={first.workId} />);
    await screen.findByRole("dialog");
    const title = catalog.works.find((work) => work.id === first.workId)!.title;
    const trigger = [
      ...view.container.querySelectorAll<HTMLButtonElement>("button[aria-label]"),
    ].find(
      (button) =>
        button.getAttribute("aria-label") === recommendationStrings.quickPreview.open(title) &&
        button.closest("[inert], [data-carousel-clone]") === null,
    )!;
    view.rerender(<RecommendationsFlow />);
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    view.rerender(<RecommendationsFlow previewWorkId={first.workId} genre="horror" />);
    await screen.findByRole("dialog");
    view.rerender(<RecommendationsFlow genre="horror" />);
    await waitFor(() => expect(document.activeElement?.id).toBe("recommendation-page-heading"));
  });

  it("keeps stale planned actions insert-only and preserves authoritative completed records", async () => {
    const first = makePlan()[0]!;
    testState.addUserWorkIfAbsent.mockResolvedValue({
      kind: "existing",
      record: {
        workId: first.workId,
        readingState: "completed",
        reaction: "favorite",
        updatedAt: "2026-10-07T00:00:00Z",
      },
    });
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10));
    const card = container.querySelector<HTMLElement>(featuredItemSelector)!;
    fireEvent.click(within(card).getByRole("button", { name: "読みたい" }));
    await waitFor(() => expect(testState.addUserWorkIfAbsent).toHaveBeenCalledTimes(1));
    expect(testState.saveUserWork).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.getByText(
          recommendationStrings.announcements.alreadyRecorded(
            catalog.works.find((work) => work.id === first.workId)!.title,
          ),
        ),
      ).toBeTruthy(),
    );
  });

  it.each([
    ["dropped", "completed", "良かった"],
    ["completed", "completed", "良かった"],
    ["completed", "completed", "普通"],
    ["dropped", "hidden", null],
  ] as const)(
    "normalizes %s reasons after a stale conflict and retry to %s (%s)",
    async (previousState, nextState, reactionLabel) => {
      const first = makePlan()[0]!;
      const previous = parseUserWork({
        workId: first.workId,
        readingState: previousState,
        reaction: "disliked",
        negativeReasons: ["tooSlow"],
        ...(previousState === "dropped" ? { droppedReasons: ["tooDark"] } : {}),
        progress: { volume: 7 },
        positiveReasons: ["strategy"],
        updatedAt: "2026-10-07T00:00:00Z",
      });
      testState.saveUserWork.mockImplementationOnce(async () => {
        testState.userWorks = [...testState.userWorks, previous];
        throw new Error("Concurrent record changed");
      });
      const { container } = render(<RecommendationsFlow />);
      await waitFor(() =>
        expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10),
      );
      const action = within(container.querySelector<HTMLElement>(featuredItemSelector)!).getByRole(
        "button",
        {
          name: nextState === "completed" ? "読んだ" : "興味なし",
        },
      );
      fireEvent.click(action);
      await screen.findByText(recommendationStrings.errors.feedback);
      const retryAction = await waitFor(() => {
        const currentCard = container.querySelector<HTMLElement>(
          `li[data-recommendation-work-id="${first.workId}"]:not([data-carousel-clone])`,
        );
        expect(currentCard).not.toBeNull();
        const button = within(currentCard!).getByRole("button", {
          name: nextState === "completed" ? "読んだ" : "興味なし",
        });
        expect(button.hasAttribute("disabled")).toBe(false);
        return button;
      });
      fireEvent.click(retryAction);
      if (reactionLabel === null) {
        // 「興味なし」 is complete in one click: no follow-up dialog, one undoable notice.
        await screen.findByRole("button", { name: recommendationStrings.announcements.undo });
        expect(screen.queryByRole("dialog")).toBeNull();
      }
      const base = parseUserWork(testState.saveUserWork.mock.calls[1]![0]);
      expect(base.progress).toEqual({ volume: 7 });
      expect(base.droppedReasons).toBeUndefined();
      expect(testState.saveUserWork.mock.calls[1]![1]).toBe(previous.updatedAt);
      if (reactionLabel !== null) {
        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByRole("radio", { name: reactionLabel }));
        fireEvent.click(within(dialog).getByRole("button", { name: "保存" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      }
      expect(testState.saveUserWork).toHaveBeenCalledTimes(reactionLabel === null ? 2 : 3);
      const saved = parseUserWork(testState.saveUserWork.mock.calls.at(-1)![0]);
      expect(saved.progress).toEqual({ volume: 7 });
      expect(saved.positiveReasons).toEqual(["strategy"]);
      expect(saved.droppedReasons).toBeUndefined();
      expect(saved.readingState).toBe(nextState);
      if (nextState === "completed") expect(saved.negativeReasons).toBeUndefined();
      else expect(saved.negativeReasons).toEqual(previous.negativeReasons);
    },
  );

  it("does not describe excluded preferences as a positive recommendation basis", async () => {
    const { rerender } = render(<RecommendationsFlow />);
    const criteria = await screen.findByRole("region", { name: "今回のおすすめ基準" });
    testState.adjustments = { axes: { darkness: "exclude", strategy: "less" }, themes: {} };
    rerender(<RecommendationsFlow />);
    expect(criteria.querySelector("p")?.textContent).not.toContain("ダークな世界観");
    expect(criteria.textContent).toContain("ダークな世界観：除外");
    expect(criteria.textContent).toContain("おすすめの調整");
    testState.adjustments = { axes: {}, themes: {} };
    rerender(<RecommendationsFlow />);
    expect(criteria.textContent).not.toContain("おすすめの調整");
  });

  it("fills a selected genre from the full candidate pool while preserving the all-genre Top 10", async () => {
    const plan = makePlan(150);
    const matches = (entry: RecommendationPlanEntry) =>
      catalog.works.find((work) => work.id === entry.workId)!.genres.includes("horror");
    const other = plan.filter((entry) => !matches(entry)).slice(0, 10);
    const candidate = plan.find(matches)!;
    expect(candidate).toBeDefined();
    testState.getRecommendationCache.mockResolvedValue(
      cacheRecord([...other, { ...candidate, isDiscovery: true }]),
    );
    const view = render(<RecommendationsFlow genre="horror" />);
    await waitFor(() =>
      expect(
        [...view.container.querySelectorAll(featuredItemSelector)].map((element) =>
          element.getAttribute("data-recommendation-work-id"),
        ),
      ).toEqual([candidate.workId]),
    );
    expect(screen.queryByText(recommendationStrings.filters.empty)).toBeNull();
    view.rerender(<RecommendationsFlow />);
    await waitFor(() =>
      expect(screen.queryByText(recommendationStrings.filters.featuredEmpty)).toBeNull(),
    );
  });

  it("announces auxiliary-only removal without claiming a Top 10 shortage", async () => {
    const plan = makePlan();
    const auxiliary = plan[10]!;
    render(<RecommendationsFlow previewWorkId={auxiliary.workId} />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "興味なし" }));
    const title = catalog.works.find((work) => work.id === auxiliary.workId)!.title;
    await screen.findByText(recommendationStrings.announcements.recorded.hidden(title));
    expect(
      screen.queryByText(recommendationStrings.announcements.hiddenWithoutBackfill(title)),
    ).toBeNull();
    expect(
      screen.queryByText(recommendationStrings.announcements.removedWithoutBackfill),
    ).toBeNull();
  });

  it("shows distinct supporting reasons without inventing a caution", async () => {
    const plan = makePlanWithExpandedEvidence(false);
    testState.getRecommendationCache.mockResolvedValue(cacheRecord(plan));

    const first = plan[0];
    if (first === undefined) throw new Error("Missing recommendation fixture");
    render(<RecommendationsFlow onPreviewClose={vi.fn()} previewWorkId={first.workId} />);

    const dialog = await screen.findByRole("dialog");
    const reasons = within(dialog).getByRole("heading", { name: "おすすめ理由" }).parentElement;
    if (reasons === null) throw new Error("Missing recommendation reasons");
    expect(within(reasons).getAllByRole("listitem")).toHaveLength(3);
    expect(within(dialog).queryByRole("heading", { name: "好みと異なる点" })).toBeNull();
  });

  it("opens the requested preview and closes it back to its trigger", async () => {
    const onPreviewClose = vi.fn();
    const onPreviewOpen = vi.fn();
    const view = render(
      <RecommendationsFlow onPreviewClose={onPreviewClose} onPreviewOpen={onPreviewOpen} />,
    );
    const { container } = view;
    const cards = await waitFor(() => {
      const elements = container.querySelectorAll<HTMLElement>(featuredItemSelector);
      expect(elements.length).toBeGreaterThan(1);
      return elements;
    });
    const secondCard = cards[1];
    const secondWorkId = secondCard?.dataset.recommendationWorkId;
    const secondTitle = secondCard?.querySelector("h3")?.textContent;
    if (secondCard === undefined || secondWorkId === undefined || secondTitle == null) {
      throw new Error("Missing recommendation preview control");
    }
    const secondPreview = within(secondCard).getByRole("button", {
      name: `「${secondTitle}」をクイック表示`,
    });

    secondPreview.focus();
    fireEvent.click(secondPreview);
    expect(onPreviewOpen).toHaveBeenCalledWith(secondWorkId);
    view.rerender(
      <RecommendationsFlow
        onPreviewClose={onPreviewClose}
        onPreviewOpen={onPreviewOpen}
        previewWorkId={secondWorkId}
      />,
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: secondTitle })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(onPreviewClose).toHaveBeenCalledOnce());
    view.rerender(
      <RecommendationsFlow onPreviewClose={onPreviewClose} onPreviewOpen={onPreviewOpen} />,
    );
    await waitFor(() => expect(document.activeElement).toBe(secondPreview));
  });

  it("uses the same animated removal path from quick preview", async () => {
    const first = makePlan()[0];
    if (first === undefined) throw new Error("Missing recommendation fixture");
    const onPreviewClose = vi.fn();
    const { container } = render(
      <RecommendationsFlow onPreviewClose={onPreviewClose} previewWorkId={first.workId} />,
    );
    const preview = await screen.findByRole("dialog");
    const completed = within(preview).getByRole("button", { name: "読んだ" });

    fireEvent.pointerDown(completed);
    fireEvent.click(completed);

    await waitFor(() => expect(testState.loadMotionList).toHaveBeenCalledOnce());
    await waitFor(() => {
      expect(
        container
          .querySelector("ul.recommendations-list")
          ?.getAttribute("data-recommendation-motion"),
      ).toBe("enabled");
    });
    expect(onPreviewClose).toHaveBeenCalled();
    expect(
      container.querySelector(
        `${featuredItemSelector}[data-recommendation-work-id='${first.workId}']`,
      ),
    ).toBeNull();

    fireEvent.click(
      await screen.findByRole("button", { name: recommendationStrings.feedbackDialog.skip }),
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(
        container.querySelector(
          `${featuredItemSelector}[data-recommendation-work-id='${makePlan()[1]!.workId}'] article`,
        ),
      );
    });
  });

  it("keeps genre filtering separate from canonical ranking and repeats shelf jumps", async () => {
    const onGenreChange = vi.fn();
    const onShelfChange = vi.fn();
    const { container, rerender } = render(
      <RecommendationsFlow onGenreChange={onGenreChange} onShelfChange={onShelfChange} />,
    );
    await waitFor(() => expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10));
    const rankingIds = () =>
      [...screen.getByRole("list", { name: "あなたの 11〜20位" }).querySelectorAll("a")].map(
        (link) => link.getAttribute("href"),
      );
    const originalIds = rankingIds();
    fireEvent.change(screen.getByRole("combobox", { name: "ジャンル" }), {
      target: { value: "action" },
    });
    expect(onGenreChange).toHaveBeenCalledWith("action");
    testState.searchStr = "?genre=action";
    rerender(
      <RecommendationsFlow
        genre="action"
        onGenreChange={onGenreChange}
        onShelfChange={onShelfChange}
      />,
    );
    expect(rankingIds()).toEqual(originalIds);
    expect(screen.getByText(recommendationStrings.filters.rankingScope)).toBeTruthy();
    expect(testState.buildPlan).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox", { name: "棚へ移動" })).toBeNull();

    const intro = container.querySelector<HTMLElement>("#recommendation-intro");
    const navigation = container.querySelector<HTMLElement>("#recommendation-navigation");
    if (intro === null || navigation?.parentElement === null || navigation === null) {
      throw new Error("Missing recommendation navigation");
    }
    expect(navigation.getAttribute("aria-hidden")).toBe("true");
    navigation.parentElement.style.top = "64px";
    vi.spyOn(intro, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -100, 800, 100));
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(4000);
    for (const [index, target] of [
      ...container.querySelectorAll<HTMLElement>('[id^="recommendation-shelf-"]'),
    ].entries()) {
      vi.spyOn(target, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, index * 400 - 100, 800, 0),
      );
    }
    fireEvent.scroll(window);
    await waitFor(() => expect(navigation.getAttribute("aria-hidden")).toBe("false"));

    const anchor = container.querySelector<HTMLElement>("#recommendation-shelf-ranking");
    if (anchor === null) throw new Error("Missing ranking shelf target");
    anchor.scrollIntoView = vi.fn();
    const jump = within(navigation).getByRole("link", { name: "あなたの 11〜20位" });
    expect(jump.getAttribute("href")).toBe("/recommendations?genre=action&shelf=ranking");
    for (let index = 0; index < 2; index += 1) {
      fireEvent.click(jump);
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "あなたの 11〜20位" }),
      );
    }
    expect(anchor.scrollIntoView).toHaveBeenCalledTimes(2);
    expect(onShelfChange).toHaveBeenNthCalledWith(2, "ranking");

    vi.mocked(anchor.getBoundingClientRect).mockReturnValue(new DOMRect(0, -10, 800, 0));
    fireEvent.scroll(window);
    await waitFor(() => expect(jump.getAttribute("aria-current")).toBe("location"));
    expect(onShelfChange).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "あなたの 11〜20位" }));
  });

  it("omits navigation for a single empty shelf and still restores its URL destination", async () => {
    testState.getRecommendationCache.mockResolvedValue(cacheRecord([]));
    const { container, rerender } = render(<RecommendationsFlow />);
    await waitFor(() =>
      expect(container.querySelector("main")?.getAttribute("data-recommendation-input-hash")).toBe(
        INPUT_HASH,
      ),
    );
    expect(screen.queryByRole("navigation", { name: "おすすめの棚" })).toBeNull();
    const featured = container.querySelector<HTMLElement>("#recommendation-shelf-featured");
    if (featured === null) throw new Error("Missing featured empty state");
    featured.scrollIntoView = vi.fn();
    rerender(<RecommendationsFlow shelf="featured" />);
    expect(featured.scrollIntoView).toHaveBeenCalledOnce();
  });

  it("unlocks cover resolution from the first recommendation visible after genre filtering", async () => {
    const plan = makePlan();
    const canonicalFirst = catalog.works.find((work) => work.id === plan[0]?.workId);
    if (canonicalFirst === undefined) throw new Error("Missing canonical first work");
    const filteredGenre = plan
      .slice(1)
      .flatMap((entry) => {
        const work = catalog.works.find((candidate) => candidate.id === entry.workId);
        return work?.genres.filter((genre) => !canonicalFirst.genres.includes(genre)) ?? [];
      })
      .at(0);
    if (filteredGenre === undefined) throw new Error("Missing a filtering genre fixture");
    const expectedVisible = plan.find((entry) => {
      const work = catalog.works.find((candidate) => candidate.id === entry.workId);
      return work?.genres.includes(filteredGenre) ?? false;
    });
    if (expectedVisible === undefined) throw new Error("Missing visible genre fixture");

    const { container } = render(<RecommendationsFlow genre={filteredGenre} />);

    const firstCard = await waitFor(() => {
      const element = container.querySelector<HTMLElement>(featuredItemSelector);
      expect(element?.dataset.recommendationWorkId).toBe(expectedVisible.workId);
      return element as HTMLElement;
    });
    await waitFor(() => {
      expect(
        firstCard
          .querySelector("[data-recommendation-select] [role='img']")
          ?.getAttribute("data-cover-url"),
      ).toBe(`https://thumbnail.image.rakuten.co.jp/${expectedVisible.workId}.jpg`);
    });
    const firstRanked = catalog.works.find((work) => work.id === plan[10]?.workId);
    if (firstRanked === undefined) throw new Error("Missing first ranked work");
    const ranking = screen.getByRole("list", { name: "あなたの 11〜20位" });
    await waitFor(() => {
      expect(
        within(ranking)
          .getByRole("img", { name: firstRanked.title })
          .getAttribute("data-cover-url"),
      ).toBe(`https://thumbnail.image.rakuten.co.jp/${firstRanked.id}.jpg`);
    });
    expect(container.querySelectorAll('[data-cover-priority="high"]')).toHaveLength(1);
  });

  it("resolves covers for every rendered auxiliary shelf card after the visible cover settles", async () => {
    const plan = makePlan(30);
    testState.getRecommendationCache.mockResolvedValue(cacheRecord(plan));

    const { container } = render(<RecommendationsFlow />);

    await waitFor(() => {
      expect(container.querySelectorAll("[data-recommendation-shelf-card]").length).toBeGreaterThan(
        8,
      );
    });
    await waitFor(() => {
      for (const card of container.querySelectorAll("[data-recommendation-shelf-card]")) {
        expect(card.querySelector('[role="img"]')?.getAttribute("data-cover-url")).toMatch(
          /^https:\/\/thumbnail\.image\.rakuten\.co\.jp\//u,
        );
      }
    });
  });

  it("narrows every shelf to the chosen mood and sets works aside only for that mood", async () => {
    const plan = makePlan(40);
    testState.getRecommendationCache.mockResolvedValue(cacheRecord(plan));
    const worksById = new Map(catalog.works.map((work) => [work.id, work] as const));
    const matching = new Set(
      plan
        .filter((entry) => {
          const work = worksById.get(entry.workId);
          return work !== undefined && workMatchesMood(work, "fastPaced");
        })
        .map((entry) => entry.workId),
    );
    expect(matching.size).toBeGreaterThan(1);
    const featuredIds = (root: ParentNode) =>
      [...root.querySelectorAll(featuredItemSelector)].map((item) =>
        item.getAttribute("data-recommendation-work-id"),
      );

    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(featuredIds(container).length).toBeGreaterThan(0);
    });
    const baseIds = featuredIds(container);

    fireEvent.click(screen.getByRole("radio", { name: "テンポが速い話" }));
    await waitFor(() => {
      const ids = featuredIds(container);
      expect(ids.length).toBeGreaterThan(0);
      expect(ids.every((id) => id !== null && matching.has(id))).toBe(true);
    });
    const shelfIds = [...container.querySelectorAll('[id^="recommendation-shelf-work-"]')].map(
      (element) => element.id.replace("recommendation-shelf-work-", ""),
    );
    expect(shelfIds.every((id) => matching.has(id))).toBe(true);
    expect(screen.getByText(/「テンポが速い話」に合う \d+作品から選んでいます。/u)).toBeTruthy();

    const first = container.querySelector<HTMLElement>(featuredItemSelector);
    if (first === null) throw new Error("Expected a featured mood card");
    const firstId = first.getAttribute("data-recommendation-work-id");
    fireEvent.click(within(first).getByRole("button", { name: /を今日の気分では見送る$/u }));
    await waitFor(() => {
      expect(featuredIds(container)).not.toContain(firstId);
    });
    expect(testState.saveUserWork).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("radio", { name: "指定なし" }));
    await waitFor(() => {
      expect(featuredIds(container)).toEqual(baseIds);
    });
  });

  it("keeps an honest candidate-shortage state instead of weakening list constraints", async () => {
    const shortPlan = makePlan().slice(0, 9);
    testState.getRecommendationCache.mockResolvedValue(cacheRecord(shortPlan));

    const { container } = render(<RecommendationsFlow />);

    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(9);
    });
    const shortageHeading = screen.getByRole("heading", {
      name: "おすすめ候補が少なくなっています",
    });
    expect(screen.queryByRole("list", { name: "あなたの 11〜20位" })).toBeNull();
    expect(shortageHeading.closest("li")).toBeNull();
    expect(
      container
        .querySelector('img[src="/media/recommendations-shortage-books.png"]')
        ?.getAttribute("aria-hidden"),
    ).toBe("true");
    expect(screen.getByRole("link", { name: "好きな作品を追加" }).getAttribute("href")).toBe(
      "/onboarding",
    );
    expect(
      within(screen.getByRole("region", { name: "おすすめ候補が少なくなっています" }))
        .getByRole("link", { name: "好みを見直す" })
        .getAttribute("href"),
    ).toBe("/taste");
  });

  it("hides the shortage banner when a later calculation error keeps the previous short plan", async () => {
    const shortPlan = makePlan().slice(0, 9);
    vi.mocked(globalThis.crypto.subtle.digest)
      .mockReset()
      .mockResolvedValueOnce(new Uint8Array(32).buffer)
      .mockResolvedValue(new Uint8Array(32).fill(1).buffer);
    testState.getRecommendationCache.mockImplementation((inputHash: string) =>
      inputHash === INPUT_HASH ? Promise.resolve(cacheRecord(shortPlan)) : Promise.resolve(null),
    );
    testState.buildPlan.mockImplementation(() => {
      throw new Error("calculation failed");
    });

    const { container, rerender } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(9);
    });
    expect(screen.getByRole("heading", { name: "おすすめ候補が少なくなっています" })).toBeTruthy();

    testState.userWorks = testState.userWorks.map((record, index) =>
      index === 0 ? { ...record, reaction: "favorite" } : record,
    );
    rerender(<RecommendationsFlow />);
    const update = await screen.findByRole<HTMLButtonElement>("button", { name: "更新" });
    await waitFor(() => expect(update.disabled).toBe(false));
    fireEvent.click(update);

    await waitFor(() => {
      expect(screen.getByText("おすすめを計算できませんでした。")).toBeTruthy();
    });
    expect(screen.queryByRole("heading", { name: "おすすめ候補が少なくなっています" })).toBeNull();
  });

  it("treats a referentially invalid cache plan as a miss and replaces it", async () => {
    const validPlan = makePlan();
    testState.getRecommendationCache.mockResolvedValue(
      cacheRecord([{ ...validPlan[0]!, workId: "missing-current-work" }]),
    );
    testState.buildPlan.mockReturnValue(validPlan);

    const { container } = render(<RecommendationsFlow />);

    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    expect(screen.queryByRole("heading", { name: "おすすめ候補が少なくなっています" })).toBeNull();
    expect(testState.buildPlan).toHaveBeenCalledTimes(1);
    expect(testState.saveRecommendationCache).toHaveBeenCalledWith(
      expect.objectContaining({ inputHash: INPUT_HASH, plan: validPlan }),
    );
    expect(
      container.querySelector("[data-recommendation-work-id='missing-current-work']"),
    ).toBeNull();
  });

  it("summarizes excluded records with library links and a taste link without decoration", async () => {
    const { container } = render(<RecommendationsFlow />);

    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const heading = screen.getByRole("heading", {
      name: recommendationStrings.feedbackSummary.heading,
    });
    const summary = heading.closest("section");
    if (summary === null) throw new Error("Missing feedback summary");
    expect(summary.querySelector("img")).toBeNull();
    const completedLabel = recommendationStrings.feedbackSummary.completed(5);
    expect(
      within(summary)
        .getByRole("link", {
          name: recommendationStrings.feedbackSummary.openLibrary(completedLabel),
        })
        .getAttribute("href"),
    ).toBe("/library?state=completed");
    expect(within(summary).queryByRole("link", { name: /興味なし/u })).toBeNull();
    expect(summary.textContent).toContain(recommendationStrings.feedbackSummary.excluded);
    expect(
      within(summary)
        .getByRole("link", { name: recommendationStrings.tasteSummary.link })
        .getAttribute("href"),
    ).toBe("/taste");
  });

  it("hides the feedback summary when completed and hidden counts are both zero", async () => {
    testState.userWorks = testState.userWorks.map((record) => ({
      ...record,
      readingState: "planned",
    }));
    const { container } = render(<RecommendationsFlow />);

    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    expect(
      screen.queryByRole("heading", { name: recommendationStrings.feedbackSummary.heading }),
    ).toBeNull();
  });

  it("waits 200ms before showing calculation skeletons", async () => {
    vi.useFakeTimers();
    const pendingCache = deferred<ReturnType<typeof cacheRecord>>();
    testState.getRecommendationCache.mockReturnValue(pendingCache.promise);
    render(<RecommendationsFlow />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByText("おすすめを計算しています…")).toBeNull();
    act(() => vi.advanceTimersByTime(201));
    expect(screen.getByText("おすすめを計算しています…").getAttribute("role")).toBe("status");
    // The silhouettes follow the real layout: stage card frames, then shelf cover slots.
    expect(document.querySelectorAll("[data-recommendation-skeleton-frame]")).toHaveLength(4);
    expect(document.querySelectorAll("[data-recommendation-skeleton-cover]")).toHaveLength(8);
    expect(
      document.querySelector(".recommendations-skeleton [aria-hidden='true']")?.textContent,
    ).toBe("");

    await act(async () => {
      pendingCache.resolve(cacheRecord(makePlan()));
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(document.querySelectorAll(featuredItemSelector)).toHaveLength(10);
  });

  it("keeps a card until the completed base record is saved, then backfills and restores focus", async () => {
    const baseWrite = deferred<UserWorkRecord>();
    const motionLoad = deferred<typeof TestMotionList>();
    testState.saveUserWork.mockReturnValueOnce(baseWrite.promise);
    testState.loadMotionList.mockReturnValueOnce(motionLoad.promise);
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const firstCard = container.querySelector(featuredItemSelector);
    const firstWorkId = firstCard?.getAttribute("data-recommendation-work-id");
    if (firstWorkId === null || firstWorkId === undefined) throw new Error("Missing first card");

    const completedButton = within(firstCard as HTMLElement).getByRole("button", {
      name: "読んだ",
    });
    act(() => {
      fireEvent.pointerDown(completedButton);
      fireEvent.keyDown(completedButton, { key: "Enter" });
    });
    fireEvent.click(completedButton);
    fireEvent.click(completedButton);
    expect(testState.loadMotionList).toHaveBeenCalledTimes(1);
    expect(testState.saveUserWork).toHaveBeenCalledTimes(1);
    expect(container.querySelector(`[data-recommendation-work-id='${firstWorkId}']`)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(testState.saveUserWork).toHaveBeenCalledWith(
      {
        workId: firstWorkId,
        readingState: "completed",
        updatedAt: expect.any(String),
      },
      null,
    );

    await act(async () => {
      baseWrite.resolve(testState.saveUserWork.mock.calls[0]![0] as UserWorkRecord);
      await baseWrite.promise;
    });
    expect(container.querySelector(`[data-recommendation-work-id='${firstWorkId}']`)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      container
        .querySelector("ul.recommendations-list")
        ?.getAttribute("data-recommendation-motion"),
    ).toBe("static");

    await act(async () => {
      motionLoad.resolve(TestMotionList);
      await motionLoad.promise;
    });
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(
      container
        .querySelector("ul.recommendations-list")
        ?.getAttribute("data-recommendation-motion"),
    ).toBe("enabled");
    expect(testState.motionListRenders[0]).toContain(firstWorkId);
    expect(testState.motionListRenders.at(-1)).not.toContain(firstWorkId);
    expect(container.querySelector(`[data-recommendation-work-id='${firstWorkId}']`)).toBeNull();
    expect(
      container.querySelector(
        `ul.recommendations-list ${featuredItemSelector}[data-recommendation-work-id='${makePlan()[10]!.workId}']`,
      ),
    ).toBeTruthy();
    expect(screen.getByText("1件を除外し、新しい候補を追加しました")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "最高" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(testState.saveUserWork).toHaveBeenLastCalledWith(
      {
        workId: firstWorkId,
        readingState: "completed",
        reaction: "favorite",
        updatedAt: expect.any(String),
      },
      (testState.saveUserWork.mock.calls[0]![0] as UserWorkRecord).updatedAt,
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(
        container.querySelector(
          `${featuredItemSelector}[data-recommendation-work-id='${makePlan()[1]!.workId}'] article`,
        ),
      );
    });
  });

  it("keeps removal, backfill, dialog, and focus static when the motion import fails", async () => {
    testState.loadMotionList.mockRejectedValueOnce(new Error("motion chunk failed"));
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const removedWorkId = firstCard.dataset.recommendationWorkId;
    const focusWorkId = makePlan()[1]!.workId;

    fireEvent.pointerDown(within(firstCard).getByRole("button", { name: "読んだ" }));
    fireEvent.click(within(firstCard).getByRole("button", { name: "読んだ" }));

    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(testState.loadMotionList).toHaveBeenCalledTimes(1);
    expect(testState.saveUserWork).toHaveBeenCalledTimes(1);
    expect(
      container
        .querySelector("ul.recommendations-list")
        ?.getAttribute("data-recommendation-motion"),
    ).toBe("static");
    expect(container.querySelector(`[data-recommendation-work-id='${removedWorkId}']`)).toBeNull();
    expect(
      container.querySelector(
        `ul.recommendations-list ${featuredItemSelector}[data-recommendation-work-id='${makePlan()[10]!.workId}']`,
      ),
    ).toBeTruthy();
    expect(screen.getByText("1件を除外し、新しい候補を追加しました")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: recommendationStrings.feedbackDialog.skip }),
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(
        container.querySelector(
          `${featuredItemSelector}[data-recommendation-work-id='${focusWorkId}'] article`,
        ),
      );
    });
  });

  it("undoes a 読んだ removal from the snackbar and restores the previous list", async () => {
    testState.loadMotionList.mockRejectedValueOnce(new Error("motion chunk failed"));
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const removedWorkId = firstCard.dataset.recommendationWorkId!;
    const backfillWorkId = makePlan()[10]!.workId;
    const removedTitle = catalog.works.find((work) => work.id === removedWorkId)!.title;

    fireEvent.click(within(firstCard).getByRole("button", { name: "読んだ" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "元に戻す" })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: recommendationStrings.feedbackDialog.skip }),
    );

    expect(
      await screen.findByText(recommendationStrings.announcements.recorded.completed(removedTitle)),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));

    await waitFor(() => {
      expect(
        container.querySelector(`[data-recommendation-work-id='${removedWorkId}']`),
      ).toBeTruthy();
    });
    expect(testState.removeUserWorkIfUnchanged).toHaveBeenCalledWith(
      removedWorkId,
      (testState.saveUserWork.mock.calls[0]![0] as UserWorkRecord).updatedAt,
    );
    // The work had no record before the action, so nothing is re-added.
    expect(testState.addUserWorkIfAbsent).not.toHaveBeenCalled();
    expect(container.querySelector(`[data-recommendation-work-id='${backfillWorkId}']`)).toBeNull();
    expect(screen.getByText(recommendationStrings.announcements.undone(removedTitle))).toBeTruthy();
  });

  it("keeps a newer record and the removal when undo finds a conflicting write", async () => {
    testState.loadMotionList.mockRejectedValueOnce(new Error("motion chunk failed"));
    testState.removeUserWorkIfUnchanged.mockResolvedValue("preserved-conflict");
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const removedWorkId = firstCard.dataset.recommendationWorkId!;

    fireEvent.click(within(firstCard).getByRole("button", { name: "興味なし" }));
    const undo = await screen.findByRole("button", { name: "元に戻す" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(undo);

    expect(await screen.findByText(recommendationStrings.announcements.undoConflict)).toBeTruthy();
    expect(testState.addUserWorkIfAbsent).not.toHaveBeenCalled();
    expect(container.querySelector(`[data-recommendation-work-id='${removedWorkId}']`)).toBeNull();
  });

  it.each(["reduced", "missing"] as const)(
    "uses the static mutation path when matchMedia is %s",
    async (motionEnvironment) => {
      if (motionEnvironment === "missing") {
        vi.stubGlobal("matchMedia", undefined);
      } else {
        vi.stubGlobal("matchMedia", () => ({
          matches: true,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }));
      }
      const { container } = render(<RecommendationsFlow />);
      await waitFor(() => {
        expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
      });
      const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;

      fireEvent.pointerDown(within(firstCard).getByRole("button", { name: "興味なし" }));
      fireEvent.click(within(firstCard).getByRole("button", { name: "興味なし" }));

      expect(await screen.findByRole("button", { name: "元に戻す" })).toBeTruthy();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(testState.loadMotionList).not.toHaveBeenCalled();
      expect(testState.saveUserWork).toHaveBeenCalledTimes(1);
      expect(
        container
          .querySelector("ul.recommendations-list")
          ?.getAttribute("data-recommendation-motion"),
      ).toBe("static");
    },
  );

  it("restores the focused action when an active motion island becomes reduced", async () => {
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const completed = within(firstCard).getByRole("button", { name: "読んだ" });
    await act(async () => {
      fireEvent.pointerDown(completed);
      await Promise.resolve();
    });
    fireEvent.click(completed);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(
      container
        .querySelector("ul.recommendations-list")
        ?.getAttribute("data-recommendation-motion"),
    ).toBe("enabled");
    fireEvent.click(
      screen.getByRole("button", { name: recommendationStrings.feedbackDialog.skip }),
    );
    const survivorWorkId = makePlan()[1]!.workId;
    const survivor = container.querySelector(
      `${featuredItemSelector}[data-recommendation-work-id='${survivorWorkId}']`,
    ) as HTMLElement;
    const hidden = within(survivor).getByRole("button", { name: "興味なし" });
    hidden.focus();
    expect(document.activeElement).toBe(hidden);
    const listener = motionPreferenceListener;
    if (listener === null) throw new Error("Expected a reduced-motion listener");

    act(() => listener({ matches: true }));

    await waitFor(() => {
      expect(
        container
          .querySelector("ul.recommendations-list")
          ?.getAttribute("data-recommendation-motion"),
      ).toBe("static");
      expect(document.activeElement).toBe(
        within(
          container.querySelector(
            `${featuredItemSelector}[data-recommendation-work-id='${survivorWorkId}']`,
          ) as HTMLElement,
        ).getByRole("button", { name: "興味なし" }),
      );
    });
  });

  it("finishes a cold pending removal statically when reduced motion is requested", async () => {
    const motionLoad = deferred<typeof TestMotionList>();
    testState.loadMotionList.mockReturnValueOnce(motionLoad.promise);
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const removedWorkId = firstCard.dataset.recommendationWorkId;
    const completed = within(firstCard).getByRole("button", { name: "読んだ" });

    fireEvent.pointerDown(completed);
    fireEvent.click(completed);
    await waitFor(() => expect(testState.saveUserWork).toHaveBeenCalledTimes(1));
    expect(
      container.querySelector(`[data-recommendation-work-id='${removedWorkId}']`),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();

    const listener = motionPreferenceListener;
    if (listener === null) throw new Error("Expected a reduced-motion listener");
    act(() => listener({ matches: true }));
    await act(async () => {
      motionLoad.resolve(TestMotionList);
      await motionLoad.promise;
    });

    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(
      container
        .querySelector("ul.recommendations-list")
        ?.getAttribute("data-recommendation-motion"),
    ).toBe("static");
    expect(container.querySelector(`[data-recommendation-work-id='${removedWorkId}']`)).toBeNull();
    expect(
      container.querySelector(
        `ul.recommendations-list ${featuredItemSelector}[data-recommendation-work-id='${makePlan()[10]!.workId}']`,
      ),
    ).toBeTruthy();
    expect(testState.loadMotionList).toHaveBeenCalledTimes(1);
    expect(testState.motionListRenders).toEqual([]);

    fireEvent.click(
      screen.getByRole("button", { name: recommendationStrings.feedbackDialog.skip }),
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(
        container.querySelector(
          `${featuredItemSelector}[data-recommendation-work-id='${makePlan()[1]!.workId}'] article`,
        ),
      );
    });
  });

  it("drops the motion island before a policy recompute without requesting it again", async () => {
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const completed = within(firstCard).getByRole("button", { name: "読んだ" });
    await act(async () => {
      fireEvent.pointerDown(completed);
      await Promise.resolve();
    });
    fireEvent.click(completed);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(
      container
        .querySelector("ul.recommendations-list")
        ?.getAttribute("data-recommendation-motion"),
    ).toBe("enabled");
    fireEvent.click(
      screen.getByRole("button", { name: recommendationStrings.feedbackDialog.skip }),
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "完結作を優先" }));

    await waitFor(() => {
      expect(testState.savePolicies).toHaveBeenCalledTimes(1);
      expect(
        container
          .querySelector("ul.recommendations-list")
          ?.getAttribute("data-recommendation-motion"),
      ).toBe("static");
    });
    expect(testState.loadMotionList).toHaveBeenCalledTimes(1);
  });

  it("keeps failed feedback cards and hides without inventing a disliked reaction", async () => {
    testState.saveUserWork.mockRejectedValueOnce(new Error("write failed"));
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    let firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const failedWorkId = firstCard.dataset.recommendationWorkId;
    fireEvent.click(within(firstCard).getByRole("button", { name: "興味なし" }));
    expect((await screen.findByRole("alert")).textContent).toContain("カードは変更していません");
    expect(container.querySelector(`[data-recommendation-work-id='${failedWorkId}']`)).toBeTruthy();
    expect(testState.loadMotionList).toHaveBeenCalledTimes(1);
    expect(
      container
        .querySelector("ul.recommendations-list")
        ?.getAttribute("data-recommendation-motion"),
    ).toBe("static");

    firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const selectedReasonWorkId = firstCard.dataset.recommendationWorkId;
    fireEvent.click(within(firstCard).getByRole("button", { name: "興味なし" }));
    await screen.findByRole("button", { name: "元に戻す" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(testState.saveUserWork).toHaveBeenLastCalledWith(
      {
        workId: selectedReasonWorkId,
        readingState: "hidden",
        updatedAt: expect.any(String),
      },
      null,
    );

    const nextCard = [...container.querySelectorAll<HTMLElement>(featuredItemSelector)].find(
      (card) =>
        card.dataset.recommendationWorkId !== selectedReasonWorkId &&
        !within(card).getByRole<HTMLButtonElement>("button", { name: "興味なし" }).disabled,
    );
    if (nextCard === undefined) throw new Error("Expected a surviving recommendation card");
    fireEvent.click(within(nextCard).getByRole("button", { name: "興味なし" }));
    await waitFor(() =>
      expect(testState.saveUserWork).toHaveBeenLastCalledWith(
        {
          workId: nextCard.dataset.recommendationWorkId,
          readingState: "hidden",
          updatedAt: expect.any(String),
        },
        null,
      ),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("applies 興味なし in one click with one undoable notice and focus on the next card", async () => {
    testState.loadMotionList.mockRejectedValueOnce(new Error("motion chunk failed"));
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const removedWorkId = firstCard.dataset.recommendationWorkId!;
    const removedTitle = catalog.works.find((work) => work.id === removedWorkId)!.title;
    const hidden = within(firstCard).getByRole("button", { name: "興味なし" });
    hidden.focus();
    fireEvent.click(hidden);

    const undo = await screen.findByRole("button", { name: "元に戻す" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(testState.saveUserWork).toHaveBeenCalledTimes(1);
    expect(testState.saveUserWork).toHaveBeenLastCalledWith(
      { workId: removedWorkId, readingState: "hidden", updatedAt: expect.any(String) },
      null,
    );
    // The undoable notice also reports the backfill; the separate live line stays empty, so
    // exactly one notice is on screen.
    const stack = container.querySelector("[data-recommendation-notifications]")!;
    const notices = [...stack.children].filter((notice) => notice.textContent !== "");
    expect(notices).toHaveLength(1);
    expect(notices[0]!.getAttribute("role")).toBe("status");
    expect(notices[0]!.contains(undo)).toBe(true);
    expect(notices[0]!.textContent).toContain(
      recommendationStrings.announcements.hiddenAndBackfilled(removedTitle),
    );
    expect(screen.queryByText(recommendationStrings.announcements.removedAndBackfilled)).toBeNull();
    expect(container.querySelector(`[data-recommendation-work-id='${removedWorkId}']`)).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(
        container.querySelector(
          `${featuredItemSelector}[data-recommendation-work-id='${makePlan()[1]!.workId}'] article`,
        ),
      );
    });
  });

  // 「読んだ」 opens its follow-up sheet first; skipping it shows the same undoable notice.
  async function removeWithUndo(card: HTMLElement, label: "興味なし" | "読んだ") {
    fireEvent.click(within(card).getByRole("button", { name: label }));
    if (label === "読んだ") {
      await screen.findByRole("dialog");
      fireEvent.click(
        screen.getByRole("button", { name: recommendationStrings.feedbackDialog.skip }),
      );
    }
    return screen.findByRole("button", { name: "元に戻す" });
  }

  it.each(["興味なし", "読んだ"] as const)(
    "holds the stale-input notice behind the %s undo notice until that notice expires",
    async (label) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      testState.loadMotionList.mockRejectedValueOnce(new Error("motion chunk failed"));
      const digest = vi.mocked(globalThis.crypto.subtle.digest);
      const { container, rerender } = render(<RecommendationsFlow />);
      await waitFor(() =>
        expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10),
      );
      const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
      fireEvent.click(within(firstCard).getByRole("button", { name: label }));
      await waitFor(() => expect(testState.saveUserWork).toHaveBeenCalledTimes(1));

      // The saved record reaches the live records and changes the input hash.
      const hashCalls = digest.mock.calls.length;
      digest.mockResolvedValue(new Uint8Array(32).fill(1).buffer);
      testState.userWorks = [
        ...testState.userWorks,
        testState.saveUserWork.mock.calls[0]![0] as UserWorkRecord,
      ];
      rerender(<RecommendationsFlow />);
      await waitFor(() => expect(digest.mock.calls.length).toBeGreaterThan(hashCalls));
      await act(async () => {
        await Promise.resolve();
      });
      if (label === "読んだ") {
        // Still held while the follow-up sheet is open.
        await screen.findByRole("dialog");
        expect(screen.queryByRole("button", { name: recommendationStrings.update })).toBeNull();
        fireEvent.click(
          screen.getByRole("button", { name: recommendationStrings.feedbackDialog.skip }),
        );
      }
      const undo = await screen.findByRole("button", { name: "元に戻す" });
      expect(screen.queryByRole("button", { name: recommendationStrings.update })).toBeNull();
      const stack = container.querySelector("[data-recommendation-notifications]")!;
      expect(stack.className).toContain("flex-col");
      expect(stack.className).toContain("fixed");
      const notices = [...stack.children].filter((notice) => notice.textContent !== "");
      expect(notices).toHaveLength(1);
      expect(notices[0]!.contains(undo)).toBe(true);

      // Once the undoable notice times out, the list is still stale, so 「更新」 takes the corner.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(8_000);
      });
      expect(screen.queryByRole("button", { name: "元に戻す" })).toBeNull();
      const update = screen.getByRole("button", { name: recommendationStrings.update });
      expect(stack.contains(update)).toBe(true);
      expect(screen.getByText(recommendationStrings.pendingChanges)).toBeTruthy();
      for (const notice of stack.children) {
        expect(notice.classList.contains("static")).toBe(true);
        expect(notice.classList.contains("fixed")).toBe(false);
      }
    },
  );

  it.each(["興味なし", "読んだ"] as const)(
    "never shows the stale-input notice when 元に戻す undoes %s and the list is current again",
    async (label) => {
      testState.loadMotionList.mockRejectedValueOnce(new Error("motion chunk failed"));
      const digest = vi.mocked(globalThis.crypto.subtle.digest);
      const originalRecords = testState.userWorks;
      const { container, rerender } = render(<RecommendationsFlow />);
      await waitFor(() =>
        expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10),
      );
      const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
      const removedWorkId = firstCard.dataset.recommendationWorkId!;
      const removedTitle = catalog.works.find((work) => work.id === removedWorkId)!.title;
      const updateButtons: number[] = [];
      const observer = new MutationObserver(() => {
        updateButtons.push(
          screen.queryAllByRole("button", { name: recommendationStrings.update }).length,
        );
      });
      observer.observe(container, { childList: true, subtree: true });
      const undo = await removeWithUndo(firstCard, label);

      let hashCalls = digest.mock.calls.length;
      digest.mockResolvedValue(new Uint8Array(32).fill(1).buffer);
      testState.userWorks = [
        ...originalRecords,
        testState.saveUserWork.mock.calls[0]![0] as UserWorkRecord,
      ];
      rerender(<RecommendationsFlow />);
      await waitFor(() => expect(digest.mock.calls.length).toBeGreaterThan(hashCalls));

      // The undo resolves before the live records drop the removal; the notice still waits.
      fireEvent.click(undo);
      expect(
        await screen.findByText(recommendationStrings.announcements.undone(removedTitle)),
      ).toBeTruthy();
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.queryByRole("button", { name: recommendationStrings.update })).toBeNull();

      hashCalls = digest.mock.calls.length;
      digest.mockResolvedValue(new Uint8Array(32).buffer);
      testState.userWorks = originalRecords;
      rerender(<RecommendationsFlow />);
      await waitFor(() => expect(digest.mock.calls.length).toBeGreaterThan(hashCalls));
      await act(async () => {
        await Promise.resolve();
      });
      expect(
        container.querySelector(`[data-recommendation-work-id='${removedWorkId}']`),
      ).toBeTruthy();
      observer.disconnect();
      expect(updateButtons.every((count) => count === 0)).toBe(true);
      expect(screen.queryByText(recommendationStrings.pendingChanges)).toBeNull();
    },
  );

  it("keeps planned cards and preserves the hidden fourth policy when a visible policy changes", async () => {
    testState.policies = { ...testState.policies, excludeIncomplete: true };
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const workId = firstCard.dataset.recommendationWorkId;
    const plannedButton = within(firstCard).getByRole("button", { name: "読みたい" });
    fireEvent.click(plannedButton);
    await waitFor(() => expect(plannedButton.getAttribute("aria-pressed")).toBe("true"));
    expect(container.querySelector(`[data-recommendation-work-id='${workId}']`)).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: "完結作を優先" }));
    await waitFor(() => {
      expect(testState.savePolicies).toHaveBeenCalledWith({
        preferCompleted: true,
        preferHidden: false,
        preferVerified: false,
        excludeIncomplete: true,
      });
    });
    expect(testState.loadMotionList).not.toHaveBeenCalled();
  });

  it("keeps the criteria concise without exposing a fourth policy control", async () => {
    testState.policies = { ...testState.policies, excludeIncomplete: true };
    render(<RecommendationsFlow />);

    const criteria = await screen.findByRole("region", { name: "今回のおすすめ基準" });
    // The basis is one sentence with the Manga DNA link inline; the ledger starts folded behind a
    // trigger at the end of the same line and opens directly below it.
    expect(criteria.querySelector("p")?.textContent).toMatch(
      /^好きな 5作品の分析(?:（.+）)?から選んでいます。 Manga DNA$/u,
    );
    const details = within(criteria).getByRole("button", {
      name: recommendationStrings.criteria.details,
    });
    expect(details.getAttribute("aria-expanded")).toBe("false");
    expect(details.parentElement).toBe(criteria.querySelector("p")?.parentElement);
    const ledger = document.getElementById(details.getAttribute("aria-controls") ?? "");
    expect(ledger?.hidden).toBe(true);
    expect(ledger?.textContent).toMatch(/^全記録 /u);
    fireEvent.click(details);
    expect(details.getAttribute("aria-expanded")).toBe("true");
    expect(ledger?.hidden).toBe(false);
    fireEvent.click(details);
    expect(ledger?.hidden).toBe(true);
    expect(within(criteria).getByRole("link", { name: "Manga DNA" }).getAttribute("href")).toBe(
      "/taste",
    );
    expect(criteria.textContent).not.toMatch(/あなた|反映|方針|自動/u);
    expect(screen.getAllByRole("checkbox", { name: /優先|重視/u })).toHaveLength(3);
    expect(screen.queryByRole("checkbox", { name: "刊行情報が不明な作品を除外" })).toBeNull();
  });

  it("serializes policy writes so rapid chip input cannot lose an earlier choice", async () => {
    const policyWrite = deferred<void>();
    testState.savePolicies.mockReturnValueOnce(policyWrite.promise);
    render(<RecommendationsFlow />);
    const completedChip = await screen.findByRole("checkbox", { name: "完結作を優先" });
    // Chips are disabled while the first plan loads; the rapid input starts once they are usable.
    await waitFor(() => {
      expect(completedChip.getAttribute("aria-disabled")).not.toBe("true");
    });

    fireEvent.click(screen.getByRole("checkbox", { name: "完結作を優先" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "隠れた作品を優先" }));
    expect(testState.savePolicies).toHaveBeenCalledTimes(1);
    expect(testState.savePolicies).toHaveBeenCalledWith({
      preferCompleted: true,
      preferHidden: false,
      preferVerified: false,
      excludeIncomplete: false,
    });

    await act(async () => {
      policyWrite.resolve();
      await policyWrite.promise;
    });
    await waitFor(() => {
      expect(
        screen.getByRole("checkbox", { name: "完結作を優先" }).getAttribute("aria-checked"),
      ).toBe("true");
      expect(
        screen.getByRole("checkbox", { name: "隠れた作品を優先" }).getAttribute("aria-checked"),
      ).toBe("false");
    });
  });

  it("keeps policy progress in place and the displayed plan unchanged until recomputation succeeds", async () => {
    const policyWrite = deferred<void>();
    const policyCalculation = deferred<ReturnType<typeof cacheRecord>>();
    testState.policies = { ...testState.policies, preferVerified: true };
    vi.mocked(globalThis.crypto.subtle.digest)
      .mockReset()
      .mockResolvedValueOnce(new Uint8Array(32).buffer)
      .mockResolvedValue(new Uint8Array(32).fill(1).buffer);
    testState.getRecommendationCache
      .mockResolvedValueOnce(cacheRecord(makePlan()))
      .mockReturnValueOnce(policyCalculation.promise);
    testState.savePolicies.mockReturnValueOnce(policyWrite.promise);
    const { container } = render(<RecommendationsFlow />);
    await waitFor(() => {
      expect(container.querySelectorAll(featuredItemSelector)).toHaveLength(10);
    });
    const policySection = screen.getByRole("region", { name: "おすすめの方針" });
    const policyHint = within(policySection).getByRole("status");
    expect(policyHint.textContent).toBe("");

    fireEvent.click(screen.getByRole("checkbox", { name: "完結作を優先" }));
    const firstCard = container.querySelector(featuredItemSelector) as HTMLElement;
    const completedButton = within(firstCard).getByRole<HTMLButtonElement>("button", {
      name: "読んだ",
    });
    await waitFor(() => expect(completedButton.disabled).toBe(true));
    expect(policyHint.textContent).toBe("並べ直しています…");
    expect(screen.queryByRole("button", { name: /更新/u })).toBeNull();
    expect(container.querySelector("main")?.getAttribute("data-recommendation-input-hash")).toBe(
      INPUT_HASH,
    );
    for (const chip of within(policySection).getAllByRole("checkbox")) {
      expect(chip.getAttribute("aria-disabled")).toBe("true");
    }
    fireEvent.pointerDown(completedButton);
    fireEvent.click(completedButton);
    expect(testState.saveUserWork).not.toHaveBeenCalled();
    expect(testState.loadMotionList).not.toHaveBeenCalled();

    await act(async () => {
      policyWrite.resolve();
      await policyWrite.promise;
    });
    await waitFor(() => expect(testState.getRecommendationCache).toHaveBeenCalledTimes(2));
    expect(within(policySection).getByRole("status")).toBe(policyHint);
    expect(policyHint.textContent).toBe("並べ直しています…");
    expect(screen.queryByRole("button", { name: /更新/u })).toBeNull();
    expect(container.querySelector("main")?.getAttribute("data-recommendation-input-hash")).toBe(
      INPUT_HASH,
    );
    expect(completedButton.disabled).toBe(true);

    await act(async () => {
      policyCalculation.resolve(cacheRecord(makePlan(), "01".repeat(32)));
      await policyCalculation.promise;
    });
    await waitFor(() => expect(completedButton.disabled).toBe(false));
    expect(container.querySelector("main")?.getAttribute("data-recommendation-input-hash")).toBe(
      "01".repeat(32),
    );
    expect(policyHint.textContent).toBe("");
    expect(screen.queryByRole("button", { name: /更新/u })).toBeNull();
    for (const chip of within(policySection).getAllByRole("checkbox")) {
      expect(chip.getAttribute("aria-disabled")).not.toBe("true");
    }
  });
});
