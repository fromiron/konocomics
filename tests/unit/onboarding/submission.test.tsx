// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { finalizeOnboardingDraft, type OnboardingDraft } from "@/domain/profile/onboarding";
import { OnboardingFlow } from "@/features/onboarding/onboarding-flow";
import {
  OnboardingAlreadyCompletedError,
  OnboardingWorkConflictError,
} from "@/infrastructure/db/backend";
import { onboardingStrings } from "@/lib/strings";

import { createTestCatalog, createTestWork } from "../../helpers/catalog";

const testState = vi.hoisted(() => ({
  catalog: null as unknown,
  clearOnboardingDraft: vi.fn(),
  draft: null as unknown,
  finalizeOnboarding: vi.fn(),
  hasProfile: false,
  navigate: vi.fn(),
  onboardingCompletedAt: null as string | null,
  refresh: vi.fn(),
  saveOnboardingDraft: vi.fn(),
  userWorks: [] as unknown[],
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, className, to }: { children: ReactNode; className?: string; to: string }) => (
    <a className={className} href={to}>
      {children}
    </a>
  ),
  useNavigate: () => testState.navigate,
}));

vi.mock("@/features/catalog/catalog-provider", () => ({
  useCatalog: () => testState.catalog,
}));

vi.mock("@/infrastructure/db", () => ({
  usePersistence: () => ({
    status: { state: "ready", mode: "indexeddb", warning: null },
    onboardingDraft: testState.draft,
    onboardingCompletedAt: testState.onboardingCompletedAt,
    hasProfile: testState.hasProfile,
    userWorks: testState.userWorks,
    refresh: testState.refresh,
    saveOnboardingDraft: testState.saveOnboardingDraft,
    clearOnboardingDraft: testState.clearOnboardingDraft,
    finalizeOnboarding: testState.finalizeOnboarding,
  }),
}));

const monster = {
  ...createTestWork({ id: "monster" }),
  title: "MONSTER",
  titleKana: "モンスター",
};

const defaultPositiveWorks = Array.from({ length: 5 }, (_, index) =>
  createTestWork({ id: `positive-${String(index + 1)}` }),
);

/** The first-run Step 1 primary action, named for what it does next. */
const NEXT_STEP = "合わなかった作品へ進む";

