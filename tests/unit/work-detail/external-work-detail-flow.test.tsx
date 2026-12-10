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
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseExternalWorkId, type ExternalWorkId } from "@/domain/catalog/external-work";
import { ExternalWorkDetailFlow } from "@/features/work-detail/external-work-detail-flow";
import type {
  ExternalWorkLookupResult,
  ExternalWorkRecord,
  ExternalWorkRemovalResult,
  PersistenceStatus,
} from "@/infrastructure/db";
import {
  coverStrings,
  workDetailStrings,
  libraryStrings,
  externalDetailStrings,
} from "@/lib/strings";

const testState = vi.hoisted(() => ({
  status: { state: "ready", mode: "indexeddb", warning: null } as PersistenceStatus,
  inspectExternalWork: vi.fn<(id: ExternalWorkId) => Promise<ExternalWorkLookupResult>>(),
  navigate: vi.fn(),
  removeExternalWork:
    vi.fn<
      (id: ExternalWorkId, expected: ExternalWorkRecord) => Promise<ExternalWorkRemovalResult>
    >(),
  saveExternalUserRecord:
    vi.fn<
      (
        id: ExternalWorkId,
        expectedNormalizedKey: string,
        record: ExternalWorkRecord["record"],
      ) => Promise<ExternalWorkRecord>
    >(),
}));

vi.mock("@tanstack/react-router", () => ({
  useCanGoBack: () => false,
  useRouter: () => ({ history: { back: vi.fn() } }),
  useNavigate: () => testState.navigate,
  Link: ({ children, className, to }: { children: ReactNode; className?: string; to: string }) => (
    <a className={className} href={to}>
      {children}
    </a>
  ),
}));

vi.mock("@/infrastructure/db", () => ({
  usePersistence: () => ({
    inspectExternalWork: testState.inspectExternalWork,
    removeExternalWork: testState.removeExternalWork,
    saveExternalUserRecord: testState.saveExternalUserRecord,
    status: testState.status,
  }),
}));

const EXTERNAL_ID = parseExternalWorkId(`ext:rakuten:v1:${"a".repeat(64)}`);
const SECOND_EXTERNAL_ID = parseExternalWorkId(`ext:rakuten:v1:${"b".repeat(64)}`);

function externalRecord(
  id: ExternalWorkId = EXTERNAL_ID,
  title = "カタログ外の作品",
): ExternalWorkRecord {
  return {
    id,
    normalizedKey: JSON.stringify([title, "外部作者"]),
    title,
    creators: ["外部作者"],
    isbnSamples: ["9784101010014"],
    coverUrl: "https://thumbnail.image.rakuten.co.jp/book.jpg?_ex=600x600",
    record: {
      workId: id,
      readingState: "planned",
      updatedAt: "2026-08-14T00:00:00.000Z",
    },
  };
}

function setSearch(search: string) {
  window.history.replaceState({}, "", `/works/external${search}`);
}

function detailSearch(id: ExternalWorkId) {
  return `?${new URLSearchParams({ workId: id }).toString()}`;
}

function ExternalDetailFromLocation() {
  const workIds = new URLSearchParams(window.location.search).getAll("workId");
  return <ExternalWorkDetailFlow workId={workIds.length === 1 ? workIds[0] : null} />;
}

function finishPageEntry(element: Element) {
  const standardEvent = createEvent.animationEnd(element);
  Object.defineProperty(standardEvent, "animationName", { value: "page-entry-b-enter" });
  fireEvent(element, standardEvent);
  const prefixedEvent = new window.Event("webkitAnimationEnd", { bubbles: true });
  Object.defineProperty(prefixedEvent, "animationName", { value: "page-entry-b-enter" });
  fireEvent(element, prefixedEvent);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

beforeEach(() => {
  setSearch("");
  testState.status = { state: "ready", mode: "indexeddb", warning: null };
  testState.inspectExternalWork.mockReset();
  testState.navigate.mockReset();
  testState.navigate.mockResolvedValue(undefined);
  testState.removeExternalWork.mockReset();
  testState.removeExternalWork.mockResolvedValue("removed");
  testState.saveExternalUserRecord.mockReset();
  testState.saveExternalUserRecord.mockImplementation(
    async (id, _expectedNormalizedKey, record) => ({
      ...externalRecord(id),
      record,
    }),
  );
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Picks one option in a record-editor choice group (読書状態 or 感想). */
function choose(group: string, option: string) {
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name: option }),
  );
}

