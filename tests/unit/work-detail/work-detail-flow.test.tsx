// @vitest-environment jsdom

import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import catalogJson from "@/data/generated/catalog-v1.json";
import recommendationContextJson from "@/data/generated/recommendation-context-v1.json";
import { catalogV1Schema } from "@/domain/catalog/schema";
import { explanationClusterFor, generateTasteExplanation } from "@/domain/explanation";
import type { UserWorkRecord } from "@/domain/profile/types";
import type * as PersistenceModule from "@/infrastructure/db";
import { recommendationContextSchema } from "@/domain/recommendation/context-schema";
import { scoreWorkCompatibility } from "@/domain/recommendation/rank";
import { selectRelatedWorks } from "@/domain/recommendation/related";
import { createWorkDetailBuilder } from "../../../scripts/catalog/work-detail-assets";
import { combineCatalogLeaves } from "@/features/catalog/catalog-assets";
import { runtimeManifest } from "@/features/catalog/runtime-manifest";
import type { CatalogV1 } from "@/domain/catalog/types";
import { WorkDetailFlow } from "@/features/work-detail/work-detail-flow";
import type { ProviderCacheRecord } from "@/infrastructure/db";
import type * as RakutenExports from "@/infrastructure/rakuten";
import { buildRakutenBooksSearchUrl } from "@/infrastructure/rakuten";
import {
  coverStrings,
  explanationLexicon,
  libraryStrings,
  mediaStrings,
  workDetailStrings,
} from "@/lib/strings";

vi.mock("@tanstack/react-router", () => ({
  useCanGoBack: () => false,
  useRouter: () => ({ history: { back: vi.fn() } }),
  Link: ({
    to,
    params,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    to: string;
    params?: { workId: string };
    preload?: boolean;
  }) => {
    delete props.preload;
    return <a {...props} href={to.replace("$workId", params?.workId ?? "")} />;
  },
}));

type TestStatus =
  | { state: "initializing"; mode: null; warning: null }
  | { state: "ready"; mode: "indexeddb"; warning: null };

const testState = vi.hoisted(() => ({
  status: { state: "initializing", mode: null, warning: null } as TestStatus,
  userWorks: undefined as UserWorkRecord[] | undefined,
  adjustments: { axes: {}, themes: {} },
  policies: {
    preferCompleted: false,
    preferHidden: false,
    preferVerified: false,
    excludeIncomplete: false,
  },
  saveUserWork:
    vi.fn<(record: UserWorkRecord, expectedUpdatedAt?: string | null) => Promise<UserWorkRecord>>(),
  removeMinimalPlannedUserWork:
    vi.fn<(workId: string) => Promise<"removed" | "already-absent" | "preserved-conflict">>(),
  removeUserWorkIfUnchanged:
    vi.fn<
      (
        workId: string,
        expectedUpdatedAt: string,
      ) => Promise<"removed" | "already-absent" | "preserved-conflict">
    >(),
  addUserWorkIfAbsent:
    vi.fn<(record: UserWorkRecord) => Promise<{ kind: "added" | "already-exists" }>>(),
  getProviderCache: vi.fn<(isbn: string) => Promise<ProviderCacheRecord | null>>(),
  saveProviderCache: vi.fn(),
  requestRakutenBook: vi.fn(),
}));

vi.mock("@/infrastructure/db", async (importOriginal) => ({
  ...(await importOriginal<typeof PersistenceModule>()),
  usePersistence: () => ({
    status: testState.status,
    userWorks: testState.userWorks,
    adjustments: testState.adjustments,
    policies: testState.policies,
    saveUserWork: testState.saveUserWork,
    removeMinimalPlannedUserWork: testState.removeMinimalPlannedUserWork,
    removeUserWorkIfUnchanged: testState.removeUserWorkIfUnchanged,
    addUserWorkIfAbsent: testState.addUserWorkIfAbsent,
    getProviderCache: testState.getProviderCache,
    saveProviderCache: testState.saveProviderCache,
  }),
}));

vi.mock("@/infrastructure/rakuten", async (importOriginal) => {
  const actual = await importOriginal<typeof RakutenExports>();
  return { ...actual, requestRakutenBook: testState.requestRakutenBook };
});

const catalog = catalogV1Schema.parse(catalogJson);
const recommendationContext = recommendationContextSchema.parse(recommendationContextJson);
const target = catalog.works[10]!;
const targetIsbn = catalog.volumes.find(
  (volume) => volume.id === catalog.representativeVolumeByWorkId[target.id],
)!.isbn;

function providerCacheRecord(options: {
  commercialFresh: boolean;
  metadataFresh: boolean;
  commercialExpiresInMs?: number;
  metadataExpiresInMs?: number;
}): ProviderCacheRecord {
  const now = Date.now();
  return {
    workId: target.id,
    provider: "rakuten",
    isbn: targetIsbn,
    imageUrl: "https://thumbnail.image.rakuten.co.jp/book.jpg?_ex=600x600",
    itemUrl: "https://books.rakuten.co.jp/rb/123/",
    affiliateUrl: "https://hb.afl.rakuten.co.jp/example",
    itemCaption: "期限境界を確認するための作品紹介です。",
    publisherName: "講談社",
    itemPrice: 770,
    availability: 1,
    reviewAverage: 4.8,
    reviewCount: 24,
    fetchedAt: new Date(now - 48 * 60 * 60 * 1_000).toISOString(),
    commercialExpiresAt: new Date(
      now +
        (options.commercialExpiresInMs ??
          (options.commercialFresh ? 60 * 60 * 1_000 : -60 * 60 * 1_000)),
    ).toISOString(),
    metadataExpiresAt: new Date(
      now +
        (options.metadataExpiresInMs ??
          (options.metadataFresh ? 60 * 60 * 1_000 : -60 * 60 * 1_000)),
    ).toISOString(),
  };
}