beforeEach(() => {
  const baseCatalog = createTestCatalog(monster);
  testState.catalog = { ...baseCatalog, works: [...defaultPositiveWorks, monster] };
  testState.draft = {
    id: "current",
    mode: "firstRun",
    step: 2,
    positiveEntries: [
      { workId: "positive-1", reaction: "favorite", readingState: "completed" },
      { workId: "positive-2", reaction: "liked", readingState: "completed" },
      { workId: "positive-3", reaction: "liked", readingState: "completed" },
      { workId: "positive-4", reaction: "liked", readingState: "completed" },
      { workId: "positive-5", reaction: "liked", readingState: "completed" },
    ],
    negativeEntries: [{ workId: "monster", disposition: "disliked", reasons: [] }],
    updatedAt: "2026-08-14T00:00:00+09:00",
  };
  testState.finalizeOnboarding.mockReset();
  testState.clearOnboardingDraft.mockReset();
  testState.hasProfile = false;
  testState.onboardingCompletedAt = null;
  testState.navigate.mockReset();
  testState.refresh.mockReset();
  testState.refresh.mockResolvedValue(undefined);
  testState.saveOnboardingDraft.mockReset();
  testState.saveOnboardingDraft.mockResolvedValue(undefined);
  testState.clearOnboardingDraft.mockResolvedValue(undefined);
  testState.userWorks = [];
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

/** The step marked current in the onboarding step strip. */
function currentStep() {
  return screen
    .getByRole("list", { name: "Manga DNA ができるまで" })
    .querySelector('[aria-current="step"]');
}

describe("OnboardingFlow finalization", () => {
  it("restores Step 2 with four library positives and one confirmed draft positive", () => {
    testState.userWorks = defaultPositiveWorks.slice(0, 4).map((work) => ({
      workId: work.id,
      readingState: "reading",
      reaction: "liked",
      updatedAt: "2026-10-09T00:00:00.000Z",
    }));
    testState.draft = {
      id: "current",
      mode: "firstRun",
      step: 2,
      positiveEntries: [{ workId: "positive-5", reaction: "liked", readingState: "reading" }],
      negativeEntries: [],
      updatedAt: "2026-10-09T00:00:00.000Z",
    };
    render(<OnboardingFlow />);
    expect(screen.getByRole("searchbox", { name: "合わなかったマンガを検索" })).toBeTruthy();
    expect(screen.queryByRole("searchbox", { name: "好きなマンガを検索" })).toBeNull();
  });

  it("asks once for reading states before advancing and restores an unconfirmed legacy draft", () => {
    testState.draft = {
      ...(testState.draft as object),
      positiveEntries: defaultPositiveWorks.map((work) => ({ workId: work.id, reaction: "liked" })),
    };
    render(<OnboardingFlow />);
    fireEvent.click(screen.getByRole("button", { name: NEXT_STEP }));
    expect(screen.getByRole("status").textContent).toContain("読書状態を確認");
    expect(testState.finalizeOnboarding).not.toHaveBeenCalled();
    // Every restored row without a state is marked in words (audit [51]).
    expect(screen.getAllByText("未確認")).toHaveLength(defaultPositiveWorks.length);
    fireEvent.click(screen.getByRole("button", { name: "すべて読んでいる" }));
    expect(screen.queryByText("未確認")).toBeNull();
    const workStates = screen.getAllByRole("radiogroup", { name: "テスト作品の読書状態" });
    expect(workStates).toHaveLength(defaultPositiveWorks.length);
    const firstWorkStates = workStates[0] ?? screen.getByRole("radiogroup");
    expect(within(firstWorkStates).queryByRole("radio", { name: /読みたい/u })).toBeNull();
    fireEvent.click(within(firstWorkStates).getByRole("radio", { name: "読んだ" }));
    fireEvent.click(screen.getByRole("button", { name: NEXT_STEP }));
    expect(testState.saveOnboardingDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        step: 2,
        positiveEntries: defaultPositiveWorks.map((work) => ({
          workId: work.id,
          reaction: "liked",
          readingState: work.id === "positive-1" ? "completed" : "reading",
        })),
      }),
    );
  });

  it("starts each chosen work as 読んだ, exactly as picking 読んだ would, and goes straight to Step 2", () => {
    const works = defaultPositiveWorks.map((work, index) => ({
      ...work,
      title: `好きな作品${String(index + 1)}`,
    }));
    testState.catalog = { ...createTestCatalog(monster), works: [...works, monster] };
    testState.draft = null;
    render(<OnboardingFlow />);

    for (const work of works) {
      fireEvent.click(screen.getAllByRole("button", { name: `${work.title} — 好きに追加` })[0]!);
    }
    const defaulted = testState.saveOnboardingDraft.mock.calls.at(-1)?.[0] as OnboardingDraft;
    expect(defaulted.positiveEntries).toEqual(
      works.map((work) => ({ workId: work.id, reaction: "liked", readingState: "completed" })),
    );

    // The explicit path: switch the first work away and back with its own control.
    const firstStates = screen.getByRole("radiogroup", { name: "好きな作品1の読書状態" });
    fireEvent.click(within(firstStates).getByRole("radio", { name: "読んでいる" }));
    fireEvent.click(within(firstStates).getByRole("radio", { name: "読んだ" }));
    const explicit = testState.saveOnboardingDraft.mock.calls.at(-1)?.[0] as OnboardingDraft;
    expect(explicit.positiveEntries).toEqual(defaulted.positiveEntries);
    // Same store input, so the same records reach the engine once onboarding completes.
    const completedAt = "2026-11-11T00:00:00.000Z";
    expect(finalizeOnboardingDraft(explicit, completedAt)).toEqual(
      finalizeOnboardingDraft(defaulted, completedAt),
    );

    // The favourite toggle keeps the default reading state.
    fireEvent.click(screen.getAllByRole("button", { name: "好きな作品2 — 大好きにする" })[0]!);
    expect(
      (testState.saveOnboardingDraft.mock.calls.at(-1)?.[0] as OnboardingDraft).positiveEntries[1],
    ).toEqual({ workId: works[1]!.id, reaction: "favorite", readingState: "completed" });

    fireEvent.click(screen.getByRole("button", { name: NEXT_STEP }));
    expect(screen.getByRole("searchbox", { name: "合わなかったマンガを検索" })).toBeTruthy();
    expect(testState.saveOnboardingDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ step: 2 }),
    );
    expect(screen.queryByText("選んだ作品の読書状態を確認してください。")).toBeNull();
  });

  it("offers eligible recommendation works even when they are not discovery starters", () => {
    testState.draft = null;
    testState.catalog = createTestCatalog({
      ...monster,
      eligibility: {
        ...monster.eligibility,
        onboardingEligible: false,
        recommendationEligible: true,
      },
    });
    render(<OnboardingFlow />);
    expect(screen.getAllByRole("button", { name: "MONSTER — 好きに追加" }).length).toBeGreaterThan(
      0,
    );
  });

  it("shows existing positive progress and sends a 5-to-4 recovery exit to the library", async () => {
    testState.onboardingCompletedAt = "2026-08-01T00:00:00.000Z";
    testState.draft = null;
    testState.userWorks = defaultPositiveWorks.map((work, index) => ({
      workId: work.id,
      readingState: "completed",
      reaction: index === 4 ? "disliked" : "liked",
      updatedAt: "2026-08-01T00:00:00.000Z",
    }));
    render(<OnboardingFlow />);
    expect(screen.getByText(/登録済み 5作品のうち.*4作品.*あと 1作品/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "DNAに戻る" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ライブラリで感想を見直す" }));
    await waitFor(() =>
      expect(testState.navigate).toHaveBeenCalledWith({ to: "/library", replace: true }),
    );
    expect(testState.finalizeOnboarding).not.toHaveBeenCalled();
  });

  it("explains missing works without advancing or saving an incomplete first run", () => {
    testState.draft = {
      id: "current",
      mode: "firstRun",
      step: 1,
      positiveEntries: defaultPositiveWorks
        .slice(0, 3)
        .map((work) => ({ workId: work.id, reaction: "liked", readingState: "completed" })),
      negativeEntries: [],
      updatedAt: "2026-10-01T00:00:00.000Z",
    };
    render(<OnboardingFlow />);
    testState.saveOnboardingDraft.mockClear();
    fireEvent.click(screen.getByRole("button", { name: NEXT_STEP }));
    expect(screen.getByText("あと 2 作品選んでください。")).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "好きなマンガを検索" })).toBeTruthy();
    expect(testState.saveOnboardingDraft).not.toHaveBeenCalled();
    expect(testState.finalizeOnboarding).not.toHaveBeenCalled();
    expect(testState.navigate).not.toHaveBeenCalled();
  });
  it("clears the URL-controlled positive search when entering Step 2", async () => {
    testState.draft = {
      id: "current",
      mode: "firstRun",
      step: 1,
      positiveEntries: defaultPositiveWorks.map((work) => ({
        workId: work.id,
        reaction: "liked",
        readingState: "completed",
      })),
      negativeEntries: [],
      updatedAt: "2026-10-01T00:00:00.000Z",
    };
    function ControlledSearch() {
      const [query, setQuery] = useState("MONSTER");
      return <OnboardingFlow query={query} onQueryChange={setQuery} />;
    }
    render(<ControlledSearch />);
    await waitFor(() =>
      expect(screen.getByRole("searchbox", { name: "好きなマンガを検索" })).toHaveProperty(
        "value",
        "MONSTER",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: NEXT_STEP }));
    await waitFor(() =>
      expect(screen.getByRole("searchbox", { name: "合わなかったマンガを検索" })).toHaveProperty(
        "value",
        "",
      ),
    );
    expect(screen.getByRole("heading", { name: "候補から選ぶ" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "MONSTER — この作品について" })).toBeTruthy();
    expect(testState.saveOnboardingDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        step: 2,
        positiveEntries: defaultPositiveWorks.map((work) => ({
          workId: work.id,
          reaction: "liked",
          readingState: "completed",
        })),
      }),
    );
  });

  it("does not offer library-only works as negative profile evidence", async () => {
    vi.useFakeTimers();
    const libraryOnlyWork = {
      ...createTestWork({
        id: "library-only",
        eligibility: {
          onboardingEligible: false,
          recommendationEligible: false,
          libraryOnly: true,
        },
      }),
      title: "保管専用作品",
    };
    testState.catalog = {
      ...(testState.catalog as ReturnType<typeof createTestCatalog>),
      works: [...defaultPositiveWorks, monster, libraryOnlyWork],
    };

    render(<OnboardingFlow />);
    fireEvent.change(screen.getByRole("searchbox", { name: "合わなかったマンガを検索" }), {
      target: { value: "保管専用作品" },
    });
    await act(async () => vi.advanceTimersByTime(300));

    expect(screen.queryByText("保管専用作品")).toBeNull();
  });

  it("marks only the initially resolved Step 1 content for B entry and does not replay on Step 2", () => {
    testState.draft = {
      id: "current",
      mode: "firstRun",
      step: 1,
      positiveEntries: defaultPositiveWorks.map((work) => ({
        workId: work.id,
        reaction: "liked" as const,
        readingState: "completed" as const,
      })),
      negativeEntries: [],
      updatedAt: "2026-08-14T00:00:00+09:00",
    };

    const { container } = render(<OnboardingFlow />);
    const main = container.querySelector("main");

    expect(main?.getAttribute("data-page-entry-b")).toBe("active");
    fireEvent.click(screen.getByRole("button", { name: NEXT_STEP }));

    expect(container.querySelector("main")).toBe(main);
    expect(main?.classList.contains("onboarding-page--entry-b")).toBe(false);
  });

  it("does not mark an initially resolved Step 2 for B entry", () => {
    const { container } = render(<OnboardingFlow />);

    expect(container.querySelector("main")?.hasAttribute("data-page-entry-b")).toBe(false);
  });

  it("recovers an already-completed stale profile through add mode", () => {
    testState.catalog = createTestCatalog(monster);
    testState.draft = null;
    testState.onboardingCompletedAt = "2026-08-01T00:00:00+09:00";
    testState.userWorks = [];

    render(<OnboardingFlow />);

    expect(
      screen.getByRole("heading", { level: 1, name: "好きなマンガを追加してください" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "追加する (0/10)" }));
    expect(
      screen.getByRole("button", { name: "追加する (0/10)" }).getAttribute("aria-disabled"),
    ).toBe("true");
    expect(screen.getByText("あと 5 作品")).toBeTruthy();
    expect(testState.finalizeOnboarding).not.toHaveBeenCalled();
    expect(testState.navigate).not.toHaveBeenCalled();
  });

  it("removes stale draft works that are absent from the current catalog", () => {
    testState.catalog = createTestCatalog(monster);

    render(<OnboardingFlow />);

    expect(
      screen.getByRole("heading", { level: 1, name: onboardingStrings.welcome.title }),
    ).toBeTruthy();
    // The step strip names the current step; there is no separate step heading.
    expect(currentStep()?.textContent).toContain("好きな作品を選ぶ");
    expect(screen.getByText("あと 5 作品")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: NEXT_STEP }));
    expect(screen.getByRole("button", { name: NEXT_STEP }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    expect(testState.finalizeOnboarding).not.toHaveBeenCalled();
    expect(screen.getByText("まだ選ばれていません")).toBeTruthy();
  });

  it("adds a collection panel pick to the tray, draft, and live message, then enforces the 10-work limit", () => {
    const selectedWorks = Array.from({ length: 9 }, (_, index) => ({
      ...createTestWork({ id: `positive-${String(index + 1)}`, genres: ["fantasy"] }),
      title: `好きな作品${String(index + 1)}`,
    }));
    const panelWorks = Array.from({ length: 12 }, (_, index) => ({
      ...createTestWork({
        id: `horror-${String(index + 1)}`,
        genres: ["horror" as const],
      }),
      title: `緊張作品${String(index + 1)}`,
    }));
    const featuredOther = {
      ...createTestWork({ id: "fantasy-featured", genres: ["fantasy"] }),
      title: "選びやすい別作品",
    };
    const actionOnly = {
      ...createTestWork({ id: "action-only", genres: ["action"] }),
      title: "勢いだけの作品",
    };
    const baseCatalog = createTestCatalog(featuredOther);
    testState.catalog = {
      ...baseCatalog,
      works: [featuredOther, actionOnly, ...selectedWorks, ...panelWorks],
    };
    testState.draft = {
      id: "current",
      mode: "firstRun",
      step: 1,
      positiveEntries: selectedWorks.map((work) => ({
        workId: work.id,
        reaction: "liked" as const,
        readingState: "completed" as const,
      })),
      negativeEntries: [],
      updatedAt: "2026-08-14T00:00:00+09:00",
    };
    testState.saveOnboardingDraft.mockResolvedValue(undefined);

    render(<OnboardingFlow genre="action" shelf="mysteries" />);

    expect(screen.getByRole("heading", { name: "選びやすい作品" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "選びやすい別作品 — 好きに追加" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "勢いだけの作品 — 好きに追加" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "謎と緊張を楽しむ", level: 2 })).toBeNull();

    const panel = screen.getByRole("region", { name: "謎と緊張を楽しむ" });
    fireEvent.click(within(panel).getByRole("button", { name: "緊張作品1 — 好きに追加" }));

    expect(screen.getByText("10 / 10 作品")).toBeTruthy();
    expect(screen.getByText("「緊張作品1」を好きに追加しました。")).toBeTruthy();
    expect(testState.saveOnboardingDraft.mock.calls.at(-1)?.[0]).toMatchObject({
      positiveEntries: expect.arrayContaining([
        { workId: "horror-1", reaction: "liked", readingState: "completed" },
      ]),
    });
    expect(testState.saveOnboardingDraft.mock.calls.at(-1)?.[0].positiveEntries).toHaveLength(10);

    fireEvent.click(within(panel).getByRole("button", { name: "緊張作品2 — 好きに追加" }));

    expect(screen.getByRole("status").textContent).toContain("最大 10 作品までです");
    expect(testState.saveOnboardingDraft.mock.calls.at(-1)?.[0].positiveEntries).toHaveLength(10);
    expect(
      testState.saveOnboardingDraft.mock.calls
        .at(-1)?.[0]
        .positiveEntries.some((entry: { workId: string }) => entry.workId === "horror-2"),
    ).toBe(false);
  });

  it("clears a Step 1 limit message when moving to Step 2", () => {
    const selectedWorks = Array.from({ length: 10 }, (_, index) => ({
      ...createTestWork({ id: `positive-${String(index + 1)}` }),
      title: `好きな作品${String(index + 1)}`,
    }));
    const candidate = { ...createTestWork({ id: "candidate" }), title: "追加候補" };
    const baseCatalog = createTestCatalog(candidate);
    testState.catalog = {
      ...baseCatalog,
      works: [...defaultPositiveWorks, ...selectedWorks, candidate],
    };
    testState.draft = {
      id: "current",
      mode: "firstRun",
      step: 1,
      positiveEntries: selectedWorks.map((work) => ({
        workId: work.id,
        reaction: "liked" as const,
        readingState: "completed" as const,
      })),
      negativeEntries: [],
      updatedAt: "2026-08-14T00:00:00+09:00",
    };
    testState.saveOnboardingDraft.mockResolvedValue(undefined);

    render(<OnboardingFlow />);
    fireEvent.click(screen.getByRole("button", { name: "追加候補 — 好きに追加" }));
    expect(screen.getByRole("status").textContent).toContain("最大 10 作品までです");

    fireEvent.click(screen.getByRole("button", { name: NEXT_STEP }));

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "合わなかった・途中でやめたマンガはありますか？",
      }),
    ).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps max-limit feedback reachable without checking a rejected candidate radio", async () => {
    vi.useFakeTimers();
    const selectedWorks = ["negative-1", "negative-2", "negative-3"].map((id, index) => ({
      ...createTestWork({ id }),
      title: `合わない作品${String(index + 1)}`,
    }));
    const candidate = { ...createTestWork({ id: "candidate" }), title: "候補作品" };
    const baseCatalog = createTestCatalog(candidate);
    testState.catalog = {
      ...baseCatalog,
      works: [...defaultPositiveWorks, ...selectedWorks, candidate],
    };
    testState.draft = {
      id: "current",
      mode: "firstRun",
      step: 2,
      positiveEntries: defaultPositiveWorks.map((work) => ({
        workId: work.id,
        reaction: "liked" as const,
        readingState: "completed" as const,
      })),
      negativeEntries: selectedWorks.map((work) => ({
        workId: work.id,
        disposition: "disliked" as const,
        reasons: [],
      })),
      updatedAt: "2026-08-14T00:00:00+09:00",
    };

    render(<OnboardingFlow />);
    fireEvent.change(screen.getByRole("searchbox", { name: "合わなかったマンガを検索" }), {
      target: { value: "候補作品" },
    });
    await act(async () => vi.advanceTimersByTime(300));

    const candidateGroup = screen.getByRole("radiogroup", { name: "候補作品 — この作品について" });
    const candidateRadio = within(candidateGroup).getByRole("radio", { name: "合わなかった" });
    expect(candidateRadio.getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(candidateRadio);

    expect(candidateRadio.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("status").textContent).toContain("最大 3 作品までです");
    expect(testState.saveOnboardingDraft).not.toHaveBeenCalled();
  });

  it("freezes every Step 2 mutation and re-enables controls when finalization fails", async () => {
    let rejectFinalization: ((reason: Error) => void) | undefined;
    testState.finalizeOnboarding.mockReturnValue(
      new Promise<void>((_resolve, reject) => {
        rejectFinalization = reject;
      }),
    );

    render(<OnboardingFlow />);

    fireEvent.click(screen.getByRole("button", { name: "好みを見る" }));

    const search = screen.getByRole("searchbox", { name: "合わなかったマンガを検索" });
    const remove = screen.getByRole("button", { name: "MONSTER — この作品を外す" });
    const disposition = screen.getByRole("radio", { name: "合わなかった" });
    const reason = screen.getByRole("checkbox", { name: "展開が遅い" });
    const completionButtons = [
      screen.getByRole("button", { name: "保存しています…" }),
      screen.getByRole("button", { name: "選んだ作品を使わずに進む" }),
    ];

    await waitFor(() => {
      expect(search.matches(":disabled")).toBe(true);
      expect(remove.getAttribute("aria-disabled")).toBe("true");
      expect(disposition.getAttribute("aria-disabled")).toBe("true");
      expect(reason.getAttribute("aria-disabled")).toBe("true");
      expect(completionButtons).toHaveLength(2);
      expect(
        completionButtons.every((button) => button.getAttribute("aria-disabled") === "true"),
      ).toBe(true);
    });

    fireEvent.change(search, { target: { value: "べつ" } });
    fireEvent.click(remove);
    fireEvent.click(disposition);
    fireEvent.click(reason);
    completionButtons.forEach((button) => fireEvent.click(button));

    expect(testState.finalizeOnboarding).toHaveBeenCalledTimes(1);
    expect(testState.saveOnboardingDraft).not.toHaveBeenCalled();

    await act(async () => {
      rejectFinalization?.(new Error("write failed"));
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "好みを見る" }).getAttribute("aria-disabled"),
      ).not.toBe("true");
      expect(
        screen.getByRole("searchbox", { name: "合わなかったマンガを検索" }).matches(":disabled"),
      ).toBe(false);
    });
    expect(screen.getByRole("alert").textContent).toContain("好みを保存できませんでした");
  });

  it("marks the current step in the step line and the finished one as done", () => {
    render(<OnboardingFlow />);

    const steps = within(screen.getByRole("list", { name: "Manga DNA ができるまで" })).getAllByRole(
      "listitem",
    );
    expect(steps).toHaveLength(3);
    expect(steps[0]?.textContent).toContain("好きな作品を選ぶ");
    expect(steps[0]?.textContent).toContain("完了");
    expect(steps[0]?.hasAttribute("aria-current")).toBe(false);
    expect(steps[1]?.getAttribute("aria-current")).toBe("step");
    expect(steps[1]?.textContent).toContain("合わなかった作品");
    expect(steps[1]?.textContent).toContain("いまここ");
    expect(steps[2]?.textContent).not.toContain("完了");
  });

  it("names Step 2 choices by their visible labels, not their stored values", () => {
    testState.draft = { ...(testState.draft as object), negativeEntries: [] };
    render(<OnboardingFlow />);

    const candidate = screen.getByRole("radiogroup", { name: "MONSTER — この作品について" });
    const radioNames = within(candidate)
      .getAllByRole("radio")
      .map((radio) => radio.getAttribute("aria-label"));
    expect(radioNames).toEqual(["合わなかった", "途中でやめた"]);
    fireEvent.click(within(candidate).getByRole("radio", { name: "合わなかった" }));

    const editor = screen.getByRole("radiogroup", { name: "MONSTER — この作品について" });
    expect(
      within(editor)
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("aria-label")),
    ).toEqual(["合わなかった", "途中でやめた"]);
    const reason = screen.getByRole("checkbox", { name: "展開が遅い" });
    expect(reason.getAttribute("aria-label")).toBe("展開が遅い");
    const stepTwo = document.querySelector(".onboarding-step-two");
    const hiddenValues = [...(stepTwo?.querySelectorAll("input") ?? [])].map(
      (input) => input.value,
    );
    expect(hiddenValues).not.toContain("tooSlow");
    expect(hiddenValues.some((value) => value.startsWith("external:"))).toBe(false);
  });

  it("offers one primary action without chosen works and lets STEP 2 go back to STEP 1", () => {
    testState.draft = { ...(testState.draft as object), negativeEntries: [] };

    render(<OnboardingFlow />);

    expect(screen.getByRole("button", { name: "好みを見る" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "選んだ作品を使わずに進む" })).toBeNull();
    expect(screen.getByRole("heading", { name: "候補から選ぶ" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "好きな作品を選び直す" }));

    expect(testState.saveOnboardingDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ step: 1, negativeEntries: [] }),
    );
    expect(currentStep()?.textContent).toContain("好きな作品を選ぶ");
  });

  it("returns to STEP 1 when history leaves the STEP 2 entry, and goes back through it", () => {
    testState.draft = { ...(testState.draft as object), negativeEntries: [] };
    const onStepTwoLeft = vi.fn();

    const view = render(<OnboardingFlow onStepTwoLeft={onStepTwoLeft} stepTwoInHistory />);
    // The in-page way back goes through history while STEP 2 is its own entry (audit [51]).
    fireEvent.click(screen.getByRole("button", { name: "好きな作品を選び直す" }));
    expect(onStepTwoLeft).toHaveBeenCalledTimes(1);
    expect(currentStep()?.textContent).not.toContain("好きな作品を選ぶ");

    // Back (or the in-page button's history step) leaves the STEP 2 entry.
    view.rerender(<OnboardingFlow onStepTwoLeft={onStepTwoLeft} stepTwoInHistory={false} />);

    expect(testState.saveOnboardingDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ step: 1, negativeEntries: [] }),
    );
    expect(currentStep()?.textContent).toContain("好きな作品を選ぶ");
  });

  it("adds a suggested candidate without searching and keeps it reasonless until chosen", () => {
    testState.draft = { ...(testState.draft as object), negativeEntries: [] };

    render(<OnboardingFlow />);
    const candidate = screen.getByRole("radiogroup", { name: "MONSTER — この作品について" });
    fireEvent.click(within(candidate).getByRole("radio", { name: "途中でやめた" }));

    expect(testState.saveOnboardingDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        negativeEntries: [{ workId: "monster", disposition: "dropped", reasons: [] }],
      }),
    );
    expect(screen.getByRole("heading", { name: "選んだ作品" })).toBeTruthy();
    expect(screen.getByText("やめた理由（複数選べます）")).toBeTruthy();
    expect(screen.getByRole("button", { name: "選んだ作品を使わずに進む" })).toBeTruthy();
  });

  it("moves a STEP 2 work to the liked side when it is picked after going back", () => {
    testState.draft = { ...(testState.draft as object), step: 1 };

    render(<OnboardingFlow />);
    fireEvent.click(screen.getAllByRole("button", { name: "MONSTER — 好きに追加" })[0]!);

    expect(testState.saveOnboardingDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        negativeEntries: [],
        positiveEntries: expect.arrayContaining([
          { workId: "monster", reaction: "liked", readingState: "completed" },
        ]),
      }),
    );
  });

  it("uses current-catalog records for the first-profile reveal decision", async () => {
    testState.hasProfile = true;
    testState.userWorks = Array.from({ length: 5 }, (_, index) => ({
      workId: `stale-${String(index + 1)}`,
      readingState: "completed",
      reaction: "liked",
      updatedAt: "2026-08-13T00:00:00+09:00",
    }));

    render(<OnboardingFlow />);
    fireEvent.click(screen.getByRole("button", { name: "好みを見る" }));

    await waitFor(() => {
      expect(testState.navigate).toHaveBeenCalledWith({
        to: "/taste",
        search: { reveal: "1" },
      });
    });
  });
});