describe("ExternalWorkDetailFlow", () => {
  it("confirms the exact external record, focuses cancel, and only removes after confirmation", async () => {
    const record = externalRecord();
    const navigation = deferred<void>();
    testState.navigate.mockReturnValue(navigation.promise);
    testState.inspectExternalWork.mockResolvedValue({ kind: "found", record });
    const view = render(
      <div id="app-content" tabIndex={-1}>
        <ExternalWorkDetailFlow workId={record.id} />
      </div>,
    );
    const opener = await screen.findByRole("button", { name: externalDetailStrings.remove.action });
    fireEvent.click(opener);
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(externalDetailStrings.remove.title(record.title))).toBeTruthy();
    expect(within(dialog).getByText(externalDetailStrings.remove.description)).toBeTruthy();
    const cancel = within(dialog).getByRole("button", {
      name: externalDetailStrings.remove.cancel,
    });
    await waitFor(() => expect(document.activeElement).toBe(cancel));
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(testState.removeExternalWork).not.toHaveBeenCalled();
    expect(testState.navigate).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(opener));

    fireEvent.click(opener);
    fireEvent.click(
      await screen.findByRole("button", { name: externalDetailStrings.remove.confirm }),
    );
    // The library says which work was removed (audit [58]).
    await waitFor(() =>
      expect(testState.navigate).toHaveBeenCalledWith({
        to: "/library",
        state: { removedTitle: record.title },
      }),
    );
    expect(testState.removeExternalWork).toHaveBeenCalledExactlyOnceWith(record.id, record);
    // Router navigation resolves after replacing the source route, while AppShell persists.
    view.rerender(
      <div id="app-content" tabIndex={-1}>
        <h1>{libraryStrings.title}</h1>
      </div>,
    );
    await act(async () => navigation.resolve());
    await waitFor(() => expect(document.activeElement?.id).toBe("app-content"));
  });

  it("reloads a conflicting record without navigating or deleting it again", async () => {
    const record = externalRecord();
    const updated = {
      ...record,
      title: "別のタブで更新した作品",
      record: {
        ...record.record,
        readingState: "completed" as const,
        reaction: "favorite" as const,
      },
    };
    testState.inspectExternalWork
      .mockResolvedValueOnce({ kind: "found", record })
      .mockResolvedValue({ kind: "found", record: updated });
    testState.removeExternalWork.mockResolvedValue("preserved-conflict");
    render(<ExternalWorkDetailFlow workId={record.id} />);
    fireEvent.click(
      await screen.findByRole("button", { name: externalDetailStrings.remove.action }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: externalDetailStrings.remove.confirm }),
    );
    expect(await screen.findByRole("heading", { level: 1, name: updated.title })).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toBe(
      externalDetailStrings.remove.conflict,
    );
    expect(
      screen
        .getByRole("radio", { name: libraryStrings.tabs.completed })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(testState.removeExternalWork).toHaveBeenCalledExactlyOnceWith(record.id, record);
    expect(testState.navigate).not.toHaveBeenCalled();
  });

  it.each(["preserved-unknown", "rejected"] as const)(
    "keeps %s removal outcomes visible without claiming success",
    async (outcome) => {
      const record = externalRecord();
      testState.inspectExternalWork.mockResolvedValue({ kind: "found", record });
      if (outcome === "rejected")
        testState.removeExternalWork.mockRejectedValue(new Error("storage"));
      else testState.removeExternalWork.mockResolvedValue(outcome);
      render(<ExternalWorkDetailFlow workId={record.id} />);
      fireEvent.click(
        await screen.findByRole("button", { name: externalDetailStrings.remove.action }),
      );
      fireEvent.click(
        await screen.findByRole("button", { name: externalDetailStrings.remove.confirm }),
      );
      expect((await screen.findByRole("alert")).textContent).toBe(
        externalDetailStrings.remove.error,
      );
      expect(screen.getByRole("alertdialog")).toBeTruthy();
      expect(testState.navigate).not.toHaveBeenCalled();
    },
  );

  it("shows a missing record if another tab already removed it", async () => {
    const record = externalRecord();
    testState.inspectExternalWork.mockResolvedValue({ kind: "found", record });
    testState.removeExternalWork.mockResolvedValue("already-absent");
    render(<ExternalWorkDetailFlow workId={record.id} />);
    fireEvent.click(
      await screen.findByRole("button", { name: externalDetailStrings.remove.action }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: externalDetailStrings.remove.confirm }),
    );
    expect(
      await screen.findByRole("heading", { name: externalDetailStrings.missing.title }),
    ).toBeTruthy();
    expect(testState.navigate).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", ""],
    ["empty", "?workId="],
    ["malformed", "?workId=external"],
    [
      "duplicate",
      `?workId=${encodeURIComponent(EXTERNAL_ID)}&workId=${encodeURIComponent(EXTERNAL_ID)}`,
    ],
  ])("rejects a %s workId before any storage or provider lookup", async (_case, search) => {
    setSearch(search);
    render(<ExternalDetailFromLocation />);

    expect(
      await screen.findByRole("heading", { name: externalDetailStrings.malformed.title }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: externalDetailStrings.malformed.library })
        .getAttribute("href"),
    ).toBe("/library");
    expect(testState.inspectExternalWork).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(document.querySelector("main")?.getAttribute("data-external-detail-state")).toBe(
      "invalid",
    );
    expect(document.querySelector("main")?.classList.contains("page-entry-b")).toBe(false);
  });

  it.each([
    ["missing", externalDetailStrings.missing.title],
    ["corrupt", externalDetailStrings.corrupt.title],
    ["unavailable", externalDetailStrings.unavailable.title],
  ] as const)(
    "renders the %s local lookup result without provider recovery",
    async (kind, title) => {
      setSearch(detailSearch(EXTERNAL_ID));
      testState.inspectExternalWork.mockResolvedValue({ kind });
      render(<ExternalDetailFromLocation />);

      expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
      expect(testState.inspectExternalWork).toHaveBeenCalledTimes(1);
      expect(testState.inspectExternalWork).toHaveBeenCalledWith(EXTERNAL_ID);
      expect(globalThis.fetch).not.toHaveBeenCalled();
      expect(screen.queryByText("カタログ外の作品")).toBeNull();
      expect(document.querySelector("main")?.getAttribute("data-external-detail-state")).toBe(kind);
    },
  );

  it("maps a rejected local lookup to the unavailable state without provider recovery", async () => {
    setSearch(detailSearch(EXTERNAL_ID));
    testState.inspectExternalWork.mockRejectedValue(new Error("storage unavailable"));
    render(<ExternalDetailFromLocation />);

    expect(
      await screen.findByRole("heading", { name: externalDetailStrings.unavailable.title }),
    ).toBeTruthy();
    expect(testState.inspectExternalWork).toHaveBeenCalledWith(EXTERNAL_ID);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("renders only stored bibliography and saves an authoritative reading record", async () => {
    const record = externalRecord();
    setSearch(detailSearch(record.id));
    testState.inspectExternalWork.mockResolvedValue({ kind: "found", record });
    render(<ExternalDetailFromLocation />);

    expect(await screen.findByRole("heading", { level: 1, name: record.title })).toBeTruthy();
    expect(screen.getByText(coverStrings.creatorLine(record.creators))).toBeTruthy();
    expect(screen.getByText("9784101010014")).toBeTruthy();
    expect(screen.getByText(externalDetailStrings.badge)).toBeTruthy();
    expect(screen.getByText(externalDetailStrings.exclusion)).toBeTruthy();
    expect(screen.getByRole("img", { name: coverStrings.alt(record.title) })).toBeTruthy();
    expect(screen.queryByText(workDetailStrings.compatibility.heading)).toBeNull();
    expect(screen.queryByText(workDetailStrings.factors.heading)).toBeNull();
    expect(screen.queryByText(workDetailStrings.provider.heading)).toBeNull();
    expect(document.querySelector("main")?.getAttribute("data-external-work-detail")).toBe(
      record.id,
    );
    expect(document.querySelector("main")?.classList.contains("page-entry-b")).toBe(true);

    choose(libraryStrings.editor.readingState, libraryStrings.tabs.completed);
    fireEvent.click(screen.getByRole("button", { name: libraryStrings.editor.save }));

    await waitFor(() => expect(testState.saveExternalUserRecord).toHaveBeenCalledTimes(1));
    expect(testState.saveExternalUserRecord).toHaveBeenCalledWith(
      record.id,
      record.normalizedKey,
      expect.objectContaining({ workId: record.id, readingState: "completed" }),
      record.record.updatedAt,
    );
    expect(await screen.findByText(externalDetailStrings.state.saved)).toBeTruthy();
  });

  it("uses a synchronous fence so repeated submits cannot enqueue duplicate writes", async () => {
    const record = externalRecord();
    const save = deferred<ExternalWorkRecord>();
    setSearch(detailSearch(record.id));
    testState.inspectExternalWork.mockResolvedValue({ kind: "found", record });
    testState.saveExternalUserRecord.mockReturnValue(save.promise);
    render(<ExternalDetailFromLocation />);

    await screen.findByRole("heading", { level: 1, name: record.title });
    const saveButton = screen.getByRole<HTMLButtonElement>("button", {
      name: libraryStrings.editor.save,
    });
    expect(saveButton.getAttribute("aria-disabled")).toBe("true");
    choose(libraryStrings.editor.readingState, libraryStrings.tabs.completed);
    expect(saveButton.getAttribute("aria-disabled")).not.toBe("true");
    const form = screen.getByRole("button", { name: libraryStrings.editor.save }).closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(testState.saveExternalUserRecord).toHaveBeenCalledTimes(1);
    await act(async () => {
      save.resolve(record);
      await save.promise;
    });
    expect(await screen.findByText(externalDetailStrings.state.saved)).toBeTruthy();
  });

  it("reports a failed write without claiming that the reading record was saved", async () => {
    const record = externalRecord();
    setSearch(detailSearch(record.id));
    testState.inspectExternalWork.mockResolvedValue({ kind: "found", record });
    testState.saveExternalUserRecord.mockRejectedValue(new Error("write failed"));
    render(<ExternalDetailFromLocation />);

    await screen.findByRole("heading", { level: 1, name: record.title });
    const saveButton = screen.getByRole<HTMLButtonElement>("button", {
      name: libraryStrings.editor.save,
    });
    expect(saveButton.getAttribute("aria-disabled")).toBe("true");
    choose(libraryStrings.editor.readingState, libraryStrings.tabs.completed);
    expect(saveButton.getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(screen.getByRole("button", { name: libraryStrings.editor.save }));

    expect((await screen.findByRole("alert")).textContent).toBe(externalDetailStrings.state.error);
    expect(screen.queryByText(externalDetailStrings.state.saved)).toBeNull();
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: libraryStrings.editor.save }).disabled,
    ).toBe(false);
  });

  it("discards a stale lookup when query navigation selects another external work", async () => {
    const first = externalRecord(EXTERNAL_ID, "先に開いた作品");
    const second = externalRecord(SECOND_EXTERNAL_ID, "次に開いた作品");
    const firstLookup = deferred<ExternalWorkLookupResult>();
    setSearch(detailSearch(first.id));
    testState.inspectExternalWork.mockImplementation((id) =>
      id === first.id ? firstLookup.promise : Promise.resolve({ kind: "found", record: second }),
    );
    const view = render(<ExternalDetailFromLocation />);
    await waitFor(() => expect(testState.inspectExternalWork).toHaveBeenCalledWith(first.id));

    setSearch(detailSearch(second.id));
    view.rerender(<ExternalDetailFromLocation />);
    expect(await screen.findByRole("heading", { level: 1, name: second.title })).toBeTruthy();

    await act(async () => {
      firstLookup.resolve({ kind: "found", record: first });
      await firstLookup.promise;
    });
    expect(screen.getByRole("heading", { level: 1, name: second.title })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: first.title })).toBeNull();
    expect(testState.inspectExternalWork).toHaveBeenCalledTimes(2);
  });

  it("does not remount or replay entry motion for an unrelated query change on the same work", async () => {
    const record = externalRecord();
    setSearch(detailSearch(record.id));
    testState.inspectExternalWork.mockResolvedValue({ kind: "found", record });
    const view = render(<ExternalDetailFromLocation />);

    await screen.findByRole("heading", { level: 1, name: record.title });
    const firstMain = document.querySelector("main");
    finishPageEntry(firstMain!);
    expect(firstMain?.classList.contains("page-entry-b")).toBe(false);

    setSearch(`?view=full&${new URLSearchParams({ workId: record.id }).toString()}`);
    view.rerender(<ExternalDetailFromLocation />);

    expect(document.querySelector("main")).toBe(firstMain);
    expect(document.querySelector("main")?.classList.contains("page-entry-b")).toBe(false);
    expect(testState.inspectExternalWork).toHaveBeenCalledTimes(1);
  });
});