const buildDetail = createWorkDetailBuilder(catalog, recommendationContext);
function detailElement(workId: string, fixture: CatalogV1 = catalog) {
  const built = (
    fixture === catalog ? buildDetail : createWorkDetailBuilder(fixture, recommendationContext)
  )(workId);
  if (!built) throw new Error("Missing test work");
  const personal =
    testState.userWorks === undefined
      ? null
      : combineCatalogLeaves(
          runtimeManifest,
          [{ kind: "leaf", catalog: fixture, context: recommendationContext }],
          new Set(testState.userWorks.map((r) => r.workId)),
        );
  return <WorkDetailFlow detail={built.detail} personal={personal} personalError={false} />;
}
function renderDetail(workId = target.id) {
  return render(detailElement(workId));
}

function finishPageEntry(element: Element) {
  const standardEvent = createEvent.animationEnd(element);
  Object.defineProperty(standardEvent, "animationName", { value: "page-entry-b-enter" });
  fireEvent(element, standardEvent);
  const prefixedEvent = new window.Event("webkitAnimationEnd", { bubbles: true });
  Object.defineProperty(prefixedEvent, "animationName", { value: "page-entry-b-enter" });
  fireEvent(element, prefixedEvent);
}

beforeEach(() => {
  testState.status = { state: "initializing", mode: null, warning: null };
  testState.userWorks = [];
  testState.adjustments = { axes: {}, themes: {} };
  testState.policies = {
    preferCompleted: false,
    preferHidden: false,
    preferVerified: false,
    excludeIncomplete: false,
  };
  testState.saveUserWork.mockReset();
  testState.saveUserWork.mockImplementation(async (record) => record);
  testState.removeMinimalPlannedUserWork.mockReset();
  testState.removeMinimalPlannedUserWork.mockResolvedValue("removed");
  testState.removeUserWorkIfUnchanged.mockReset();
  testState.removeUserWorkIfUnchanged.mockResolvedValue("removed");
  testState.addUserWorkIfAbsent.mockReset();
  testState.addUserWorkIfAbsent.mockResolvedValue({ kind: "added" });
  testState.getProviderCache.mockReset();
  testState.getProviderCache.mockResolvedValue(null);
  testState.saveProviderCache.mockReset();
  testState.requestRakutenBook.mockReset();
  testState.requestRakutenBook.mockRejectedValue(new Error("provider unavailable"));
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("WorkDetailFlow", () => {
  it("groups the author's other works under one section with a featured book and a shelf", async () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    renderDetail("monster");

    const heading = await screen.findByRole("heading", {
      level: 2,
      name: workDetailStrings.sameAuthor.heading("浦沢直樹"),
    });
    const section = heading.closest("section");
    if (section === null) throw new Error("Missing same-author section");
    expect(
      within(section).queryByRole("heading", {
        level: 3,
        name: workDetailStrings.sameAuthor.othersHeading,
      }),
    ).toBeNull();
    expect(
      within(section).getByRole("list", { name: workDetailStrings.sameAuthor.othersHeading }),
    ).toBeTruthy();
    const links = within(section)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(links).not.toContain("/works/monster");
    expect(new Set(links).size).toBe(links.length);
  });

  it("names each shared creator under a neutral heading for coauthored works", async () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    const view = renderDetail("dr-stone");

    const heading = await screen.findByRole("heading", {
      level: 2,
      name: workDetailStrings.sameAuthor.multipleHeading,
    });
    const section = heading.closest("section");
    if (section === null) throw new Error("Missing same-author section");
    const eyeshield = within(section).getByRole("link", { name: /アイシールド21.*稲垣理一郎/ });
    expect(eyeshield.getAttribute("href")).toBe("/works/work-f4ae52fca1e80f395a62");
    expect(within(eyeshield).getByText("稲垣理一郎")).toBeTruthy();
    expect(within(eyeshield).queryByText("Boichi")).toBeNull();
    const trillion = within(section).getByRole("link", { name: /トリリオンゲーム.*稲垣理一郎/ });
    expect(trillion.getAttribute("href")).toBe("/works/work-e906b3eaa9ef9eafe23c");
    expect(within(section).getByRole("link", { name: /サンケンロック.*Boichi/ })).toBeTruthy();

    const authorLinks = new Set(
      within(section)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    );
    await waitFor(() =>
      expect(
        view.container.querySelectorAll('[data-recommendation-shelf-card="contrast"]').length,
      ).toBeGreaterThan(0),
    );
    for (const link of view.container.querySelectorAll(
      '[data-recommendation-shelf-card="contrast"] a',
    )) {
      expect(authorLinks.has(link.getAttribute("href"))).toBe(false);
    }
  });

  it("keeps source-based related works and their reasons unchanged by personal records and policies", async () => {
    const source = catalog.works.find((work) => work.id === "dr-stone")!;
    testState.userWorks = undefined;
    const view = renderDetail(source.id);
    const relatedSection = () => {
      const section = screen
        .getByRole("heading", { name: workDetailStrings.related.heading(source.title) })
        .closest("section");
      if (section === null) throw new Error("Missing source-based related section");
      return section;
    };
    const relatedCards = () =>
      within(relatedSection())
        .getAllByRole("link")
        .map((link) => ({
          href: link.getAttribute("href"),
          label: link.getAttribute("aria-label"),
          text: link.textContent,
        }));
    const before = relatedCards();
    expect(before).toHaveLength(16);
    expect(before.some(({ href }) => href === `/works/${source.id}`)).toBe(false);
    expect(new Set(before.map(({ href }) => href)).size).toBe(before.length);
    expect(within(relatedSection()).getByText(workDetailStrings.related.description)).toBeTruthy();
    for (const { work, contributions } of selectRelatedWorks({
      source,
      candidates: catalog.works,
    })) {
      const lead = contributions[0]!;
      const label = explanationLexicon.factorLabels[lead.factorId];
      const reason =
        lead.group === "genre"
          ? workDetailStrings.related.genreReason(label)
          : lead.group === "theme"
            ? workDetailStrings.related.themeReason(label)
            : workDetailStrings.related.axisReason(label);
      const link = within(relatedSection()).getByRole("link", {
        name: (name) => name.includes(work.title) && name.includes(reason),
      });
      expect(within(link).getByText(reason)).toBeTruthy();
    }

    const rerender = () => view.rerender(detailElement(source.id));
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    testState.userWorks = [];
    rerender();
    expect(relatedCards()).toEqual(before);

    testState.userWorks = ["monster", "one-piece", "naruto", "frieren", "yotsuba-to"].map(
      (workId): UserWorkRecord => ({
        workId,
        readingState: "completed",
        reaction: "favorite",
        updatedAt: "2026-10-15T00:00:00.000Z",
      }),
    );
    testState.adjustments = { axes: { darkness: "exclude" }, themes: { combat: "exclude" } };
    testState.policies = {
      preferCompleted: true,
      preferHidden: true,
      preferVerified: true,
      excludeIncomplete: true,
    };
    rerender();
    expect(relatedCards()).toEqual(before);

    testState.userWorks = before.map(({ href }, index): UserWorkRecord => {
      if (href === null) throw new Error("Missing related work link");
      return {
        workId: href.replace("/works/", ""),
        readingState: index % 2 === 0 ? "completed" : "hidden",
        reaction: "disliked",
        negativeReasons: ["tooDark"],
        updatedAt: "2026-10-15T00:00:00.000Z",
      };
    });
    rerender();
    expect(relatedCards()).toEqual(before);
    expect(
      screen.getByRole("heading", { name: workDetailStrings.sameAuthor.multipleHeading }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        view.container.querySelectorAll('[data-recommendation-shelf-card="contrast"]').length,
      ).toBeGreaterThan(0),
    );
    const relatedLinks = new Set(before.map(({ href }) => href));
    for (const link of view.container.querySelectorAll(
      '[data-recommendation-shelf-card="contrast"] a',
    )) {
      expect(relatedLinks.has(link.getAttribute("href"))).toBe(false);
    }
  });

  it("offers five reading states and explains 「読んだ」 only for continuing series", async () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    const view = renderDetail("monster");

    const controls = await screen.findByRole("group", { name: workDetailStrings.state.heading });
    expect(within(controls).getAllByRole("button")).toHaveLength(5);
    for (const name of Object.values(workDetailStrings.state.options)) {
      expect(within(controls).getByRole("button", { name }).getAttribute("aria-pressed")).toBe(
        "false",
      );
    }
    expect(screen.queryByRole("group", { name: workDetailStrings.state.reactionGroup })).toBeNull();
    expect(screen.queryByText(workDetailStrings.state.ongoingHint)).toBeNull();

    view.unmount();
    renderDetail("a-brides-story");
    expect(await screen.findByText(workDetailStrings.state.ongoingHint)).toBeTruthy();
  });

  it("requires 「読んだ」 before editing a reaction and clears only the reaction on a second tap", async () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    testState.userWorks = [
      {
        workId: "monster",
        readingState: "hidden",
        reaction: "disliked",
        negativeReasons: ["tooDark"],
        updatedAt: "2026-08-14T00:00:00.000Z",
      },
    ];
    const view = renderDetail("monster");

    expect(screen.queryByRole("group", { name: workDetailStrings.state.reactionGroup })).toBeNull();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: workDetailStrings.state.options.completed }),
      );
    });
    const completed = testState.saveUserWork.mock.calls.at(-1)?.[0];
    if (completed === undefined) throw new Error("Expected the reading state to be saved");
    expect(completed).toMatchObject({ readingState: "completed", reaction: "disliked" });
    testState.userWorks = [completed];
    view.rerender(detailElement("monster"));
    const reactions = await screen.findByRole("group", {
      name: workDetailStrings.state.reactionGroup,
    });
    await act(async () => {
      fireEvent.click(within(reactions).getByRole("button", { name: "良かった" }));
    });
    const saved = testState.saveUserWork.mock.calls.at(-1)?.[0] as UserWorkRecord;
    expect(saved).toMatchObject({
      workId: "monster",
      readingState: "completed",
      reaction: "liked",
    });
    // Dislike reasons do not survive a reaction that is no longer 「いまいち」.
    expect(saved.negativeReasons).toBeUndefined();
    expect(
      await screen.findByText(
        workDetailStrings.state.reactionSaved(
          workDetailStrings.state.options.completed,
          "良かった",
        ),
      ),
    ).toBeTruthy();

    view.unmount();
    testState.userWorks = [{ ...saved, updatedAt: "2026-08-15T00:00:00.000Z" }];
    renderDetail("monster");
    const pressed = within(
      await screen.findByRole("group", { name: workDetailStrings.state.reactionGroup }),
    ).getByRole("button", { name: "良かった" });
    expect(pressed.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen
        .getByRole("button", { name: workDetailStrings.state.options.completed })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await act(async () => {
      fireEvent.click(pressed);
    });
    const cleared = testState.saveUserWork.mock.calls.at(-1)?.[0] as UserWorkRecord;
    expect(cleared.readingState).toBe("completed");
    expect(cleared.reaction).toBeUndefined();
    expect(await screen.findByText(workDetailStrings.state.reactionCleared)).toBeTruthy();
  });

  it("keeps the bookmark in place after rating and keeps a read state with its progress", async () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    testState.userWorks = [
      {
        workId: "monster",
        readingState: "completed",
        progress: { volume: 4 },
        updatedAt: "2026-08-14T00:00:00.000Z",
      },
    ];
    renderDetail("monster");
    const bookmark = await screen.findByRole("button", {
      name: workDetailStrings.state.options.planned,
    });

    expect(
      await screen.findByText(
        workDetailStrings.state.progressNote(libraryStrings.progress(4, undefined)),
      ),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: workDetailStrings.state.options.planned })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    await act(async () => {
      fireEvent.click(
        within(
          screen.getByRole("group", { name: workDetailStrings.state.reactionGroup }),
        ).getByRole("button", { name: "最高" }),
      );
    });
    expect(testState.saveUserWork.mock.calls.at(-1)?.[0]).toMatchObject({
      readingState: "completed",
      reaction: "favorite",
      progress: { volume: 4 },
    });
    expect(bookmark.isConnected).toBe(true);
    expect(bookmark.getAttribute("aria-pressed")).toBe("false");
  });

  it.each(["planned", "dropped", "hidden"] as const)(
    "hides reactions in %s while preserving the saved reaction for a return to 「読んだ」",
    async (readingState) => {
      const record: UserWorkRecord = {
        workId: target.id,
        readingState: "completed",
        reaction: "liked",
        progress: { volume: 3 },
        updatedAt: "2026-08-14T00:00:00.000Z",
      };
      testState.userWorks = [record];
      const view = renderDetail();

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: workDetailStrings.state.options[readingState] }),
        );
      });
      const saved = testState.saveUserWork.mock.calls.at(-1)?.[0];
      if (saved === undefined) throw new Error("Expected the changed reading state");
      expect(saved).toMatchObject({ readingState, reaction: "liked", progress: record.progress });
      testState.userWorks = [saved];
      view.rerender(detailElement(target.id));
      expect(
        screen.queryByRole("group", { name: workDetailStrings.state.reactionGroup }),
      ).toBeNull();
      expect(screen.queryByRole("button", { name: libraryStrings.reactions.liked })).toBeNull();

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: workDetailStrings.state.options.completed }),
        );
      });
      const returned = testState.saveUserWork.mock.calls.at(-1)?.[0];
      if (returned === undefined) throw new Error("Expected the restored completed state");
      testState.userWorks = [returned];
      view.rerender(detailElement(target.id));
      const reactions = screen.getByRole("group", { name: workDetailStrings.state.reactionGroup });
      expect(
        within(reactions)
          .getByRole("button", { name: libraryStrings.reactions.liked })
          .getAttribute("aria-pressed"),
      ).toBe("true");
      expect(returned).toMatchObject({
        readingState: "completed",
        reaction: "liked",
        progress: record.progress,
      });
    },
  );

  it("keeps the saved state and reaction available when a state change fails", async () => {
    testState.userWorks = [
      {
        workId: target.id,
        readingState: "completed",
        reaction: "liked",
        updatedAt: "2026-08-14T00:00:00.000Z",
      },
    ];
    testState.saveUserWork.mockRejectedValue(new Error("write failed"));
    renderDetail();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: workDetailStrings.state.options.planned }),
      );
    });
    expect(screen.getByText(workDetailStrings.state.error)).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: workDetailStrings.state.options.completed })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen
        .getByRole("button", { name: libraryStrings.reactions.liked })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("expands and closes a long synopsis without changing its source text or link", async () => {
    const readStyle = window.getComputedStyle;
    const styleSpy = vi.spyOn(window, "getComputedStyle").mockImplementation((...args) => {
      const style = readStyle(...args);
      style.lineHeight = "24px";
      return style;
    });
    const heightSpy = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(300);
    const cached = {
      ...providerCacheRecord({ commercialFresh: true, metadataFresh: true }),
      itemCaption:
        "旅のはじまり。\n仲間との出会い。\n最初の冒険。\n思いがけない再会。\n次の目的地へ。\n物語は続く。",
    };
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    testState.getProviderCache.mockResolvedValue(cached);

    try {
      renderDetail();
      await waitFor(() => {
        expect(document.getElementById("work-synopsis-content")?.textContent).toBe(
          cached.itemCaption,
        );
      });
      // Caption rendering precedes the effect that measures overflow and reveals the control.
      const button = await screen.findByRole("button", {
        name: workDetailStrings.synopsis.readMore,
      });
      const paragraph = document.getElementById(button.getAttribute("aria-controls")!);
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(paragraph?.textContent).toBe(cached.itemCaption);
      fireEvent.click(button);
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(button.textContent).toBe(workDetailStrings.synopsis.readLess);
      fireEvent.click(button);
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(paragraph?.textContent).toBe(cached.itemCaption);
      expect(
        screen
          .getByRole("link", {
            name: (name) => name.startsWith(workDetailStrings.synopsis.source.rakuten),
          })
          .getAttribute("href"),
      ).toBe(cached.itemUrl);
    } finally {
      styleSpy.mockRestore();
      heightSpy.mockRestore();
    }
  });

  it("keeps the stored publisher synopsis ahead of Rakuten text and links the same author work", async () => {
    const workId = "work-9b42e9cda7743bba0f9b";
    const volume = catalog.volumes.find(
      (volume) => volume.id === catalog.representativeVolumeByWorkId[workId],
    )!;
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    testState.saveProviderCache.mockImplementation(async (record: ProviderCacheRecord) => record);
    testState.requestRakutenBook.mockResolvedValue({
      title: "回転銀河（1）",
      author: "海野つなみ",
      publisherName: "講談社",
      isbn: volume.isbn,
      salesDate: "2003年08月08日頃",
      itemPrice: 440,
      reviewAverage: 0,
      reviewCount: 0,
      availability: 1,
      itemUrl: "https://books.rakuten.co.jp/rb/1585697/",
      itemCaption: "楽天から届いた別の紹介です。",
    });
    renderDetail(workId);

    expect(await screen.findByText("2003年08月08日頃")).toBeTruthy();
    expect(screen.getByText(volume.metadata!.itemCaption!)).toBeTruthy();
    expect(screen.queryByText("楽天から届いた別の紹介です。")).toBeNull();
    expect(screen.getByText("208ページ")).toBeTruthy();
    expect(
      screen
        .getByRole("link", {
          name: (name) => name.startsWith(workDetailStrings.synopsis.source.publisher),
        })
        .getAttribute("href"),
    ).toBe(volume.metadata!.sourceUrl);
    expect(
      screen
        .getByRole("link", { name: workDetailStrings.sameAuthor.open("逃げるは恥だが役に立つ") })
        .getAttribute("href"),
    ).toBe("/works/the-full-time-wife-escapist");
    expect(testState.saveProviderCache).toHaveBeenCalledWith(
      expect.objectContaining({
        isbn: volume.isbn,
        publisherName: "講談社",
        itemCaption: "楽天から届いた別の紹介です。",
      }),
    );
  });

  it("applies B entry only to a resolved valid catalog detail", () => {
    const resolved = renderDetail();

    expect(
      resolved.container
        .querySelector("main[data-work-detail-id]")
        ?.classList.contains("page-entry-b"),
    ).toBe(true);

    resolved.unmount();
    expect(buildDetail("missing-work")).toBeNull();
  });

  it("grants a fresh B owner when the resolved catalog work identity changes", () => {
    const nextWork = catalog.works.find((work) => work.id !== target.id)!;
    const view = renderDetail();
    const firstMain = view.container.querySelector("main[data-work-detail-id]")!;
    finishPageEntry(firstMain);
    expect(firstMain.classList.contains("page-entry-b")).toBe(false);

    view.rerender(detailElement(nextWork.id));

    const nextMain = view.container.querySelector("main[data-work-detail-id]")!;
    expect(nextMain).not.toBe(firstMain);
    expect(nextMain.getAttribute("data-work-detail-id")).toBe(nextWork.id);
    expect(nextMain.classList.contains("page-entry-b")).toBe(true);
  });

  it("preserves Higurashi feedback and progress when hiding, and restores its original state atomically", async () => {
    const higurashi = catalog.works.find((work) => work.title.includes("ひぐらし"));
    if (higurashi === undefined) throw new Error("Expected the reported catalog work");
    const original: UserWorkRecord = {
      workId: higurashi.id,
      readingState: "planned",
      reaction: "liked",
      progress: { volume: 2 },
      updatedAt: "2026-08-14T00:00:00.000Z",
    };
    testState.userWorks = [original];
    renderDetail(higurashi.id);
    fireEvent.click(screen.getByRole("button", { name: workDetailStrings.state.options.hidden }));
    await waitFor(() =>
      expect(testState.saveUserWork).toHaveBeenCalledWith(
        expect.objectContaining({
          readingState: "hidden",
          reaction: "liked",
          progress: { volume: 2 },
        }),
        original.updatedAt,
      ),
    );
    const hidden = testState.saveUserWork.mock.calls[0]![0];
    fireEvent.click(await screen.findByRole("button", { name: workDetailStrings.state.undo }));
    await waitFor(() =>
      expect(testState.saveUserWork).toHaveBeenLastCalledWith(
        expect.objectContaining({
          readingState: "planned",
          reaction: "liked",
          progress: { volume: 2 },
        }),
        hidden.updatedAt,
      ),
    );
    expect(testState.removeUserWorkIfUnchanged).not.toHaveBeenCalled();
  });

  it("gates all record mutations until authoritative userWorks are ready", () => {
    testState.userWorks = undefined;
    renderDetail();

    expect(screen.queryByRole("group", { name: workDetailStrings.state.heading })).toBeNull();
    expect(screen.getByText(workDetailStrings.state.loading)).toBeTruthy();
    expect(testState.saveUserWork).not.toHaveBeenCalled();
    expect(testState.removeMinimalPlannedUserWork).not.toHaveBeenCalled();
    expect(testState.removeUserWorkIfUnchanged).not.toHaveBeenCalled();
  });

  it("clears the record with an explicit removal action and restores it once", async () => {
    const record: UserWorkRecord = {
      workId: target.id,
      readingState: "completed",
      reaction: "liked",
      progress: { volume: 3 },
      updatedAt: "2026-08-14T00:00:00.000Z",
    };
    testState.userWorks = [record];
    renderDetail();
    const completed = screen.getByRole("button", {
      name: workDetailStrings.state.options.completed,
    });
    expect(completed.getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: workDetailStrings.state.removeRecord }));
    });
    expect(testState.removeUserWorkIfUnchanged).toHaveBeenCalledWith(target.id, record.updatedAt);
    expect(testState.saveUserWork).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        workDetailStrings.state.recordCleared(workDetailStrings.state.options.completed),
      ),
    ).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: workDetailStrings.state.undo }));
    });
    const restored = testState.addUserWorkIfAbsent.mock.calls[0]![0];
    expect(restored).toMatchObject({
      workId: target.id,
      readingState: "completed",
      reaction: "liked",
      progress: { volume: 3 },
    });
    expect(restored.updatedAt).not.toBe(record.updatedAt);
    expect(screen.getByText(workDetailStrings.state.recordRestored)).toBeTruthy();
    expect(screen.queryByRole("button", { name: workDetailStrings.state.undo })).toBeNull();
  });

  it("keeps a record changed elsewhere instead of clearing it, and offers no undo", async () => {
    testState.userWorks = [
      { workId: target.id, readingState: "hidden", updatedAt: "2026-08-14T00:00:00.000Z" },
    ];
    testState.removeUserWorkIfUnchanged.mockResolvedValue("preserved-conflict");
    renderDetail();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: workDetailStrings.state.options.hidden }));
    });

    expect(screen.getByText(workDetailStrings.state.plannedPreservedConflict)).toBeTruthy();
    expect(screen.queryByRole("button", { name: workDetailStrings.state.undo })).toBeNull();
  });

  it("clears a planned record with progress through the conditional removal", async () => {
    testState.userWorks = [
      {
        workId: target.id,
        readingState: "planned",
        progress: { volume: 2 },
        updatedAt: "2026-08-14T00:00:00.000Z",
      },
    ];
    renderDetail();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: workDetailStrings.state.options.planned }),
      );
    });

    expect(testState.removeMinimalPlannedUserWork).not.toHaveBeenCalled();
    expect(testState.removeUserWorkIfUnchanged).toHaveBeenCalledWith(
      target.id,
      "2026-08-14T00:00:00.000Z",
    );
    expect(screen.getByRole("button", { name: workDetailStrings.state.undo })).toBeTruthy();
  });

  it("removes dropped-only reasons when changing away from dropped", async () => {
    testState.userWorks = [
      {
        workId: target.id,
        readingState: "dropped",
        droppedReasons: ["tooSlow"],
        updatedAt: "2026-08-14T00:00:00.000Z",
      },
    ];
    renderDetail();

    fireEvent.click(
      screen.getByRole("button", { name: workDetailStrings.state.options.completed }),
    );

    await waitFor(() => expect(testState.saveUserWork).toHaveBeenCalledTimes(1));
    const saved = testState.saveUserWork.mock.calls[0]![0];
    expect(saved.readingState).toBe("completed");
    expect(saved).not.toHaveProperty("droppedReasons");
  });

  it("uses a synchronous mutation fence for repeated planned actions", async () => {
    let resolveSave: ((record: UserWorkRecord) => void) | undefined;
    testState.saveUserWork.mockImplementation(
      (record) =>
        new Promise((resolve) => {
          resolveSave = () => resolve(record);
        }),
    );
    renderDetail();
    const planned = screen.getByRole("button", {
      name: workDetailStrings.state.options.planned,
    });

    fireEvent.click(planned);
    fireEvent.click(planned);
    expect(testState.saveUserWork).toHaveBeenCalledTimes(1);
    resolveSave?.(testState.saveUserWork.mock.calls[0]![0]);
    expect(await screen.findByText(workDetailStrings.state.plannedSaved)).toBeTruthy();
  });

  it("persists and authoritatively removes a minimal planned record", async () => {
    const view = renderDetail();
    fireEvent.click(screen.getByRole("button", { name: workDetailStrings.state.options.planned }));
    await waitFor(() => expect(testState.saveUserWork).toHaveBeenCalledTimes(1));
    const plannedRecord = testState.saveUserWork.mock.calls[0]![0];
    expect(plannedRecord).toMatchObject({ workId: target.id, readingState: "planned" });

    testState.userWorks = [plannedRecord];
    view.rerender(detailElement(target.id));
    fireEvent.click(screen.getByRole("button", { name: workDetailStrings.state.options.planned }));
    await waitFor(() =>
      expect(testState.removeMinimalPlannedUserWork).toHaveBeenCalledWith(target.id),
    );
    expect(screen.getByText(workDetailStrings.state.plannedRemoved)).toBeTruthy();
  });

  it("preserves a newer meaningful record instead of claiming a stale planned removal", async () => {
    testState.userWorks = [
      {
        workId: target.id,
        readingState: "planned",
        updatedAt: "2026-08-14T00:00:00.000Z",
      },
    ];
    testState.removeMinimalPlannedUserWork.mockResolvedValue("preserved-conflict");
    renderDetail();

    fireEvent.click(screen.getByRole("button", { name: workDetailStrings.state.options.planned }));

    expect(await screen.findByText(workDetailStrings.state.plannedPreservedConflict)).toBeTruthy();
    expect(screen.queryByText(workDetailStrings.state.plannedRemoved)).toBeNull();
    expect(testState.removeMinimalPlannedUserWork).toHaveBeenCalledWith(target.id);
  });

  it("reports an already-absent stale planned record without claiming this action removed it", async () => {
    testState.userWorks = [
      {
        workId: target.id,
        readingState: "planned",
        updatedAt: "2026-08-14T00:00:00.000Z",
      },
    ];
    testState.removeMinimalPlannedUserWork.mockResolvedValue("already-absent");
    renderDetail();

    fireEvent.click(screen.getByRole("button", { name: workDetailStrings.state.options.planned }));

    expect(await screen.findByText(workDetailStrings.state.plannedAlreadyAbsent)).toBeTruthy();
    expect(screen.queryByText(workDetailStrings.state.plannedRemoved)).toBeNull();
  });

  it("draws nothing in the compatibility slot while records load", () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    testState.userWorks = undefined;
    const view = renderDetail();

    expect(
      screen.queryByRole("heading", { name: workDetailStrings.compatibility.heading }),
    ).toBeNull();
    expect(view.container.querySelector("[data-slot='work-compatibility']")).toBeNull();
  });

  it("invites onboarding without a profile, invents no reason, and keeps the provider fallback", async () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    renderDetail();

    const heading = screen.getByRole("heading", { name: workDetailStrings.compatibility.heading });
    const slot = heading.closest("section")!;
    expect(slot.textContent).toContain(workDetailStrings.compatibility.noProfile);
    expect(
      within(slot)
        .getByRole("link", { name: workDetailStrings.compatibility.noProfileAction })
        .getAttribute("href"),
    ).toBe("/onboarding");
    // No engine output without a profile: no bubble, no evidence covers, no reason lines.
    expect(slot.querySelector("[data-reason-bubble]")).toBeNull();
    expect(
      within(slot).queryByRole("list", { name: workDetailStrings.compatibility.anchors }),
    ).toBeNull();
    expect(within(slot).queryByText(workDetailStrings.compatibility.anchorFactors)).toBeNull();
    const fallback = await screen.findByRole<HTMLAnchorElement>("link", {
      name: workDetailStrings.provider.searchNewTab,
    });
    expect(fallback.getAttribute("href")).toBe(buildRakutenBooksSearchUrl(target.title));
    expect(
      heading.compareDocumentPosition(fallback) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: workDetailStrings.provider.retry }),
    ).toBeTruthy();
    // The failed lookup says why price and stock are missing (2026-12-10 audit [19]).
    expect(screen.getByText(workDetailStrings.provider.unavailable).getAttribute("role")).toBe(
      "status",
    );
    expect(screen.getByRole("heading", { name: workDetailStrings.synopsis.heading })).toBeTruthy();
    expect(screen.getByText(workDetailStrings.synopsis.unavailable)).toBeTruthy();
  });

  it("keeps library-only records and metadata without using retained factors for detail recommendations", async () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    const source = catalog.works.find((work) => work.id === "monster")!;
    const record: UserWorkRecord = {
      workId: source.id,
      readingState: "completed",
      reaction: "favorite",
      updatedAt: "2026-08-14T00:00:00.000Z",
    };
    testState.userWorks = [
      record,
      ...["one-piece", "naruto", "frieren", "hunter-x-hunter", "chainsaw-man"].map(
        (workId): UserWorkRecord => ({ ...record, workId }),
      ),
    ];
    const originalRecords = structuredClone(testState.userWorks);
    const view = renderDetail(source.id);
    await screen.findByRole("button", { name: workDetailStrings.provider.retry });
    expect(
      screen.getByRole("heading", { name: workDetailStrings.compatibility.heading }),
    ).toBeTruthy();
    expect(view.container.querySelectorAll('a[href^="/works/"]').length).toBeGreaterThan(0);
    expect(
      within(screen.getByRole("list", { name: workDetailStrings.factors.heading })).getAllByRole(
        "listitem",
      ).length,
    ).toBeGreaterThan(0);

    const libraryCatalog = {
      ...catalog,
      works: catalog.works.map((work) =>
        work.id === source.id
          ? {
              ...work,
              eligibility: {
                onboardingEligible: false,
                recommendationEligible: false,
                libraryOnly: true,
              },
            }
          : work,
      ),
    };
    view.rerender(detailElement(source.id, libraryCatalog));

    expect(screen.getByRole("heading", { name: source.title })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: workDetailStrings.state.options.completed })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.queryByRole("list", { name: workDetailStrings.factors.heading })).toBeNull();
    expect(screen.queryByText(workDetailStrings.factors.empty)).toBeNull();
    expect(
      screen.queryByRole("heading", { name: workDetailStrings.compatibility.heading }),
    ).toBeNull();
    expect(
      screen.queryByRole("heading", { name: workDetailStrings.related.heading(source.title) }),
    ).toBeNull();
    expect(screen.queryByRole("heading", { name: workDetailStrings.contrast.heading })).toBeNull();
    const authorSection = screen
      .getByRole("heading", { name: workDetailStrings.sameAuthor.heading("浦沢直樹") })
      .closest("section");
    if (authorSection === null) throw new Error("Missing bibliographic same-author section");
    const authorLinks = within(authorSection).getAllByRole("link");
    expect(authorLinks.length).toBeGreaterThan(0);
    expect(view.container.querySelectorAll('a[href^="/works/"]').length).toBe(authorLinks.length);
    expect(testState.userWorks).toEqual(originalRecords);
    expect(testState.saveUserWork).not.toHaveBeenCalled();
    expect(libraryCatalog.works.find((work) => work.id === source.id)?.axes).toEqual(source.axes);
    expect(libraryCatalog.works.find((work) => work.id === source.id)?.themes).toEqual(
      source.themes,
    );
  });

  it("keeps fresh metadata but hides expired commercial data after refresh failure", async () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    const cached = providerCacheRecord({ commercialFresh: false, metadataFresh: true });
    testState.getProviderCache.mockResolvedValue(cached);

    renderDetail();

    expect(await screen.findByText(cached.itemCaption!)).toBeTruthy();
    const cover = screen.getByRole<HTMLImageElement>("img", {
      name: coverStrings.alt(target.title),
    });
    expect(cover.getAttribute("src")).toContain("thumbnail.image.rakuten.co.jp/book.jpg");
    const directLink = screen.getByRole<HTMLAnchorElement>("link", {
      name: workDetailStrings.provider.openNewTab,
    });
    expect(directLink.getAttribute("href")).toBe(cached.affiliateUrl);
    await screen.findByRole("button", { name: workDetailStrings.provider.retry });
    expect(screen.queryByText(workDetailStrings.provider.price(cached.itemPrice!))).toBeNull();
    expect(
      screen.queryByText(workDetailStrings.provider.availability[cached.availability!]),
    ).toBeNull();
  });

  it("uses only the stale item URL after metadata expiry and refresh failure", async () => {
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    const cached = providerCacheRecord({ commercialFresh: false, metadataFresh: false });
    testState.getProviderCache.mockResolvedValue(cached);

    const view = renderDetail();

    await screen.findByRole("button", { name: workDetailStrings.provider.retry });
    expect(screen.getByRole("heading", { name: workDetailStrings.synopsis.heading })).toBeTruthy();
    expect(screen.getByText(workDetailStrings.synopsis.unavailable)).toBeTruthy();
    expect(view.container.innerHTML).not.toContain(cached.imageUrl);
    expect(view.container.textContent).not.toContain(String(cached.reviewAverage));
    expect(view.container.textContent).not.toContain(String(cached.reviewCount));
    expect(screen.queryByText(workDetailStrings.provider.affiliate)).toBeNull();
    const staleLink = screen.getByRole<HTMLAnchorElement>("link", {
      name: workDetailStrings.provider.openNewTab,
    });
    expect(staleLink.getAttribute("href")).toBe(cached.itemUrl);
  });

  it("expires visible cache fields without reload and does not auto-retry after failure", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-14T10:00:00.000Z"));
    testState.status = { state: "ready", mode: "indexeddb", warning: null };
    const cached = providerCacheRecord({
      commercialFresh: true,
      metadataFresh: true,
      commercialExpiresInMs: 1_000,
      metadataExpiresInMs: 2_000,
    });
    testState.getProviderCache.mockResolvedValue(cached);

    const view = renderDetail();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const heroRequestCount = () =>
      testState.requestRakutenBook.mock.calls.filter(([isbn]) => isbn === cached.isbn).length;
    expect(screen.getByText(workDetailStrings.provider.price(cached.itemPrice!))).toBeTruthy();
    expect(screen.getByText(cached.itemCaption!)).toBeTruthy();
    expect(heroRequestCount()).toBe(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(screen.queryByText(workDetailStrings.provider.price(cached.itemPrice!))).toBeNull();
    expect(screen.getByText(cached.itemCaption!)).toBeTruthy();
    expect(heroRequestCount()).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(screen.getByRole("heading", { name: workDetailStrings.synopsis.heading })).toBeTruthy();
    expect(screen.getByText(workDetailStrings.synopsis.unavailable)).toBeTruthy();
    expect(view.container.innerHTML).not.toContain(cached.imageUrl);
    expect(heroRequestCount()).toBe(1);
    expect(
      screen
        .getByRole<HTMLAnchorElement>("link", {
          name: workDetailStrings.provider.openNewTab,
        })
        .getAttribute("href"),
    ).toBe(cached.itemUrl);
  });

  it("answers a work the reader rated いまいち with their record, not reasons it fits", () => {
    testState.userWorks = [
      ...catalog.works.slice(0, 5).map((work) => ({
        workId: work.id,
        readingState: "completed" as const,
        reaction: "liked" as const,
        updatedAt: "2026-08-14T00:00:00.000Z",
      })),
      {
        workId: target.id,
        readingState: "completed" as const,
        reaction: "disliked" as const,
        updatedAt: "2026-08-14T00:00:00.000Z",
      },
    ];

    renderDetail();

    const section = screen
      .getByRole("heading", { name: workDetailStrings.compatibility.heading })
      .closest("section")!;
    expect(section.textContent).toContain(workDetailStrings.compatibility.recordedDisliked);
    expect(section.querySelector("[data-evidence-layout]")).toBeNull();
  });

  it("renders grounded compatibility with its evidence covers and no empty slots", async () => {
    testState.userWorks = catalog.works.slice(0, 5).map((work, index) => ({
      workId: work.id,
      readingState: "completed" as const,
      reaction: index === 0 ? ("favorite" as const) : ("liked" as const),
      updatedAt: "2026-08-14T00:00:00.000Z",
    }));
    const recommendation = scoreWorkCompatibility(
      {
        catalog,
        records: testState.userWorks,
        adjustments: testState.adjustments,
        policies: testState.policies,
        context: recommendationContext,
      },
      target.id,
    );
    expect(recommendation).not.toBeNull();
    const expected = generateTasteExplanation({
      contributions: recommendation!.contributions,
      confidenceLevel: recommendation!.confidenceLevel,
      lexicon: explanationLexicon,
      resolveTitle: (workId) => catalog.works.find((work) => work.id === workId)?.title,
    });
    const anchorWorkId = expected.anchors[0]!.workId;
    const anchorIsbn = catalog.volumes.find(
      (volume) => volume.id === catalog.representativeVolumeByWorkId[anchorWorkId],
    )!.isbn;
    const anchorCache = {
      ...providerCacheRecord({ commercialFresh: true, metadataFresh: true }),
      workId: anchorWorkId,
      isbn: anchorIsbn,
    };
    testState.getProviderCache.mockImplementation(async (isbn) =>
      isbn === anchorIsbn ? anchorCache : null,
    );

    renderDetail();

    const heading = screen.getByRole("heading", { name: workDetailStrings.compatibility.heading });
    const summary = heading.closest("section")!;
    const leadReason = expected.positiveReasons[0]!;
    expect(summary.querySelector("p")?.textContent).toBe(leadReason.text);
    const leadAnchorTitle = leadReason.anchorWorkIds
      .map((workId) => catalog.works.find((work) => work.id === workId)?.title)
      .find(Boolean);
    if (leadReason.source === "similarity" && leadAnchorTitle !== undefined) {
      expect(summary.querySelector("strong")?.textContent).toBe(leadAnchorTitle);
    }
    expect(
      screen.queryByRole("heading", { name: workDetailStrings.compatibility.reasons }),
    ).toBeNull();
    expected.positiveReasons.slice(1).forEach((reason) => {
      const cluster = explanationClusterFor(reason.factorId);
      const label =
        cluster === undefined
          ? explanationLexicon.factorLabels[reason.factorId]
          : explanationLexicon.clusterLabels[cluster];
      expect(summary.textContent).toContain(
        reason.axisPreferenceDirection === "lower" ? reason.text : (label ?? reason.text),
      );
    });
    if (expected.caution !== undefined)
      expect(summary.textContent).toContain(expected.caution.text);
    expect(
      screen.queryByText(workDetailStrings.compatibility.confidence, { exact: false }),
    ).toBeNull();
    const evidence = within(summary).getByRole("list", {
      name: workDetailStrings.compatibility.anchors,
    });
    const links = within(evidence).getAllByRole("link");
    expect(links).toHaveLength(expected.anchors.length);
    expect(within(evidence).getAllByRole("listitem")).toHaveLength(expected.anchors.length);
    for (const anchor of expected.anchors) {
      const link = links.find(
        (candidate) => candidate.getAttribute("href") === `/works/${anchor.workId}`,
      );
      expect(link).toBeDefined();
      // The cover names the work whether it is still loading, missing or shown.
      const cover = link?.querySelector("[role='img'], img");
      expect(cover?.getAttribute("aria-label") ?? cover?.getAttribute("alt")).toContain(
        anchor.title,
      );
    }
    expect(within(evidence).queryByText(mediaStrings.evidencePlaceholder)).toBeNull();
    // The lead reason is said once, by the bubble under the covers.
    expect(
      [...summary.querySelectorAll("p")].filter((line) => line.textContent === leadReason.text),
    ).toHaveLength(1);
    const anchorLink = links.find((link) => link.getAttribute("href") === `/works/${anchorWorkId}`);
    await waitFor(() => {
      expect(anchorLink?.querySelector("img")?.getAttribute("src")).toContain(
        "thumbnail.image.rakuten.co.jp/book.jpg",
      );
    });
    expect(
      within(evidence).queryByRole("button", { name: workDetailStrings.compatibility.allAnchors }),
    ).toBeNull();
    expect(evidence.querySelector("[data-ranking-position]")).toBeNull();

    // 相性 comes before the purchase block, whose shop link is a neutral button, not the accent.
    const purchase = await screen.findByRole<HTMLAnchorElement>("link", {
      name: workDetailStrings.provider.searchNewTab,
    });
    expect(
      summary.compareDocumentPosition(purchase) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(summary.contains(purchase)).toBe(false);
    expect(purchase.className).not.toContain("bg-primary");
    expect(purchase.className).toContain("bg-surface-2");
    expect(purchase.getAttribute("target")).toBe("_blank");
    expect(purchase.getAttribute("rel")).toBe("noreferrer");
  });
});
