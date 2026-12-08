// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { UserWorkRecord } from "@/domain/profile/types";
import {
  PersonalCatalogProvider,
  usePersonalCatalog,
  usePersonalProfile,
} from "@/features/catalog/personal-catalog-provider";
import { createTestCatalog, createTestWork } from "../../helpers/catalog";
const state = vi.hoisted(() => ({
  records: [] as UserWorkRecord[],
  load: vi.fn(),
  witnesses: vi.fn(),
}));
vi.mock("@/infrastructure/db", () => ({ usePersistence: () => ({ userWorks: state.records }) }));
vi.mock("@/features/catalog/catalog-assets", () => ({
  loadCatalogSelection: state.load,
  loadProfileWitnesses: state.witnesses,
}));
const works = Array.from({ length: 5 }, (_, i) => createTestWork({ id: `profile-${i}` }));
const selection = {
  catalog: { ...createTestCatalog(works[0]), works },
  context: {
    constraintByWorkId: {},
    marketSnapshot: { catalogVersion: "test", catalogAverageRating: 0, byWorkId: {} },
  },
};
beforeEach(() => {
  state.load.mockReset();
  state.witnesses.mockReset();
  state.records = works.map((work) => ({
    workId: work.id,
    reaction: "liked",
    readingState: "completed",
    updatedAt: "2026-10-01T00:00:00Z",
  }));
});
afterEach(cleanup);
function onPage(pathname: string) {
  return function Page({ children }: { children: ReactNode }) {
    return <PersonalCatalogProvider pathname={pathname}>{children}</PersonalCatalogProvider>;
  };
}
describe("personal Catalog guard", () => {
  it("keeps the proven profile while a newly completed recommendation is loading or fails", async () => {
    state.load.mockResolvedValueOnce(selection);
    const { result, rerender } = renderHook(
      () => ({ profile: usePersonalProfile(), catalog: usePersonalCatalog() }),
      { wrapper: onPage("/taste") },
    );
    await waitFor(() => expect(result.current.profile.hasProfile).toBe(true));
    let reject: (reason: Error) => void = () => {};
    state.load.mockImplementationOnce(
      () =>
        new Promise((_resolve, no) => {
          reject = no;
        }),
    );
    state.records = [
      ...state.records,
      { workId: "new-feedback", readingState: "completed", updatedAt: "2026-10-01T00:01:00Z" },
    ];
    rerender();
    expect(result.current.profile.hasProfile).toBe(true);
    expect(result.current.catalog.selection).toBeNull();
    await act(async () => reject(new Error("offline")));
    expect(result.current.profile).toEqual({ error: false, hasProfile: true });
    expect(result.current.catalog.error).toBe(true);
  });
  it("only checks positive eligibility on recommendations, including after new feedback", async () => {
    state.witnesses.mockResolvedValue(works.map(({ id }) => id));
    const { result, rerender } = renderHook(() => usePersonalProfile(), {
      wrapper: onPage("/recommendations"),
    });
    await waitFor(() => expect(result.current.hasProfile).toBe(true));
    state.records = [
      ...state.records,
      ...Array.from({ length: 1000 }, (_, i) => ({
        workId: `read-${i}`,
        readingState: "completed" as const,
        updatedAt: "2026-10-01T00:01:00Z",
      })),
    ];
    rerender();
    expect(result.current.hasProfile).toBe(true);
    expect(state.witnesses).toHaveBeenCalledTimes(1);
    expect(state.load).not.toHaveBeenCalled();
  });
  it("loads just the scored works on detail and no personal works in settings", async () => {
    state.records.push(
      {
        workId: "negative",
        readingState: "dropped",
        droppedReasons: ["vagueDislike"],
        updatedAt: "2026-10-01T00:01:00Z",
      },
      { workId: "no-rating", readingState: "hidden", updatedAt: "2026-10-01T00:01:00Z" },
    );
    state.load.mockResolvedValue(selection);
    const detail = renderHook(() => usePersonalCatalog(), { wrapper: onPage("/works/test") });
    await waitFor(() => expect(detail.result.current.pending).toBe(false));
    expect(state.load.mock.calls[0]?.[1]).toEqual(["negative", ...works.map(({ id }) => id)]);
    detail.unmount();
    renderHook(() => usePersonalCatalog(), { wrapper: onPage("/settings") });
    expect(state.load).toHaveBeenCalledTimes(1);
    expect(state.witnesses).not.toHaveBeenCalled();
  });
  it("does not grant a profile from old records after they were removed", async () => {
    state.witnesses.mockResolvedValue(works.map(({ id }) => id));
    const { result, rerender } = renderHook(() => usePersonalProfile(), {
      wrapper: onPage("/recommendations"),
    });
    await waitFor(() => expect(result.current.hasProfile).toBe(true));
    state.records = [];
    rerender();
    expect(result.current.hasProfile).not.toBe(true);
    await waitFor(() => expect(result.current.hasProfile).toBe(false));
  });
  it("distinguishes an initial asset failure from an empty profile", async () => {
    state.witnesses.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => usePersonalProfile(), {
      wrapper: onPage("/recommendations"),
    });
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.hasProfile).toBeUndefined();
  });
});