describe("OnboardingFlow add mode", () => {
  const existingRecord = {
    workId: "monster",
    readingState: "completed",
    reaction: "favorite",
    progress: { volume: 7, chapter: 58 },
    positiveReasons: ["緻密な駆け引き"],
    updatedAt: "2026-08-13T00:00:00+09:00",
  } as const;

  function useCatalogBackedProfile() {
    const existingWorks = Array.from({ length: 5 }, (_, index) => ({
      ...createTestWork({ id: `existing-${String(index + 1)}` }),
      title: `登録済み作品${String(index + 1)}`,
    }));
    const candidate = { ...createTestWork({ id: "new-candidate" }), title: "追加候補" };
    const baseCatalog = createTestCatalog(existingWorks[0]);
    testState.catalog = { ...baseCatalog, works: [...existingWorks, candidate] };
    testState.userWorks = existingWorks.map((work) => ({
      workId: work.id,
      readingState: "completed",
      reaction: "liked",
      updatedAt: "2026-08-13T00:00:00+09:00",
    }));
    testState.draft = null;
  }

  it("enters add mode for an existing profile and completes after one new positive work", async () => {
    useCatalogBackedProfile();
    testState.finalizeOnboarding.mockResolvedValue(undefined);

    const { container } = render(<OnboardingFlow />);

    expect(
      screen.getByRole("heading", { level: 1, name: "好きなマンガを追加してください" }),
    ).toBeTruthy();
    expect(container.querySelector("main")?.getAttribute("data-page-entry-b")).toBe("active");
    expect(screen.queryByText("STEP 1 / 2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "追加候補 — 好きに追加" }));
    fireEvent.click(screen.getByRole("button", { name: "追加する (1/10)" }));

    await waitFor(() => {
      expect(testState.finalizeOnboarding).toHaveBeenCalledTimes(1);
      expect(testState.navigate).toHaveBeenCalledWith({ to: "/taste", replace: true });
    });
    expect(testState.finalizeOnboarding.mock.calls[0]?.[0]).toMatchObject({
      mode: "add",
      step: 1,
      positiveEntries: [{ workId: "new-candidate", reaction: "liked", readingState: "completed" }],
      negativeEntries: [],
    });
    expect(testState.navigate).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("heading", {
        name: "合わなかった・途中でやめたマンガはありますか？",
      }),
    ).toBeNull();
  });

  it("preserves the add draft on the ordinary return action", async () => {
    useCatalogBackedProfile();
    testState.saveOnboardingDraft.mockResolvedValue(undefined);

    render(<OnboardingFlow />);
    fireEvent.click(screen.getByRole("button", { name: "追加候補 — 好きに追加" }));
    fireEvent.click(screen.getByRole("button", { name: "DNAに戻る" }));

    await waitFor(() => {
      expect(testState.navigate).toHaveBeenCalledWith({ to: "/taste", replace: true });
    });
    expect(testState.saveOnboardingDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        mode: "add",
        positiveEntries: [
          { workId: "new-candidate", reaction: "liked", readingState: "completed" },
        ],
      }),
    );
    expect(testState.clearOnboardingDraft).not.toHaveBeenCalled();
    expect(testState.finalizeOnboarding).not.toHaveBeenCalled();
  });

  it("clears the add selection in place without leaving the page", async () => {
    useCatalogBackedProfile();

    render(<OnboardingFlow />);
    expect(screen.queryByRole("heading", { name: onboardingStrings.welcome.title })).toBeNull();
    expect(screen.queryByRole("button", { name: "選択をクリア" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "追加候補 — 好きに追加" }));
    fireEvent.click(screen.getByRole("button", { name: "選択をクリア" }));

    await waitFor(() => {
      expect(testState.saveOnboardingDraft).toHaveBeenLastCalledWith(
        expect.objectContaining({ mode: "add", positiveEntries: [] }),
      );
    });
    expect(screen.getByRole("button", { name: "追加する (0/10)" })).toBeTruthy();
    expect(testState.clearOnboardingDraft).not.toHaveBeenCalled();
    expect(testState.navigate).not.toHaveBeenCalled();
    expect(testState.finalizeOnboarding).not.toHaveBeenCalled();
  });

  it("recovers a concurrent work conflict with specific copy and fresh state", async () => {
    useCatalogBackedProfile();
    testState.finalizeOnboarding.mockRejectedValue(
      new OnboardingWorkConflictError("new-candidate"),
    );

    render(<OnboardingFlow />);
    fireEvent.click(screen.getByRole("button", { name: "追加候補 — 好きに追加" }));
    fireEvent.click(screen.getByRole("button", { name: "追加する (1/10)" }));

    await waitFor(() => {
      expect(testState.refresh).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("alert").textContent).toBe(
        "「追加候補」は別の画面ですでに追加されています。最新の内容を読み込みました。選び直してください。",
      );
    });
    expect(testState.navigate).not.toHaveBeenCalled();
  });

  it("returns to the completed profile when another tab finishes first-run onboarding", async () => {
    testState.finalizeOnboarding.mockRejectedValue(new OnboardingAlreadyCompletedError());

    render(<OnboardingFlow />);
    fireEvent.click(screen.getByRole("button", { name: "好みを見る" }));

    await waitFor(() => {
      expect(testState.refresh).toHaveBeenCalledTimes(1);
      expect(testState.navigate).toHaveBeenCalledWith({ to: "/taste", replace: true });
    });
    expect(
      screen.queryByText(
        "好みを保存できませんでした。入力内容を確認して、もう一度お試しください。",
      ),
    ).toBeNull();
  });

  it.each([
    {
      step: 1 as const,
      searchLabel: "好きなマンガを検索",
      selectionName: "MONSTER — 好きに追加",
    },
    {
      step: 2 as const,
      searchLabel: "合わなかったマンガを検索",
      selectionName: "MONSTER — この作品について",
    },
  ])("does not offer an existing record again in Step $step", async (testCase) => {
    vi.useFakeTimers();
    testState.userWorks =
      testCase.step === 1
        ? [
            existingRecord,
            ...defaultPositiveWorks.slice(0, 4).map((work) => ({
              workId: work.id,
              readingState: "completed" as const,
              reaction: "liked" as const,
              updatedAt: "2026-08-13T00:00:00+09:00",
            })),
          ]
        : [existingRecord];
    testState.draft = {
      id: "current",
      mode: testCase.step === 1 ? "add" : "firstRun",
      step: testCase.step,
      positiveEntries:
        testCase.step === 1
          ? []
          : defaultPositiveWorks.map((work) => ({
              workId: work.id,
              reaction: "liked" as const,
              readingState: "completed" as const,
            })),
      negativeEntries: [],
      updatedAt: "2026-08-14T00:00:00+09:00",
    };

    render(<OnboardingFlow />);

    expect(screen.queryByRole("button", { name: testCase.selectionName })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: testCase.selectionName })).toBeNull();

    fireEvent.change(screen.getByRole("searchbox", { name: testCase.searchLabel }), {
      target: { value: "MONSTER" },
    });
    await act(async () => vi.advanceTimersByTime(300));

    const notice = screen.getByRole("region", { name: "ここでは選べない作品" });
    expect(notice.textContent).toContain("『MONSTER』");
    expect(notice.textContent).toContain("ライブラリに登録済みです");
    expect(screen.queryByText("MONSTER")).toBeNull();
    expect(testState.saveOnboardingDraft).not.toHaveBeenCalled();
    expect(existingRecord.progress).toEqual({ volume: 7, chapter: 58 });
    expect(existingRecord.positiveReasons).toEqual(["緻密な駆け引き"]);
  });
});
