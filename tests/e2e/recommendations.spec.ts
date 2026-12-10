import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import catalogJson from "@/data/generated/catalog-v1.json" with { type: "json" };
import { DATABASE_SCHEMA_V2 } from "@/infrastructure/db/database";

type StoredUserWork = {
  workId: string;
  readingState: string;
  updatedAt?: string;
  reaction?: string;
  negativeReasons?: string[];
  progress?: { volume?: number; chapter?: number };
};

type StoredRecommendationCache = {
  inputHash: string;
  plan: Array<{ workId: string }>;
};

type StoredProviderCache = {
  workId: string;
  isbn: string;
};

type StoredExternalWork = {
  id: string;
  normalizedKey: string;
  title: string;
  creators: string[];
  isbnSamples: string[];
  coverUrl?: string;
  record: StoredUserWork & { updatedAt: string };
};

type StoredOnboardingDraft = {
  id: string;
  mode: "firstRun" | "add";
  step: number;
  positiveEntries: Array<{
    workId: string;
    reaction: string;
    readingState?: "planned" | "reading" | "completed";
  }>;
  negativeEntries: unknown[];
  updatedAt: string;
};

type StoredProfileEntry = {
  key: string;
  value: unknown;
};

type ProductState = {
  userWorks: StoredUserWork[];
  externalWorks: StoredExternalWork[];
  onboardingDraft: StoredOnboardingDraft[];
  profile: StoredProfileEntry[];
  recommendationCache: StoredRecommendationCache[];
  providerCache: StoredProviderCache[];
  meta: Array<{ key: string; value: unknown }>;
};

type DownloadedExportFile = {
  format: "konocomics-export";
  schemaVersion: 1;
  exportedAt: string;
  catalogVersion: string;
  userWorks: StoredUserWork[];
  externalWorks: StoredExternalWork[];
  profile: {
    adjustments: unknown;
    policies: {
      preferCompleted: boolean;
      preferHidden: boolean;
      preferVerified: boolean;
      excludeIncomplete: boolean;
    };
    onboardingCompletedAt: string | null;
  };
  onboardingDraft: StoredOnboardingDraft | null;
};

const representativeWorkByIsbn = new Map(
  Object.entries(catalogJson.representativeVolumeByWorkId).flatMap(
    ([workId, representativeVolumeId]) => {
      const volume = catalogJson.volumes.find(
        (candidate) => candidate.id === representativeVolumeId && candidate.workId === workId,
      );
      return volume === undefined ? [] : [[volume.isbn, workId] as const];
    },
  ),
);
const catalogWorkById = new Map(catalogJson.works.map((work) => [work.id, work] as const));

async function readProductState(page: Page): Promise<ProductState> {
  return page.evaluate(async () => {
    const requestResult = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await requestResult(indexedDB.open("konocomics"));
    const storeNames = [
      "userWorks",
      "externalWorks",
      "profile",
      "onboardingDraft",
      "recommendationCache",
      "providerCache",
      "meta",
    ] as const;
    const transaction = database.transaction([...storeNames], "readonly");
    const completion = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    const [
      userWorks,
      externalWorks,
      profile,
      onboardingDraft,
      recommendationCache,
      providerCache,
      meta,
    ] = await Promise.all(
      storeNames.map((name) => requestResult(transaction.objectStore(name).getAll())),
    );
    await completion;
    const state = {
      userWorks,
      externalWorks,
      profile,
      onboardingDraft,
      recommendationCache,
      providerCache,
      meta,
    };
    database.close();
    return state as ProductState;
  });
}

/** Open the previous app's schema on a fresh origin before navigating to the current app. */
async function seedVersionTwo(page: Page, state: ProductState) {
  await page.route("**/legacy-storage-fixture", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Legacy storage fixture</title>" }),
  );
  await page.goto("/legacy-storage-fixture");
  await page.evaluate(
    ({ schema, state }) =>
      new Promise<void>((resolve, reject) => {
        // Dexie maps its schema version to ten times that version in native IndexedDB.
        const open = indexedDB.open("konocomics", 20);
        open.onerror = () => reject(open.error);
        open.onupgradeneeded = () => {
          for (const name of Object.keys(schema) as (keyof typeof schema)[]) {
            const [keyPath, ...indexes] = schema[name].split(", ");
            const store = open.result.createObjectStore(name, { keyPath });
            for (const index of indexes) store.createIndex(index, index);
            for (const row of state[name]) store.add(row);
          }
        };
        open.onsuccess = () => {
          open.result.close();
          resolve();
        };
      }),
    { schema: DATABASE_SCHEMA_V2, state },
  );
}

async function readStoredRecord<Store extends "userWorks" | "profile">(
  page: Page,
  store: Store,
  key: string,
): Promise<ProductState[Store][number] | undefined> {
  return page.evaluate(
    ({ store, key }) =>
      new Promise<ProductState[Store][number] | undefined>((resolve, reject) => {
        const open = indexedDB.open("konocomics");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const database = open.result;
          const transaction = database.transaction(store, "readonly");
          const request: IDBRequest<ProductState[Store][number] | undefined> = transaction
            .objectStore(store)
            .get(key);
          const fail = (error: DOMException | null) => {
            database.close();
            reject(error);
          };
          request.onerror = () => fail(request.error);
          transaction.onerror = () => fail(transaction.error);
          transaction.onabort = () => fail(transaction.error);
          transaction.oncomplete = () => {
            database.close();
            resolve(request.result);
          };
        };
      }),
    { store, key },
  );
}

function stateBytes(state: ProductState) {
  return JSON.stringify(state);
}

function jsonNormalized(value: unknown): unknown {
  const serialized = JSON.stringify(value);
  return serialized === undefined ? undefined : (JSON.parse(serialized) as unknown);
}

function profileValues(state: ProductState) {
  return Object.fromEntries(state.profile.map((entry) => [entry.key, entry.value]));
}

function expectCurrentRuntimeMeta(state: ProductState, catalogVersion: string) {
  expect(Object.fromEntries(state.meta.map((entry) => [entry.key, entry.value]))).toEqual({
    catalogVersion,
    schemaVersion: 3,
  });
}

function expectEmptyDataStores(state: ProductState) {
  expect({
    userWorks: state.userWorks,
    externalWorks: state.externalWorks,
    profile: state.profile,
    onboardingDraft: state.onboardingDraft,
    recommendationCache: state.recommendationCache,
    providerCache: state.providerCache,
  }).toEqual({
    userWorks: [],
    externalWorks: [],
    profile: [],
    onboardingDraft: [],
    recommendationCache: [],
    providerCache: [],
  });
}

async function downloadExport(page: Page) {
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "エクスポート", exact: true }).click();
  const download = await downloadPromise;
  expect(await download.failure()).toBeNull();
  expect(download.suggestedFilename()).toMatch(/^konocomics-export-\d{8}\.json$/u);
  const path = await download.path();
  if (path === null) throw new Error("The export download did not produce a local file");
  const buffer = await readFile(path);
  const file = JSON.parse(buffer.toString("utf8")) as DownloadedExportFile;
  return { buffer, file, filename: download.suggestedFilename() };
}

async function selectImportFile(page: Page, filename: string, buffer: Buffer) {
  await page.locator('input[type="file"]').setInputFiles({
    name: filename,
    mimeType: "application/json",
    buffer,
  });
}

async function confirmImport(page: Page) {
  const preview = page.locator('[data-import-state="ready"]');
  await expect(preview).toBeVisible();
  await preview.getByRole("button", { name: "置き換える内容を確認" }).click();
  const dialog = page.getByRole("dialog", { name: "現在のデータを置き換えますか？" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "現在のデータをすべて置き換える", exact: true }).click();
  await expect(
    page.getByText("データを復元しました。おすすめは次に開いたときに再計算されます。", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('input[type="file"]')).toBeFocused();
}

async function deleteAllDataThroughSettings(page: Page) {
  await page.getByRole("button", { name: "すべて削除", exact: true }).click();
  const dialog = page.getByRole("alertdialog", { name: "すべてのデータを削除しますか？" });
  await expect(dialog).toBeVisible();
  const submit = dialog.getByRole("button", { name: "削除する", exact: true });
  await expect(submit).toBeDisabled();
  await dialog.getByRole("textbox", { name: "確認のため「削除」と入力してください" }).fill("削除");
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page).toHaveURL(/\/$/u);
  await expect(page.locator('main[data-landing-state="introduction"]')).toBeVisible();
}

async function openSettingsFromLanding(page: Page) {
  const settingsLink = page
    .getByRole("contentinfo")
    .getByRole("link", { name: "設定", exact: true });
  await expect(settingsLink).toHaveAttribute("href", "/settings");
  await settingsLink.click();
  await expect(page).toHaveURL(/\/settings$/u);
  await expect(page.getByRole("heading", { level: 1, name: "設定" })).toBeVisible();
}

async function putRawExternalWork(page: Page, record: StoredExternalWork): Promise<void> {
  await page.evaluate(async (value) => {
    const requestResult = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const database = await requestResult(indexedDB.open("konocomics"));
    const transaction = database.transaction("externalWorks", "readwrite");
    const completion = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    await requestResult(transaction.objectStore("externalWorks").put(value));
    await completion;
    database.close();
  }, record);
}

async function openLibrarySearch(page: Page, query: string) {
  await page.getByRole("button", { name: "作品を追加" }).first().click();
  const dialog = page.getByRole("dialog", { name: "作品を追加" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("searchbox", { name: "タイトル・作者名で検索" }).fill(query);
  return dialog;
}

async function activeControl(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) return null;
    return {
      ariaLabel: element.getAttribute("aria-label") ?? "",
      ariaPressed: element.getAttribute("aria-pressed"),
      checked: element instanceof HTMLInputElement ? element.checked : null,
      disabled: element.matches(":disabled"),
      labelText:
        element instanceof HTMLInputElement
          ? [...(element.labels ?? [])]
              .map((label) => label.textContent?.trim().replace(/\s+/gu, " ") ?? "")
              .join(" ")
          : (element.closest("label")?.textContent?.trim().replace(/\s+/gu, " ") ?? ""),
      role: element.getAttribute("role") ?? element.tagName.toLowerCase(),
      text: element.textContent?.trim().replace(/\s+/gu, " ") ?? "",
    };
  });
}

async function tabUntil(
  page: Page,
  label: RegExp,
  maximumTabs = 120,
  key: "Tab" | "Shift+Tab" = "Tab",
) {
  for (let index = 0; index < maximumTabs; index += 1) {
    await page.keyboard.press(key);
    const active = await activeControl(page);
    if (active !== null && label.test(`${active.ariaLabel} ${active.labelText} ${active.text}`)) {
      return active;
    }
  }
  throw new Error(`Keyboard target was not reached: ${String(label)}`);
}

async function selectFreshShelfWorks(page: Page, count: number) {
  let selected = 0;
  for (let attempts = 0; selected < count && attempts < 30; attempts += 1) {
    const active = await activeControl(page);
    expect(active?.role).toBe("button");
    expect(active?.ariaLabel).toMatch(/好きに追加|選択を解除/u);
    if (active?.ariaPressed !== "true") {
      await page.keyboard.press("Enter");
      await expect(page.locator(":focus")).toHaveAttribute("aria-pressed", "true");
      selected += 1;
    }
    await page.keyboard.press("ArrowRight");
  }
  expect(selected).toBe(count);
}

type KeyboardOnboardingObservations = Readonly<{
  alreadyOnOnboarding?: boolean;
  afterInitialNavigation?: (page: Page) => Promise<void>;
  beforeStepTwo?: (page: Page) => Promise<void>;
  afterStepTwo?: (page: Page) => Promise<void>;
  afterTasteNavigation?: (page: Page) => Promise<void>;
}>;

async function completeKeyboardOnboarding(
  page: Page,
  observations: KeyboardOnboardingObservations = {},
) {
  if (observations.alreadyOnOnboarding !== true) {
    await page.goto("/onboarding");
  } else {
    await expect(page).toHaveURL(/\/onboarding$/u);
  }
  await observations.afterInitialNavigation?.(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "あなたの Manga DNA を作りましょう" }),
  ).toBeFocused();

  await page.keyboard.press("Tab");
  const positiveSearch = page.getByRole("searchbox", { name: "好きなマンガを検索" });
  await expect(positiveSearch).toBeFocused();
  await page.keyboard.type("鋼の錬金術師");
  const searchResults = page.locator(".work-search-grid");
  await expect(searchResults).toBeVisible();
  const fullmetalSelection = searchResults.getByRole("button", {
    name: "鋼の錬金術師 — 好きに追加",
  });
  await expect(fullmetalSelection).toBeVisible();
  await tabUntil(page, /鋼の錬金術師 — 好きに追加/u, 20);
  await expect(fullmetalSelection).toBeFocused();
  await page.keyboard.press("Enter");
  const fullmetalSelected = searchResults.getByRole("button", {
    name: "鋼の錬金術師 — 選択を解除",
  });
  await expect(fullmetalSelected).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  const favoriteButton = page.getByRole("button", {
    name: "鋼の錬金術師 — 大好きにする",
  });
  await expect(favoriteButton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "鋼の錬金術師 — 好きに戻す" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await tabUntil(page, /^\s*好きなマンガを検索\s*$/u, 20, "Shift+Tab");
  await expect(positiveSearch).toBeFocused();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  await expect(searchResults).toBeHidden();
  await tabUntil(page, /好きに追加|選択を解除/u, 20);
  await selectFreshShelfWorks(page, 3);
  await expect
    .poll(async () => (await readProductState(page)).onboardingDraft[0]?.positiveEntries.length)
    .toBe(4);

  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "あなたの Manga DNA を作りましょう" }),
  ).toBeFocused();
  await expect
    .poll(async () => {
      const entries = (await readProductState(page)).onboardingDraft[0]?.positiveEntries ?? [];
      return {
        count: entries.length,
        favorites: entries.filter((entry) => entry.reaction === "favorite").length,
      };
    })
    .toEqual({ count: 4, favorites: 1 });

  await tabUntil(page, /^\s*好きなマンガを検索\s*$/u, 20);
  await expect(page.getByRole("searchbox", { name: "好きなマンガを検索" })).toBeFocused();
  await tabUntil(page, /好きに追加|選択を解除/u, 20);
  await selectFreshShelfWorks(page, 4);
  await expect
    .poll(async () => (await readProductState(page)).onboardingDraft[0]?.positiveEntries.length)
    .toBe(8);

  await observations.beforeStepTwo?.(page);
  await positiveSearch.fill("MONSTER");
  await expect(page).toHaveURL(/q=MONSTER/u);
  // Each chosen work already starts as 「読んだ」; no reading-state step stands before Step 2.
  await expect
    .poll(async () => {
      const entries = (await readProductState(page)).onboardingDraft[0]?.positiveEntries ?? [];
      return entries.length === 8 && entries.every((entry) => entry.readingState === "completed");
    })
    .toBe(true);
  const next = await tabUntil(page, /^\s*合わなかった作品へ進む\s*$/u);
  expect(next.disabled).toBe(false);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "合わなかった・途中でやめたマンガはありますか？",
    }),
  ).toBeFocused();
  await observations.afterStepTwo?.(page);

  await page.keyboard.press("Tab");
  const negativeSearch = page.getByRole("searchbox", { name: "合わなかったマンガを検索" });
  await expect(negativeSearch).toBeFocused();
  await expect(negativeSearch).toHaveValue("");
  await expect(page).not.toHaveURL(/[?&]q=/u);
  await page.keyboard.type("MONSTER");
  const candidateGroup = page.getByRole("radiogroup", { name: "MONSTER — この作品について" });
  await expect(candidateGroup).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(candidateGroup.getByRole("radio", { name: "合わなかった" })).toBeFocused();
  await page.keyboard.press("Space");
  const selectedGroup = page.getByRole("radiogroup", { name: "MONSTER — この作品について" });
  const selectedDisposition = selectedGroup.getByRole("radio", { name: "合わなかった" });
  await expect(selectedDisposition).toBeChecked();
  await expect(selectedDisposition).toBeFocused();
  await page.keyboard.press("Tab");
  const reason = page.getByRole("checkbox", { name: "展開が遅い" });
  await expect(reason).toBeFocused();
  await page.keyboard.press("Space");
  await expect(reason).toBeChecked();
  await tabUntil(page, /^\s*好みを見る\s*$/u, 40);
  await page.keyboard.press("Enter");

  await observations.afterTasteNavigation?.(page);

  await expect(page.getByRole("heading", { level: 1, name: "あなたの Manga DNA" })).toBeVisible();
  await expect
    .poll(async () => {
      const state = await readProductState(page);
      return {
        draftCount: state.onboardingDraft.length,
        favoriteCount: state.userWorks.filter((record) => record.reaction === "favorite").length,
        monster: state.userWorks.find((record) => record.workId === "monster"),
        workCount: state.userWorks.length,
      };
    })
    .toEqual({
      draftCount: 0,
      favoriteCount: 1,
      monster: expect.objectContaining({
        readingState: "completed",
        reaction: "disliked",
        negativeReasons: ["tooSlow"],
      }),
      workCount: 9,
    });

  const recommendationsLink = page.getByRole("link", { name: "おすすめを見る" });
  await expect(recommendationsLink).toBeVisible({ timeout: 10_000 });
  await tabUntil(page, /^\s*おすすめを見る\s*$/u);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/recommendations$/u);
  await expect(page.getByRole("heading", { level: 1, name: "あなたへのおすすめ" })).toBeVisible();
  await expect(
    page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
  ).toHaveCount(10);
}

async function recommendationIds(page: Page) {
  return page
    .locator("li[data-recommendation-work-id]:not([data-carousel-clone])")
    .evaluateAll((elements) =>
      elements
        .map((element) => element.getAttribute("data-recommendation-work-id"))
        .filter((workId): workId is string => workId !== null),
    );
}

async function openRecommendationDetail(page: Page, workId: string) {
  const item = page.locator(`li[data-recommendation-work-id='${workId}']`);
  await item.getByRole("link", { name: /作品詳細を見る$/u }).click();
  await expect(page).toHaveURL(new RegExp(`/works/${workId}$`, "u"));
}

type LateFactorProbe = {
  firstRow: HTMLElement;
  secondRow: HTMLElement;
  enteredAt: number | null;
  /** Each row's own viewport entry, so scrolling between the two rows is not counted. */
  firstEnteredAt: number | null;
  secondEnteredAt: number | null;
  firstChangedAt: number | null;
  secondChangedAt: number | null;
};

async function verifyLateViewportFactorReveal(page: Page) {
  const factorDisclosure = page.getByRole("button", { name: "トーン・関係の詳細設定" });
  await expect(factorDisclosure).toHaveAttribute("aria-expanded", "false");
  await factorDisclosure.click();
  await expect(factorDisclosure).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("[data-reveal-ready='true']").first()).toBeAttached({
    timeout: 3_000,
  });
  const setup = await page.evaluate(() => {
    const scaleX = (row: HTMLElement) => {
      const element = row.querySelector<HTMLElement>(".taste-factor-bar__fill");
      if (element === null) return 0;
      const transform = getComputedStyle(element).transform;
      return transform === "none" ? 1 : new DOMMatrixReadOnly(transform).a;
    };
    const visibleRatio = (element: HTMLElement | null) => {
      if (element === null) return 0;
      const rect = element.getBoundingClientRect();
      const visibleHeight = Math.max(
        0,
        Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0),
      );
      return rect.height === 0 ? 0 : visibleHeight / rect.height;
    };
    const candidates = [...document.querySelectorAll<HTMLElement>(".taste-factor-group")]
      .flatMap((group) => {
        const rows = [...group.querySelectorAll<HTMLElement>(".taste-factor-row")];
        return rows.slice(0, -1).flatMap((firstRow, index) => {
          const secondRow = rows[index + 1];
          if (secondRow === undefined) return [];
          const firstValue = Number(
            firstRow.querySelector<HTMLElement>("[role='meter']")?.getAttribute("aria-valuenow"),
          );
          const secondValue = Number(
            secondRow.querySelector<HTMLElement>("[role='meter']")?.getAttribute("aria-valuenow"),
          );
          const firstFill = firstRow.querySelector<HTMLElement>("[data-reveal-ready='true']");
          const secondFill = secondRow.querySelector<HTMLElement>("[data-reveal-ready='true']");
          if (
            firstFill === null ||
            secondFill === null ||
            firstValue <= 0.04 ||
            secondValue <= 0.04
          ) {
            return [];
          }
          return [{ firstRow, secondRow }];
        });
      })
      .filter(({ firstRow }) => firstRow.getBoundingClientRect().top > window.innerHeight + 16)
      .sort(
        (left, right) =>
          left.firstRow.getBoundingClientRect().top - right.firstRow.getBoundingClientRect().top,
      );
    const selected = candidates[0];
    if (selected === undefined) return { found: false, firstScale: null, secondScale: null };

    const probe: LateFactorProbe = {
      ...selected,
      enteredAt: null,
      firstEnteredAt: null,
      secondEnteredAt: null,
      firstChangedAt: null,
      secondChangedAt: null,
    };
    (
      window as typeof window & { __konocomicsLateFactorProbe?: LateFactorProbe }
    ).__konocomicsLateFactorProbe = probe;

    // Each row's own entry is observed the way the bar's in-view trigger observes it (an
    // IntersectionObserver at 40% that starts on the first intersecting entry), so the entry time
    // is when that bar's reveal delay starts, not when a sampled frame happened to notice it.
    const firstTrack = probe.firstRow.querySelector(".taste-factor-bar__track");
    const secondTrack = probe.secondRow.querySelector(".taste-factor-bar__track");
    const entryObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (entry.target === firstTrack && probe.firstEnteredAt === null) {
            probe.firstEnteredAt = entry.time;
          }
          if (entry.target === secondTrack && probe.secondEnteredAt === null) {
            probe.secondEnteredAt = entry.time;
          }
        }
        if (probe.firstEnteredAt !== null && probe.secondEnteredAt !== null) {
          entryObserver.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    if (firstTrack !== null) entryObserver.observe(firstTrack);
    if (secondTrack !== null) entryObserver.observe(secondTrack);

    const sample = (now: number) => {
      if (
        probe.enteredAt === null &&
        visibleRatio(probe.firstRow.querySelector<HTMLElement>(".taste-factor-bar__track")) >=
          0.4 &&
        visibleRatio(probe.secondRow.querySelector<HTMLElement>(".taste-factor-bar__track")) >= 0.4
      ) {
        probe.enteredAt = now;
      }
      if (
        probe.firstEnteredAt !== null &&
        probe.firstChangedAt === null &&
        scaleX(probe.firstRow) > 0.01
      ) {
        probe.firstChangedAt = now;
      }
      if (
        probe.secondEnteredAt !== null &&
        probe.secondChangedAt === null &&
        scaleX(probe.secondRow) > 0.01
      ) {
        probe.secondChangedAt = now;
      }
      if (probe.firstChangedAt === null || probe.secondChangedAt === null) {
        requestAnimationFrame(sample);
      }
    };
    requestAnimationFrame(sample);
    return {
      found: true,
      firstScale: scaleX(selected.firstRow),
      secondScale: scaleX(selected.secondRow),
    };
  });

  expect(setup).toEqual({ found: true, firstScale: 0, secondScale: 0 });
  let reachedLatePair = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    reachedLatePair = await page.evaluate(() => {
      const probe = (window as typeof window & { __konocomicsLateFactorProbe?: LateFactorProbe })
        .__konocomicsLateFactorProbe;
      if (probe === undefined) return false;
      const visibleRatio = (element: HTMLElement | null) => {
        if (element === null) return 0;
        const rect = element.getBoundingClientRect();
        const visibleHeight = Math.max(
          0,
          Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0),
        );
        return rect.height === 0 ? 0 : visibleHeight / rect.height;
      };
      return (
        visibleRatio(probe.firstRow.querySelector<HTMLElement>(".taste-factor-bar__track")) >=
          0.4 &&
        visibleRatio(probe.secondRow.querySelector<HTMLElement>(".taste-factor-bar__track")) >= 0.4
      );
    });
    if (reachedLatePair) break;
    await page.mouse.wheel(0, 240);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        }),
    );
  }
  expect(reachedLatePair).toBe(true);

  await expect
    .poll(() =>
      page.evaluate(() => {
        const probe = (window as typeof window & { __konocomicsLateFactorProbe?: LateFactorProbe })
          .__konocomicsLateFactorProbe;
        return probe?.firstChangedAt !== null && probe?.secondChangedAt !== null;
      }),
    )
    .toBe(true);
  const timing = await page.evaluate(() => {
    const probe = (window as typeof window & { __konocomicsLateFactorProbe?: LateFactorProbe })
      .__konocomicsLateFactorProbe;
    if (
      probe?.enteredAt === null ||
      probe?.enteredAt === undefined ||
      probe.firstEnteredAt === null ||
      probe.secondEnteredAt === null ||
      probe.firstChangedAt === null ||
      probe.secondChangedAt === null
    ) {
      return null;
    }
    return {
      firstAfterViewportMs: probe.firstChangedAt - probe.enteredAt,
      // Each row starts from its own viewport entry, so the in-section stagger is the difference
      // of the two waits; the scroll time between the rows' entries is not part of it.
      localStaggerMs:
        probe.secondChangedAt -
        probe.secondEnteredAt -
        (probe.firstChangedAt - probe.firstEnteredAt),
    };
  });
  expect(timing).not.toBeNull();
  expect(timing?.firstAfterViewportMs).toBeLessThan(600);
  expect(timing?.localStaggerMs).toBeGreaterThanOrEqual(20);
  expect(timing?.localStaggerMs).toBeLessThan(200);

  await expect
    .poll(() =>
      page.evaluate(() => {
        const probe = (window as typeof window & { __konocomicsLateFactorProbe?: LateFactorProbe })
          .__konocomicsLateFactorProbe;
        return (
          probe !== undefined &&
          probe.firstRow.querySelector(".taste-factor-bar__fill--reveal") === null &&
          probe.secondRow.querySelector(".taste-factor-bar__fill--reveal") === null
        );
      }),
    )
    .toBe(true);
  await page.mouse.wheel(0, -10_000);
  await page.mouse.wheel(0, 10_000);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  expect(
    await page.evaluate(() => {
      const probe = (window as typeof window & { __konocomicsLateFactorProbe?: LateFactorProbe })
        .__konocomicsLateFactorProbe;
      return (
        probe !== undefined &&
        probe.firstRow.querySelector(".taste-factor-bar__fill--reveal") === null &&
        probe.secondRow.querySelector(".taste-factor-bar__fill--reveal") === null
      );
    }),
  ).toBe(true);
  await factorDisclosure.dispatchEvent("click");
  await expect(factorDisclosure).toHaveAttribute("aria-expanded", "false");
  await expect(page).toHaveURL(/\/taste$/u);
}

test.describe("Slice 7 recommendation journeys", () => {
  test("core journey keeps grounded recommendations stable across reload", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const itemRequests: Array<{ isbn: string; workId: string }> = [];
    const fatalRuntimeMessages: string[] = [];
    const pageEntryObservations: Array<{ owner: "onboarding" | "taste"; pathname: string }> = [];
    let firstResponseReleased = false;
    let laterRequestStartedBeforeFirstResponse = false;
    let tastePageEntryArmed = false;
    let onboardingReductionStarted = false;
    let tasteReductionStarted = false;
    let onboardingEntriesBeforeStepTwo = 0;
    let resolveFirstResponse!: () => void;
    let resolveOnboardingReduction!: () => void;
    let rejectOnboardingReduction!: (reason?: unknown) => void;
    let resolveTasteReduction!: () => void;
    let rejectTasteReduction!: (reason?: unknown) => void;
    const firstResponseGate = new Promise<void>((resolve) => {
      resolveFirstResponse = resolve;
    });
    const onboardingReduction = new Promise<void>((resolve, reject) => {
      resolveOnboardingReduction = resolve;
      rejectOnboardingReduction = reject;
    });
    const tasteReduction = new Promise<void>((resolve, reject) => {
      resolveTasteReduction = resolve;
      rejectTasteReduction = reject;
    });

    const recordFatalRuntimeMessage = (message: string) => {
      if (/hydration|indexeddb.*(?:server|window)|window is not defined/iu.test(message)) {
        fatalRuntimeMessages.push(message);
      }
    };
    page.on("pageerror", (error) => recordFatalRuntimeMessage(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") recordFatalRuntimeMessage(message.text());
    });

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.exposeFunction(
      "__recordKonocomicsPageEntryB",
      (pathname: string, owner: "onboarding" | "taste") => {
        pageEntryObservations.push({ owner, pathname });
        if (owner === "onboarding" && !onboardingReductionStarted) {
          onboardingReductionStarted = true;
          void page
            .emulateMedia({ reducedMotion: "reduce" })
            .then(resolveOnboardingReduction, rejectOnboardingReduction);
        }
        if (owner === "taste" && tastePageEntryArmed && !tasteReductionStarted) {
          tasteReductionStarted = true;
          void page
            .emulateMedia({ reducedMotion: "reduce" })
            .then(resolveTasteReduction, rejectTasteReduction);
        }
      },
    );
    await page.addInitScript(() => {
      const seen = new WeakSet<Element>();
      const inspect = () => {
        const reporter = (
          window as typeof window & {
            __recordKonocomicsPageEntryB?: (
              pathname: string,
              owner: "onboarding" | "taste",
            ) => Promise<void>;
          }
        ).__recordKonocomicsPageEntryB;
        if (reporter === undefined) return;
        document
          .querySelectorAll<HTMLElement>(
            "main[data-page-entry-b='active'], main.taste-page.page-entry-b",
          )
          .forEach((element) => {
            if (seen.has(element)) return;
            seen.add(element);
            const owner = element.matches("[data-page-entry-b='active']") ? "onboarding" : "taste";
            void reporter(window.location.pathname, owner);
          });
      };
      new MutationObserver(inspect).observe(document, {
        attributeFilter: ["class", "data-page-entry-b"],
        attributes: true,
        childList: true,
        subtree: true,
      });
      inspect();
    });

    await page.context().route(/\/api\/rakuten\/item(?:\?|$)/u, async (route) => {
      const requestUrl = new URL(route.request().url());
      const isbn = requestUrl.searchParams.get("isbn");
      const workId = isbn === null ? undefined : representativeWorkByIsbn.get(isbn);
      if (isbn === null || workId === undefined) {
        await route.fulfill({
          body: JSON.stringify({ error: "invalid_request" }),
          contentType: "application/json",
          status: 400,
        });
        return;
      }

      if (itemRequests.length > 0 && !firstResponseReleased) {
        laterRequestStartedBeforeFirstResponse = true;
      }
      itemRequests.push({ isbn, workId });
      if (itemRequests.length === 1) await firstResponseGate;

      const work = catalogWorkById.get(workId);
      if (work === undefined) throw new Error(`Missing Catalog work for provider ISBN: ${isbn}`);
      await route.fulfill({
        body: JSON.stringify({
          listing: {
            title: `${work.title} 1`,
            itemCaption: `${work.title}の紹介文です。作品の物語と登場人物について紹介します。`,
            author: work.creators.join("・"),
            publisherName: work.publisher ?? "E2E 出版社",
            isbn,
            itemPrice: 770,
            itemUrl: `https://books.rakuten.co.jp/rb/e2e-recommendation-${isbn}/`,
            imageUrl: `https://thumbnail.image.rakuten.co.jp/e2e-recommendation-${isbn}.jpg`,
            availability: 1,
            reviewAverage: 4.5,
            reviewCount: 12,
          },
        }),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("https://thumbnail.image.rakuten.co.jp/**", async (route) => {
      await route.fulfill({
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="430"></svg>',
        contentType: "image/svg+xml",
        status: 200,
      });
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    const landingLogo = page.locator(".landing-logo-reveal");
    const landingCta = page.getByRole("link", { name: "好きなマンガから始める" }).first();
    await expect(landingLogo).toHaveAttribute("data-motion", "signature-a");
    await expect(landingCta).toBeVisible();
    await expect(landingCta).toHaveAttribute("href", "/onboarding");
    expect(await page.evaluate(() => sessionStorage.getItem("logoRevealed"))).toBe("1");
    await landingCta.focus();
    await expect(landingCta).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(landingLogo).toHaveAttribute("data-motion", "static");
    await expect(landingLogo).toHaveAttribute("data-phase", "complete");
    await expect(landingCta).toBeFocused();

    // Only the example cover is above the fold; Top 10 covers request as they scroll into view.
    await page.getByRole("list", { name: "最初におすすめしたい Top 10" }).scrollIntoViewIfNeeded();
    await expect.poll(() => itemRequests.length).toBeGreaterThan(1);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    expect(laterRequestStartedBeforeFirstResponse).toBe(true);
    firstResponseReleased = true;
    resolveFirstResponse();
    await page.waitForLoadState("networkidle");

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(landingLogo).toHaveAttribute("data-motion", "static");
    await expect(landingLogo).toHaveAttribute("data-phase", "complete");
    await expect(landingCta).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("logoRevealed"))).toBe("1");

    const browser = page.context().browser();
    if (browser === null) throw new Error("Reduced-motion page requires a browser context");
    const reducedContext = await browser.newContext();
    try {
      const reducedPage = await reducedContext.newPage();
      await reducedPage.emulateMedia({ reducedMotion: "reduce" });
      await reducedPage.goto(new URL("/", page.url()).toString(), {
        waitUntil: "domcontentloaded",
      });
      const reducedLogo = reducedPage.locator(".landing-logo-reveal");
      await expect(reducedLogo).toHaveAttribute("data-motion", "static");
      await expect(reducedLogo).toHaveAttribute("data-phase", "complete");
      expect(await reducedPage.evaluate(() => sessionStorage.getItem("logoRevealed"))).toBe("1");
      const reducedCta = reducedPage.getByRole("link", { name: "好きなマンガから始める" }).first();
      await expect(reducedCta).toBeVisible();
      await reducedCta.click();
      await expect(reducedPage).toHaveURL(/\/onboarding$/u);
      await expect(
        reducedPage.getByRole("heading", {
          level: 1,
          name: "あなたの Manga DNA を作りましょう",
        }),
      ).toBeVisible();
      await expect(reducedPage.locator("main[data-page-entry-b='active']")).toHaveCount(0);
    } finally {
      await reducedContext.close();
    }

    await landingCta.click();
    await expect(page).toHaveURL(/\/onboarding$/u);

    let dnaRevealMarker: string | null = null;
    await completeKeyboardOnboarding(page, {
      alreadyOnOnboarding: true,
      afterInitialNavigation: async (journeyPage) => {
        await expect
          .poll(
            () =>
              pageEntryObservations.filter(
                (observation) =>
                  observation.owner === "onboarding" && observation.pathname === "/onboarding",
              ).length,
          )
          .toBe(1);
        await onboardingReduction;
        await expect(journeyPage.locator("main.onboarding-page")).not.toHaveAttribute(
          "data-page-entry-b",
          "active",
        );
        await journeyPage.emulateMedia({ reducedMotion: "no-preference" });
        await journeyPage.evaluate(
          () =>
            new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            }),
        );
        await expect(journeyPage.locator("main.onboarding-page")).not.toHaveAttribute(
          "data-page-entry-b",
          "active",
        );
      },
      beforeStepTwo: async () => {
        await expect
          .poll(
            () =>
              pageEntryObservations.filter((observation) => observation.owner === "onboarding")
                .length,
          )
          .toBeGreaterThan(0);
        onboardingEntriesBeforeStepTwo = pageEntryObservations.filter(
          (observation) => observation.owner === "onboarding",
        ).length;
      },
      afterStepTwo: async (journeyPage) => {
        await expect(journeyPage.locator("main.onboarding-page")).not.toHaveAttribute(
          "data-page-entry-b",
          "active",
        );
        await journeyPage.evaluate(
          () =>
            new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            }),
        );
        expect(
          pageEntryObservations.filter((observation) => observation.owner === "onboarding"),
        ).toHaveLength(onboardingEntriesBeforeStepTwo);
      },
      afterTasteNavigation: async (journeyPage) => {
        await expect(journeyPage).toHaveURL(/\/taste$/u);
        await expect(
          journeyPage.getByRole("heading", { level: 1, name: "あなたの Manga DNA" }),
        ).toBeVisible();
        const tasteMain = journeyPage.locator("main.taste-page");
        await expect(tasteMain).toHaveClass(/taste-page--with-action/u);
        await expect(tasteMain).not.toHaveClass(/page-entry-b/u);
        expect(
          pageEntryObservations.filter((observation) => observation.owner === "taste"),
        ).toHaveLength(0);
        await expect(journeyPage.getByRole("link", { name: "おすすめを見る" })).toBeVisible();
        await expect(journeyPage.locator(".taste-dna-emblem")).toBeVisible();
        expect(await journeyPage.locator(".taste-factor-group").count()).toBeGreaterThan(0);
        // Closed categories do not mount their meters until the user opens one.
        await expect(journeyPage.locator(".taste-factor-row")).toHaveCount(0);
        dnaRevealMarker = await journeyPage.evaluate(() =>
          sessionStorage.getItem("konocomics:manga-dna-reveal:v1"),
        );
        expect(dnaRevealMarker).toBeTruthy();
        await verifyLateViewportFactorReveal(journeyPage);
      },
    });

    const cards = page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])");
    const firstReason = cards.first().locator("[data-contribution-summary]");
    const summary = JSON.parse(
      (await firstReason.getAttribute("data-contribution-summary")) ?? "null",
    ) as {
      text?: string;
    };
    expect(summary.text).toBe((await firstReason.textContent())?.trim());
    const initialIds = await recommendationIds(page);
    const initialHash = await page
      .locator("main[data-recommendation-input-hash]")
      .getAttribute("data-recommendation-input-hash");

    for (let index = 0; index < initialIds.length; index += 1) {
      const card = cards.nth(index);
      const cover = card.getByRole("img");
      await cover.scrollIntoViewIfNeeded();
      await expect
        .poll(() => itemRequests.some((request) => request.workId === initialIds[index]), {
          timeout: 45_000,
        })
        .toBe(true);
      await expect(cover).toBeVisible();
      await expect(cover).toHaveAttribute("data-loaded", "true", { timeout: 60_000 });
      await expect(cover).toHaveAttribute("loading", index === 0 ? "eager" : "lazy");
      await expect(cover).toHaveAttribute("fetchpriority", index === 0 ? "high" : "auto");
      await expect(cover).toHaveAttribute("decoding", "async");
    }
    const requestedWorkIds = itemRequests.map((request) => request.workId);
    expect(initialIds.every((workId) => requestedWorkIds.includes(workId))).toBe(true);

    await page.goBack();
    await expect(page).toHaveURL(/\/taste$/u);
    await expect(page.getByRole("heading", { level: 1, name: "あなたの Manga DNA" })).toBeVisible();
    expect(page.url()).not.toContain("reveal=1");
    expect(
      await page.evaluate(() => sessionStorage.getItem("konocomics:manga-dna-reveal:v1")),
    ).toBe(dnaRevealMarker);
    expect(
      await page.evaluate(() => {
        const probe = (window as typeof window & { __konocomicsLateFactorProbe?: LateFactorProbe })
          .__konocomicsLateFactorProbe;
        return (
          probe === undefined ||
          (probe.firstRow.querySelector(".taste-factor-bar__fill--reveal") === null &&
            probe.secondRow.querySelector(".taste-factor-bar__fill--reveal") === null)
        );
      }),
    ).toBe(true);

    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    const tasteEntriesBeforeReload = pageEntryObservations.filter(
      (observation) => observation.owner === "taste" && observation.pathname === "/taste",
    ).length;
    tastePageEntryArmed = true;
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect
      .poll(
        () =>
          pageEntryObservations.filter(
            (observation) => observation.owner === "taste" && observation.pathname === "/taste",
          ).length,
      )
      .toBe(tasteEntriesBeforeReload + 1);
    await tasteReduction;
    const reloadedTaste = page.locator("main.taste-page");
    await expect(reloadedTaste).not.toHaveClass(/taste-page--with-action/u);
    await expect(reloadedTaste).not.toHaveClass(/page-entry-b/u);
    await expect(page.locator("[data-reveal-ready]")).toHaveCount(0);
    expect(
      await page.evaluate(() => sessionStorage.getItem("konocomics:manga-dna-reveal:v1")),
    ).toBe(dnaRevealMarker);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    await expect(reloadedTaste).not.toHaveClass(/page-entry-b/u);
    expect(
      pageEntryObservations.filter(
        (observation) => observation.owner === "taste" && observation.pathname === "/taste",
      ),
    ).toHaveLength(tasteEntriesBeforeReload + 1);
    await page.getByRole("link", { name: "おすすめ", exact: true }).first().press("Enter");
    await expect(page).toHaveURL(/\/recommendations$/u);
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);
    expect(await recommendationIds(page)).toEqual(initialIds);

    await page.reload();
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);
    expect(await recommendationIds(page)).toEqual(initialIds);

    if (testInfo.project.name === "chromium") {
      const firstItem = page
        .getByRole("list", { name: "あなたのために選んだ10作品" })
        .locator("li[data-recommendation-work-id]:not([data-carousel-clone])")
        .first();
      const firstCard = firstItem.locator("article");
      const firstCardLink = firstItem.getByRole("link", { name: /作品詳細を見る$/u });
      const secondCard = page
        .getByRole("list", { name: "あなたのために選んだ10作品" })
        .locator("li[data-recommendation-work-id]:not([data-carousel-clone])")
        .nth(1)
        .locator("article");
      const secondCardLink = secondCard.getByRole("link", { name: /作品詳細を見る$/u });
      await expect(firstCardLink).toBeVisible();
      await firstCardLink.focus();
      await expect(firstCardLink).toBeFocused();
      await secondCardLink.focus();
      await expect(secondCardLink).toBeFocused();
      await expect(firstCard.locator("[data-recommendation-evidence-summary]")).toBeVisible();
      await expect(firstCard.locator("[data-recommendation-backdrop]")).toHaveCount(0);
      await expect(firstCard.getByRole("img")).toHaveCount(1);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
    }

    const previewWorkId = initialIds[0];
    expect(previewWorkId).toBeTruthy();
    const previewItem = page.locator(
      `li[data-recommendation-work-id='${previewWorkId}']:not([data-carousel-clone])`,
    );
    const previewOpener = previewItem.getByRole("button", { name: /クイック表示/u });
    const previewTitle = (
      await previewItem.getByRole("heading", { level: 3 }).textContent()
    )?.trim();
    expect(previewTitle).toBeTruthy();
    const previewDialog = page.getByRole("dialog", { name: previewTitle });

    // With a fine pointer the stage card shows its actions only on hover or focus-within, so reach
    // the opener through its own card as a keyboard user does; pointer position and scrolling
    // then cannot hide it before it is focused.
    await previewItem.getByRole("link", { name: /作品詳細を見る$/u }).focus();
    await previewOpener.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, 200));
    await previewOpener.focus();
    await expect(previewOpener).toBeFocused();
    const scrollYBeforePreview = await page.evaluate(() => window.scrollY);
    expect(scrollYBeforePreview).toBeGreaterThan(0);
    // Activate the focused opener without Playwright's click auto-scrolling before activation.
    await previewOpener.press("Enter");
    expect(new URL(page.url()).searchParams.get("preview")).toBe(previewWorkId);
    await expect(previewDialog).toBeVisible();
    await expect(
      previewDialog.getByRole("heading", { name: previewTitle, exact: true }),
    ).toBeFocused();
    await expect
      .poll(async () =>
        Math.abs((await page.evaluate(() => window.scrollY)) - scrollYBeforePreview),
      )
      .toBeLessThanOrEqual(1);

    if (testInfo.project.name === "mobile-chromium") {
      const originalViewport = page.viewportSize()!;
      const readingBody = previewDialog
        .getByRole("heading", { name: "おすすめ理由" })
        .locator("../..");
      for (const viewport of [originalViewport, { width: 320, height: 480 }]) {
        await page.setViewportSize(viewport);
        await expect.poll(() => readingBody.evaluate((body) => body.scrollTop)).toBe(0);
        const layout = await previewDialog.evaluate((dialog) => {
          const rect = dialog.getBoundingClientRect();
          const title = dialog.querySelector("h2")!.getBoundingClientRect();
          const cover = dialog.querySelector(".cover-image")!.getBoundingClientRect();
          const body = dialog.querySelector("section")!.parentElement!;
          const close = dialog.querySelector<HTMLButtonElement>('button[aria-label="閉じる"]')!;
          const closeRect = close.getBoundingClientRect();
          return {
            dialog: rect.toJSON(),
            body: body.getBoundingClientRect().toJSON(),
            bodyClient: body.clientHeight,
            bodyScroll: body.scrollHeight,
            horizontalOverflow: dialog.scrollWidth > dialog.clientWidth,
            coverBottom: cover.bottom,
            titleRight: title.right,
            close: closeRect.toJSON(),
            buttons: [...dialog.querySelectorAll("button")].map((button) =>
              button.getBoundingClientRect().toJSON(),
            ),
          };
        });
        expect(layout.dialog.x).toBeGreaterThanOrEqual(0);
        expect(layout.dialog.right).toBeLessThanOrEqual(viewport.width);
        expect(layout.dialog.bottom).toBeLessThanOrEqual(viewport.height + 1);
        expect(layout.dialog.y).toBeGreaterThanOrEqual(0);
        expect(layout.horizontalOverflow).toBe(false);
        expect(layout.body.width).toBeGreaterThan(layout.dialog.width - 40);
        expect(layout.body.y).toBeGreaterThanOrEqual(layout.coverBottom);
        expect(layout.titleRight).toBeLessThan(layout.close.x);
        for (const button of layout.buttons) {
          expect(button.width).toBeGreaterThanOrEqual(44);
          expect(button.height).toBeGreaterThanOrEqual(44);
          expect(button.y).toBeGreaterThanOrEqual(layout.dialog.y);
          expect(button.bottom).toBeLessThanOrEqual(layout.dialog.bottom);
        }
        if (viewport.height === 480) {
          await readingBody.hover();
          await page.mouse.wheel(0, 1200);
          await expect
            .poll(() =>
              readingBody.evaluate((body) =>
                Math.abs(body.scrollTop - (body.scrollHeight - body.clientHeight)),
              ),
            )
            .toBeLessThanOrEqual(1);
          const buttonsAfterScroll = await previewDialog
            .getByRole("button")
            .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().y));
          expect(buttonsAfterScroll).toEqual(layout.buttons.map((button) => button.y));
          await expect(previewDialog.getByRole("link", { name: "作品詳細を見る" })).toBeVisible();
        }
        await previewDialog.screenshot({
          path: testInfo.outputPath(`quick-preview-${viewport.width}x${viewport.height}.png`),
        });
      }
      await page.setViewportSize(originalViewport);
    }

    await previewDialog.getByRole("button", { name: "閉じる" }).focus();
    await page.keyboard.press("Tab");
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    expect(await previewDialog.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(
      true,
    );
    await previewDialog.getByRole("link", { name: "作品詳細を見る" }).focus();
    await page.keyboard.press("Shift+Tab");
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    expect(await previewDialog.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(
      true,
    );

    await page.goBack();
    await expect(previewDialog).toBeHidden();
    await expect(previewOpener).toBeFocused();

    await page.goForward();
    await expect(previewDialog).toBeVisible();
    await page.reload();
    await expect(previewDialog).toBeVisible();
    await page.goBack();
    await expect(previewDialog).toBeHidden();

    // Below md the policy chips sit in the toolbar's single scrolling row, never folded away, so
    // both viewports walk back from the Featured opener to the toolbar above it.
    await expect(page.getByRole("checkbox", { name: "完結作を優先" })).toBeAttached();
    await tabUntil(page, /^\s*完結作を優先\s*$/u, 120, "Shift+Tab");
    await page.keyboard.press("Space");
    await expect(page.getByRole("checkbox", { name: "完結作を優先" })).toBeChecked();
    await expect(page.getByText("おすすめの方針を反映しました。", { exact: true })).toBeVisible();
    await expect
      .poll(async () => (await readStoredRecord(page, "profile", "policies"))?.value)
      .toEqual(
        expect.objectContaining({
          preferCompleted: true,
          preferHidden: false,
          preferVerified: false,
          excludeIncomplete: false,
        }),
      );
    const policyHash = await page
      .locator("main[data-recommendation-input-hash]")
      .getAttribute("data-recommendation-input-hash");
    expect(policyHash).not.toBe(initialHash);
    const policyIds = await recommendationIds(page);

    await page.reload();
    await expect(page.getByRole("checkbox", { name: "完結作を優先" })).toBeChecked();
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);
    expect(await recommendationIds(page)).toEqual(policyIds);

    const anchorCards = page.locator('[data-recommendation-shelf-card="anchor"]');
    const anchorCard = anchorCards.first();
    await expect(anchorCard).toBeVisible();
    await anchorCard.scrollIntoViewIfNeeded();
    const anchorPanel = anchorCard.locator("[data-expandable-panel]");
    const anchorLink = anchorCard.getByRole("link");
    const anchorTitle = (await anchorCard.getByRole("heading", { level: 3 }).textContent())!.trim();
    const anchorReason = anchorPanel.locator("[data-contribution-summary]");
    const anchorSummary = JSON.parse(
      (await anchorReason.getAttribute("data-contribution-summary")) ?? "null",
    ) as { text: string; anchorWorkIds: string[] };
    expect((await anchorReason.textContent())?.trim()).toBe(anchorSummary.text);
    expect(await anchorCard.getAttribute("data-lead-anchor-work-ids")).toBe(
      anchorSummary.anchorWorkIds.join(" "),
    );
    await expect(anchorPanel).toBeHidden();
    await expect(anchorCards.getByText(/^(高い|ふつう|低め)$/u)).toHaveCount(0);
    await expect(anchorPanel.getByText("好きな作品との接点", { exact: true })).toHaveCount(0);
    const anchorFrames = await anchorCards.evaluateAll((elements) =>
      elements
        .map((element) => ({
          shelf: element.closest("[data-media-shelf-track]"),
          cover: element.querySelector(".cover-image")!.getBoundingClientRect().toJSON(),
          title: element.querySelector("h3")!.getBoundingClientRect().toJSON(),
          card: element.getBoundingClientRect().toJSON(),
        }))
        .map(({ shelf, ...frame }, _index, frames) => ({
          ...frame,
          shelfFirstTitleY: frames.find((candidate) => candidate.shelf === shelf)!.title.y,
        })),
    );
    for (const frame of anchorFrames) {
      expect(frame.cover.height).toBeCloseTo(anchorFrames[0]!.cover.height, 1);
      // Lens shelves stack vertically, so the shared title row is per shelf.
      expect(frame.title.y).toBeCloseTo(frame.shelfFirstTitleY, 1);
      expect(frame.title.height).toBe(35);
      expect(frame.title.y - frame.cover.bottom).toBeCloseTo(8, 1);
      expect(frame.card.height).toBeCloseTo(anchorFrames[0]!.card.height, 1);
    }
    const anchorPreview = anchorCard.getByRole("button", { name: /クイック表示/u });
    if (testInfo.project.name === "chromium") {
      await expect(anchorPreview).toBeHidden();
      const shelfCards = page
        .locator("[data-media-shelf-track]")
        .filter({ has: page.locator('[data-recommendation-shelf-card="anchor"]') })
        .first()
        .locator('[data-recommendation-shelf-card="anchor"]');
      // Real input through the production shelf; the DOM readback observes its geometry.
      const beforeExpansion = await shelfCards.evaluateAll((elements) => {
        const track = elements[0]?.parentElement;
        if (track == null) throw new Error("Missing Anchor track");
        return {
          rects: elements.map((element) => element.getBoundingClientRect().toJSON()),
          scrollLeft: track.scrollLeft,
          scrollWidth: track.scrollWidth,
        };
      });
      // The cover root persists when its placeholder resolves to an image after becoming visible.
      const cover = await anchorCard.locator(".cover-image").elementHandle();
      await anchorCard.hover();
      await expect(anchorPanel).toBeVisible();
      await anchorPanel.hover();
      await expect(anchorPanel).toBeVisible();
      await expect(
        anchorPanel.getByText(
          `${anchorTitle}の紹介文です。作品の物語と登場人物について紹介します。`,
        ),
      ).toBeVisible();
      for (const label of ["読みたい", "読んだ", "興味なし"]) {
        const button = anchorPanel.getByRole("button", { name: label, exact: true });
        await expect(button).toBeVisible();
        const rect = (await button.boundingBox())!;
        const panelRect = (await anchorPanel.boundingBox())!;
        expect(rect.height).toBeGreaterThanOrEqual(44);
        expect(rect.width).toBeGreaterThanOrEqual(44);
        expect(rect.y + rect.height).toBeLessThanOrEqual(panelRect.y + panelRect.height);
      }
      expect(
        await anchorCard
          .locator(".cover-image")
          .evaluate((image, original) => image === original, cover),
      ).toBe(true);
      await expect
        .poll(async () => (await anchorCard.boundingBox())!.width)
        .toBeCloseTo(beforeExpansion.rects[0]!.width + 264, 0);
      const afterExpansion = await shelfCards.evaluateAll((elements) => {
        const track = elements[0]?.parentElement;
        if (track == null) throw new Error("Missing Anchor track");
        return {
          rects: elements.map((element) => element.getBoundingClientRect().toJSON()),
          scrollLeft: track.scrollLeft,
          scrollWidth: track.scrollWidth,
        };
      });
      expect(afterExpansion.rects[0]!.width).toBeCloseTo(beforeExpansion.rects[0]!.width + 264, 0);
      expect(afterExpansion.rects[0]!.height).toBeCloseTo(beforeExpansion.rects[0]!.height, 0);
      expect(afterExpansion.scrollLeft).toBe(beforeExpansion.scrollLeft);
      for (let index = 1; index < afterExpansion.rects.length; index += 1) {
        expect(afterExpansion.rects[index]!.x).toBeCloseTo(
          beforeExpansion.rects[index]!.x + 264,
          0,
        );
      }
      const nextAnchor = shelfCards.nth(1);
      const nextCover = nextAnchor.getByRole("link");
      const nextPosition = await nextCover.boundingBox();
      await nextCover.hover();
      const followingFrames = await shelfCards.evaluateAll(async (elements) => {
        const positions: number[][] = [];
        const until = performance.now() + 500;
        while (performance.now() < until) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          positions.push(elements.slice(2).map((element) => element.getBoundingClientRect().x));
        }
        return positions;
      });
      // Fractional width loss can shift an entire rendered cover by one physical pixel.
      for (const positions of followingFrames) {
        expect(positions).toEqual(afterExpansion.rects.slice(2).map((rect) => rect.x));
      }
      await expect(nextAnchor).toHaveAttribute("data-expanded", "true");
      await expect(anchorPanel).toBeHidden();
      await expect
        .poll(async () => (await nextCover.boundingBox())!.x)
        .toBeCloseTo(nextPosition!.x, 0);
      await page.keyboard.press("Escape");
      await expect(anchorPanel).toBeHidden();
      await nextCover.focus();
      await page.keyboard.press("Shift+Tab");
      await expect(anchorLink).toBeFocused();
      await expect(anchorPanel).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(
        anchorPanel.getByRole("button", { name: "読みたい", exact: true }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(anchorLink).toBeFocused();
      await expect(anchorPanel).toBeHidden();
      await page.keyboard.press("Tab");
      await expect(nextCover).toBeFocused();
      await expect(nextAnchor.locator("[data-expandable-panel]")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(nextAnchor.locator("[data-expandable-panel]")).toBeHidden();
      await expect(nextCover).toBeFocused();
      await page
        .getByRole("heading", { level: 2, name: /が好きなら$/u })
        .first()
        .click();
      await page.emulateMedia({ reducedMotion: "reduce" });
      await anchorCard.hover();
      await expect(anchorPanel).toBeVisible();
      expect(
        await anchorCard.evaluate((card) => card.getAnimations({ subtree: true }).length),
      ).toBe(0);
      await page.keyboard.press("Escape");
      await page.emulateMedia({ reducedMotion: "no-preference" });

      const lastAnchor = shelfCards.last();
      const precedingAnchor = shelfCards.nth((await shelfCards.count()) - 2);
      for (const handoff of [false, true]) {
        await page
          .getByRole("heading", { level: 2, name: /が好きなら$/u })
          .last()
          .click();
        await expect(
          page.locator('[data-recommendation-shelf-card="anchor"][data-expansion-active]'),
        ).toHaveCount(0);
        const closedWidth = (await lastAnchor.boundingBox())!.width;
        if (handoff) {
          const precedingWidth = (await precedingAnchor.boundingBox())!.width;
          await precedingAnchor.getByRole("link").hover();
          await expect
            .poll(async () => (await precedingAnchor.boundingBox())!.width)
            .toBeCloseTo(precedingWidth + 264, 0);
        }
        const visible = await lastAnchor.evaluate((card) => {
          const track = card.parentElement!;
          const rect = track.getBoundingClientRect();
          const style = getComputedStyle(track);
          return {
            left: rect.left + Number.parseFloat(style.scrollPaddingLeft),
            right: rect.right - Number.parseFloat(style.scrollPaddingRight),
          };
        });
        const lastCover = (await lastAnchor.getByRole("link").boundingBox())!;
        expect(lastCover.x).toBeLessThan(visible.right);
        // Use the visible cover directly; locator.hover() could scroll it before the product acts.
        await page.mouse.move(
          Math.min(lastCover.x + lastCover.width / 2, visible.right - 2),
          lastCover.y + 20,
        );
        await expect(lastAnchor).toHaveAttribute("data-expanded", "true");
        await expect
          .poll(async () => (await lastAnchor.boundingBox())!.width)
          .toBeCloseTo(closedWidth + 264, 0);
        await expect
          .poll(async () => {
            const rect = (await lastAnchor.boundingBox())!;
            return rect.x >= visible.left - 1 && rect.x + rect.width <= visible.right + 1;
          })
          .toBe(true);
      }
      await page.keyboard.press("Escape");
    } else {
      await expect(anchorPreview).toBeVisible();
      await anchorLink.hover();
      await expect(anchorPanel).toBeHidden();
      await anchorPreview.focus();
      await anchorPreview.press("Enter");
      const preview = page.getByRole("dialog");
      await expect(preview.getByRole("heading", { name: anchorTitle, exact: true })).toBeVisible();
      await expect(preview.getByText(anchorSummary.text, { exact: true })).toBeVisible();
      await expect(preview.getByText(/分析の確信度/u)).toBeVisible();
      for (const label of ["読みたい", "読んだ", "興味なし"]) {
        await expect(preview.getByRole("button", { name: label, exact: true })).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(preview).toBeHidden();
      await expect(anchorPreview).toBeFocused();
    }
    const anchorDestination = await anchorLink.getAttribute("href");
    await anchorLink.click();
    await expect(page).toHaveURL(new RegExp(`${anchorDestination}$`, "u"));
    const anchorDetail = page.locator("main[data-work-detail-id]");
    await expect(anchorDetail.getByRole("heading", { level: 1, name: anchorTitle })).toBeVisible();
    const compatibility = anchorDetail.getByRole("region", { name: "あなたとの相性" });
    // A shelf may rotate which shown reason leads (02 §6.9 #61); the detail keeps the same shown
    // reasons in their own order, so the card's lead factor is its lead or one of 近いポイント.
    const anchorLeadLabel = /「([^」]+)」/u.exec(anchorSummary.text)?.[1];
    expect(anchorLeadLabel).toBeTruthy();
    await expect(compatibility).toBeVisible();
    await expect(compatibility).toContainText(anchorLeadLabel!);
    await expect(anchorDetail.getByRole("button", { name: "読みたい", exact: true })).toBeVisible();
    await page.goBack();
    await expect(anchorCard).toBeVisible();
    expect(await recommendationIds(page)).toEqual(policyIds);

    const shelfNavigation = page.getByRole("navigation", { name: "おすすめの棚" });
    await page.getByRole("heading", { level: 1, name: "あなたへのおすすめ" }).focus();
    await page.keyboard.press("Control+Home");
    await expect(shelfNavigation).toBeHidden();
    await expect(page.getByRole("combobox", { name: "棚へ移動" })).toHaveCount(0);
    const rankingLinks = page.getByRole("list", { name: "あなたの 11〜20位" }).getByRole("link");
    const canonicalDestinations = await rankingLinks.evaluateAll((links) =>
      links.map((link) => link.getAttribute("href")),
    );
    await page
      .getByRole("combobox", { name: "ジャンル", exact: true })
      .selectOption("scienceFiction");
    await expect(
      page.getByText(/11〜20位は全ジャンルの順位です。気分はすべての棚に適用されます。/u),
    ).toBeVisible();
    expect(
      await rankingLinks.evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
    ).toEqual(canonicalDestinations);
    if (testInfo.project.name === "chromium") {
      await page.mouse.wheel(0, 600);
      await expect(shelfNavigation).toBeVisible();
      const rankingLink = shelfNavigation.getByRole("link", { name: "あなたの 11〜20位" });
      const rankingHeading = page.getByRole("heading", { level: 2, name: "あなたの 11〜20位" });
      await rankingLink.click();
      await expect(rankingHeading).toBeFocused();
      await expect(rankingLink).toHaveAttribute("aria-current", "location");
      expect(new URL(page.url()).searchParams.get("genre")).toBe("scienceFiction");
      expect(new URL(page.url()).searchParams.get("shelf")).toBe("ranking");
      const navigationBounds = await shelfNavigation.boundingBox();
      const headingBounds = await rankingHeading.boundingBox();
      expect(headingBounds!.y).toBeGreaterThanOrEqual(
        navigationBounds!.y + navigationBounds!.height,
      );
      await rankingLink.click();
      await expect(rankingHeading).toBeFocused();
      await page.keyboard.press("Control+Home");
      await expect(shelfNavigation).toBeHidden();
      expect(new URL(page.url()).searchParams.get("shelf")).toBe("ranking");
      await page.reload();
      await expect(shelfNavigation).toBeVisible();
      await expect(rankingLink).toHaveAttribute("aria-current", "location");
      await expect(rankingHeading).toBeInViewport();
    } else {
      await page.mouse.wheel(0, 600);
      await expect(shelfNavigation).toBeHidden();
    }

    await page.goto(
      "/recommendations?preview=first&preview=second&genre=invalid&sort=invalid&shelf=%20",
    );
    await expect(page.getByRole("heading", { level: 1, name: "あなたへのおすすめ" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);

    await page.emulateMedia({ colorScheme: "light" });
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(
      "dark",
    );
    const desktopNavigation = page.getByRole("navigation", { name: "メインナビゲーション" });
    const mobileNavigation = page.getByRole("navigation", { name: "メインタブ" });
    const activeNavigation =
      testInfo.project.name === "mobile-chromium" ? mobileNavigation : desktopNavigation;
    await expect(activeNavigation).toBeVisible();
    await expect(
      testInfo.project.name === "mobile-chromium" ? desktopNavigation : mobileNavigation,
    ).toBeHidden();
    const navigationTarget = await activeNavigation.getByRole("link").first().boundingBox();
    expect(navigationTarget).not.toBeNull();
    expect(navigationTarget!.width).toBeGreaterThanOrEqual(44);
    expect(navigationTarget!.height).toBeGreaterThanOrEqual(44);
    expect(fatalRuntimeMessages).toEqual([]);
  });

  test("completed feedback removes, backfills, persists, and stays excluded after update", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await completeKeyboardOnboarding(page);
    const initialIds = await recommendationIds(page);
    const removedWorkId = initialIds[0];
    expect(removedWorkId).toBeTruthy();
    if (removedWorkId === undefined) throw new Error("No recommendation available for feedback");

    const firstCard = page
      .locator("li[data-recommendation-work-id]:not([data-carousel-clone])")
      .first();
    await firstCard.getByRole("link", { name: /作品詳細を見る$/u }).focus();
    await firstCard.getByRole("button", { name: "読んだ" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "最高" })).toBeFocused();
    await expect(page.locator(`li[data-recommendation-work-id='${removedWorkId}']`)).toHaveCount(0);
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);
    await expect(
      page.getByText("1件を除外し、新しい候補を追加しました", { exact: true }),
    ).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    const nextFirstWorkId = (await recommendationIds(page))[0];
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.activeElement
            ?.closest("li[data-recommendation-work-id]:not([data-carousel-clone])")
            ?.getAttribute("data-recommendation-work-id"),
        ),
      )
      .toBe(nextFirstWorkId);
    await expect
      .poll(() => readStoredRecord(page, "userWorks", removedWorkId))
      .toEqual(expect.objectContaining({ readingState: "completed" }));

    // While the 「元に戻す」 notice is up, 「更新」 waits (03 §5); once that notice times out, the
    // still-changed input brings 「更新」 back. Keep the pointer off the notice so its timer runs.
    const update = page.getByRole("button", { name: "更新" });
    await expect(update).toHaveCount(0);
    await page.mouse.move(1, 1);
    await expect(page.getByRole("button", { name: "元に戻す" })).toBeHidden({ timeout: 12_000 });
    await expect(update).toBeEnabled();
    await update.click();
    await expect(
      page.getByText(
        /^(おすすめを更新しました。|変更を反映しました。上位作品と順番は同じです。)$/u,
      ),
    ).toBeVisible();
    await expect(update).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "あなたへのおすすめ" })).toBeFocused();
    await expect(page.locator(`li[data-recommendation-work-id='${removedWorkId}']`)).toHaveCount(0);
    expect((await readProductState(page)).recommendationCache).toEqual([]);
    await expect(
      page.locator(
        `[data-recommendation-shelf-card][id='recommendation-shelf-work-${removedWorkId}']`,
      ),
    ).toHaveCount(0);

    const updatedIds = await recommendationIds(page);
    await page.reload();
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);
    expect(await recommendationIds(page)).toEqual(updatedIds);
    expect(await recommendationIds(page)).not.toContain(removedWorkId);

    const excludedAnchorIds: string[] = [];
    for (const [label, readingState] of [
      ["読んだ", "completed"],
      ["興味なし", "hidden"],
    ]) {
      const anchors = page.locator('[data-recommendation-shelf-card="anchor"]');
      const anchorId = await anchors.first().getAttribute("id");
      expect(anchorId).toBeTruthy();
      const anchor = page.locator(`[id='${anchorId}']`);
      const link = anchor.getByRole("link");
      const workId = anchorId!.replace("recommendation-shelf-work-", "");
      await expect(link).toHaveAttribute("href", `/works/${workId}`);
      const neighborId = await anchors.nth(1).getAttribute("id");
      excludedAnchorIds.push(workId);
      // Keep the whole card, including its panel actions, inside the viewport so clicking an
      // action does not scroll the page away from the hovered card.
      await anchor.evaluate((card) => card.scrollIntoView({ block: "center" }));
      let actions = anchor.locator("[data-expandable-panel]");
      if (testInfo.project.name === "chromium") {
        await link.hover();
      } else {
        await anchor.getByRole("button", { name: /クイック表示/u }).click();
        actions = page.getByRole("dialog");
      }
      await expect(actions).toBeVisible();
      const planned = actions.getByRole("button", { name: "読みたい", exact: true });
      await planned.click();
      await expect(planned).toHaveAttribute("aria-pressed", "true");
      await expect
        .poll(() => readStoredRecord(page, "userWorks", workId))
        .toEqual(expect.objectContaining({ readingState: "planned" }));
      await actions.getByRole("button", { name: label, exact: true }).click();
      if (readingState === "completed") {
        await expect(page.getByRole("dialog")).toBeVisible();
      }
      await expect
        .poll(() => readStoredRecord(page, "userWorks", workId))
        .toEqual(expect.objectContaining({ readingState }));
      if (readingState === "completed") {
        await page.keyboard.press("Escape");
      } else {
        // 「興味なし」 is complete in one click: no follow-up sheet, one undoable notice.
        await expect(page.getByRole("button", { name: "元に戻す" })).toBeVisible();
      }
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(page.locator(`[id='${neighborId}']`).getByRole("link")).toBeFocused();
      await expect(page.locator(`[id='recommendation-shelf-work-${workId}']`)).toHaveCount(0);
      expect(await recommendationIds(page)).toEqual(updatedIds);
    }
    // While the hide's 「元に戻す」 notice is up, 「更新」 waits (03 §5); once that notice times out,
    // the still-changed input brings 「更新」 back. Keep the pointer off the notice so its timer runs.
    const updateAfterHide = page.getByRole("button", { name: "更新", exact: true });
    await expect(updateAfterHide).toHaveCount(0);
    await page.mouse.move(1, 1);
    await expect(page.getByRole("button", { name: "元に戻す" })).toBeHidden({ timeout: 12_000 });
    await updateAfterHide.click();
    await expect(
      page.getByText(
        /^(おすすめを更新しました。|変更を反映しました。上位作品と順番は同じです。)$/u,
      ),
    ).toBeVisible();
    await page.reload();
    await expect(page.locator('[data-recommendation-shelf-card="anchor"]').first()).toBeVisible();
    for (const workId of excludedAnchorIds) {
      await expect(page.locator(`a[href='/works/${workId}']`)).toHaveCount(0);
    }
    const anchorFeedbackState = await readProductState(page);
    expect(
      excludedAnchorIds.map(
        (workId) =>
          anchorFeedbackState.userWorks.find((record) => record.workId === workId)?.readingState,
      ),
    ).toEqual(["completed", "hidden"]);
  });
});

test.describe("Slice 8 provider and work-detail journey", () => {
  test("provider failure keeps the product usable and detail recovers through the real boundary", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const itemRequests: string[] = [];
    const searchRequests: string[] = [];
    const imageRequests: string[] = [];
    let providerAvailable = false;
    let providerTitle = "";
    const affiliateUrl = "https://hb.afl.rakuten.co.jp/hgc/e2e-provider-link/";
    const coverUrl = "https://thumbnail.image.rakuten.co.jp/e2e-provider-cover.jpg";
    const itemCaption = "E2E で取得した、作品に根拠づけられた紹介文です。";

    for (const path of ["/api/rakuten/search", "/api/rakuten/item"]) {
      const response = await page.request.get(path);
      expect(response.status()).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: "invalid_request" });
    }

    await page.context().route(/\/api\/rakuten\/search(?:\?|$)/u, async (route) => {
      searchRequests.push(route.request().url());
      await route.fulfill({
        body: JSON.stringify({ error: "provider_unavailable" }),
        contentType: "application/json",
        status: 502,
      });
    });
    await page.context().route(/\/api\/rakuten\/item(?:\?|$)/u, async (route) => {
      const requestUrl = new URL(route.request().url());
      itemRequests.push(requestUrl.toString());
      if (!providerAvailable) {
        await route.fulfill({
          body: JSON.stringify({ error: "provider_unavailable" }),
          contentType: "application/json",
          status: 502,
        });
        return;
      }

      const isbn = requestUrl.searchParams.get("isbn");
      expect(isbn).toMatch(/^(?:\d{13}|\d{9}[\dX])$/u);
      await route.fulfill({
        body: JSON.stringify({
          listing: {
            title: `${providerTitle} 1`,
            author: "E2E 著者",
            publisherName: "E2E 出版社",
            isbn,
            itemCaption,
            itemPrice: 770,
            itemUrl: "https://books.rakuten.co.jp/rb/e2e-provider-item/",
            affiliateUrl,
            imageUrl: coverUrl,
            availability: 1,
            reviewAverage: 4.5,
            reviewCount: 12,
          },
        }),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("https://thumbnail.image.rakuten.co.jp/**", async (route) => {
      const requestUrl = new URL(route.request().url());
      imageRequests.push(requestUrl.toString());
      if (requestUrl.searchParams.get("_ex") === "600x600") {
        await route.fulfill({ status: 404 });
        return;
      }
      await route.fulfill({
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="4"></svg>',
        contentType: "image/svg+xml",
        status: 200,
      });
    });

    await page.goto("/onboarding");
    // A provider outage is a failed lookup, not a work without a cover (audit [2]).
    const onboardingPlaceholder = page
      .getByRole("img", { name: /表紙を読み込めませんでした/u })
      .first();
    await expect(onboardingPlaceholder).toBeVisible();

    await completeKeyboardOnboarding(page);
    const firstCard = page
      .locator("li[data-recommendation-work-id]:not([data-carousel-clone])")
      .first();
    const workId = await firstCard.getAttribute("data-recommendation-work-id");
    if (workId === null) throw new Error("Missing recommendation work ID");
    expect(workId).toBeTruthy();
    const representativeVolumeId = Object.entries(catalogJson.representativeVolumeByWorkId).find(
      ([id]) => id === workId,
    )?.[1];
    const volumeNumber = catalogJson.volumes.find(
      (volume) => volume.id === representativeVolumeId && volume.workId === workId,
    )?.volumeNumber;
    const priceLabel = volumeNumber === undefined ? "掲載版の価格" : `${volumeNumber}巻の価格`;
    providerTitle =
      (await firstCard.getByRole("heading", { level: 3 }).textContent())?.trim() ?? "";
    expect(providerTitle).not.toBe("");
    await expect(firstCard.getByRole("img", { name: /表紙を読み込めませんでした/u })).toBeVisible();

    const detailLink = firstCard.getByRole("link", { name: /作品詳細を見る$/u });
    await expect(detailLink).toHaveAttribute("href", `/works/${workId}`);
    await openRecommendationDetail(page, workId!);
    const detail = page.locator(`main[data-work-detail-id='${workId}']`);
    await expect(detail.getByRole("heading", { level: 1, name: providerTitle })).toBeVisible();
    await expect.poll(() => itemRequests.length).toBeGreaterThan(0);
    expect(new URL(itemRequests[0]!).pathname).toBe("/api/rakuten/item");
    expect(new URL(itemRequests[0]!).searchParams.get("isbn")).toMatch(/^\d{13}$/u);

    const detailPlaceholder = detail.locator("[data-work-detail-cover]").getByRole("img");
    await expect(detailPlaceholder).toBeVisible();
    expect(await detailPlaceholder.getAttribute("aria-label")).toContain(providerTitle);
    await expect(detail.getByRole("button", { name: "もう一度確認", exact: true })).toBeVisible();
    await expect(detail.locator("#work-synopsis-heading")).toBeVisible();
    await expect(
      detail.getByText("作品紹介を取得できませんでした。楽天ブックスでご確認ください。", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(detail.getByText(priceLabel, { exact: true })).toHaveCount(0);
    await expect(detail.getByText("在庫・発送", { exact: true })).toHaveCount(0);

    const searchLink = detail.getByRole("link", {
      name: "楽天ブックスで検索（新しいタブ）",
    });
    const searchHref = await searchLink.getAttribute("href");
    expect(searchHref).toBeTruthy();
    const searchUrl = new URL(searchHref!);
    expect(searchUrl.origin).toBe("https://books.rakuten.co.jp");
    expect(searchUrl.pathname).toBe("/search");
    expect(searchUrl.searchParams.get("g")).toBe("001001");
    expect(searchUrl.searchParams.get("sitem")).toBe(providerTitle);
    // The independent discovery banner may request sales-ranked books; the fallback link
    // must not issue a title search simply to construct its destination.
    expect(searchRequests.filter((url) => new URL(url).searchParams.has("title"))).toHaveLength(0);

    const planned = detail.getByRole("button", { name: "読みたい", exact: true });
    await planned.click();
    await expect(planned).toHaveAttribute("aria-pressed", "true");
    // Reading-state outcomes go to the page's single snackbar (audit [14]).
    await expect(page.locator("[data-slot='snackbar']")).toContainText("読みたいに追加しました。");
    await expect
      .poll(() => readStoredRecord(page, "userWorks", workId))
      .toEqual(expect.objectContaining({ workId, readingState: "planned" }));

    const stalePage = await page.context().newPage();
    await stalePage.goto(`/works/${workId}`);
    const staleDetail = stalePage.locator(`main[data-work-detail-id='${workId}']`);
    await expect(staleDetail.getByRole("heading", { level: 1, name: providerTitle })).toBeVisible();
    await expect(
      staleDetail.getByRole("button", { name: "読みたい", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");

    providerAvailable = true;
    await page.reload();
    const restoredDetail = page.locator(`main[data-work-detail-id='${workId}']`);
    await expect(
      restoredDetail.getByRole("button", { name: "読みたい", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(() => readStoredRecord(page, "userWorks", workId))
      .toEqual(expect.objectContaining({ workId, readingState: "planned" }));

    await expect(restoredDetail.getByText(itemCaption, { exact: true })).toBeVisible();
    const purchaseLink = restoredDetail.getByRole("link", {
      name: "楽天ブックスで見る（新しいタブ）",
    });
    await expect(purchaseLink).toHaveAttribute("href", affiliateUrl);
    await expect(purchaseLink).toHaveAttribute("target", "_blank");
    await expect(purchaseLink).toHaveAttribute("rel", "noreferrer");
    await expect(restoredDetail.getByText(priceLabel, { exact: true })).toBeVisible();
    await expect(restoredDetail.getByText(/770/u)).toBeVisible();
    await expect(restoredDetail.getByText("在庫あり", { exact: true })).toBeVisible();

    const restoredCover = restoredDetail.locator("[data-work-detail-cover]");
    const foreground = restoredCover.getByRole("img", { name: `${providerTitle} 表紙` });
    const blur = restoredDetail
      .locator('[data-slot="hero-backdrop"] > img[aria-hidden="true"][data-cover-source]')
      .first();
    await expect(foreground).toHaveAttribute("data-loaded", "true");
    const foregroundSource = await foreground.getAttribute("src");
    expect(foregroundSource).toBeTruthy();
    await expect(blur).toHaveAttribute("src", foregroundSource!);
    expect(new URL(foregroundSource!).searchParams.get("_ex")).toBe("200x200");
    await expect
      .poll(() => imageRequests.map((url) => new URL(url).searchParams.get("_ex")).sort())
      .toEqual(expect.arrayContaining(["200x200", "600x600"]));

    const completedState = restoredDetail.getByRole("button", { name: "読んだ", exact: true });
    await completedState.click();
    await expect(completedState).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-slot='snackbar']")).toContainText(
      "「読んだ」を保存しました。",
    );
    await expect
      .poll(() => readStoredRecord(page, "userWorks", workId))
      .toEqual(expect.objectContaining({ workId, readingState: "completed" }));

    await staleDetail.getByRole("button", { name: "読みたい", exact: true }).click();
    await expect(stalePage.locator("[data-slot='snackbar']")).toContainText(
      "別の画面で更新された記録を残しました。最新の読書状態を表示しています。",
    );
    await expect(staleDetail.getByRole("button", { name: "読んだ", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect
      .poll(() => readStoredRecord(stalePage, "userWorks", workId))
      .toEqual(expect.objectContaining({ workId, readingState: "completed" }));
    await stalePage.close();

    await page.goBack();
    if (new URL(page.url()).searchParams.has("preview")) await page.goBack();
    await expect(page).toHaveURL(/\/recommendations$/u);
    await expect(page.getByRole("heading", { level: 1, name: "あなたへのおすすめ" })).toBeVisible();
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);
    await expect(page.locator(`li[data-recommendation-work-id='${workId}']`)).toHaveCount(0);

    const notFoundResponse = await page.goto("/works/not-a-real-work");
    expect(notFoundResponse?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { level: 1, name: "作品が見つかりません" }),
    ).toBeVisible();
    await expect(
      page.getByText("指定された作品はカタログにありません。", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "おすすめに戻る" })).toHaveAttribute(
      "href",
      "/recommendations",
    );
  });
});

test.describe("Slice 9 library and external-work journey", () => {
  test("persists edited records and keeps external identity local, strict, and race-safe", async ({
    browser,
    context,
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const catalogTitle = "20世紀少年";
    const catalogWorkId = "20th-century-boys";
    const externalTitle = "E2E カタログ外作品 完全版 1";
    // The library keeps the work, not the listed volume (audit [35]).
    const externalWorkTitle = "E2E カタログ外作品 完全版";
    const externalCreator = "検証作者";
    const externalIsbn = "9784101010014";
    const externalMergeTitle = "E2E カタログ外作品 2";
    const externalMergeIsbn = "9784101010021";
    const externalNormalizedKey = '["e2e かたろぐ外作品","検証作者"]';
    const externalId =
      "ext:rakuten:v1:8f15e88b5fc3c988159efae9d61c75424802455d0d8ff057c2a2081fa668a840";
    const canonicalExternalHref = `/works/external?workId=${encodeURIComponent(externalId)}`;
    const providerRequests: string[] = [];
    const providerItemRequestCount = (isbn: string) =>
      providerRequests.filter((request) => {
        const requestUrl = new URL(request);
        return (
          requestUrl.pathname === "/api/rakuten/item" &&
          requestUrl.searchParams.get("isbn") === isbn
        );
      }).length;

    await context.route(/\/api\/rakuten\/(?:search|item)(?:\?|$)/u, async (route) => {
      const requestUrl = new URL(route.request().url());
      providerRequests.push(requestUrl.toString());
      if (requestUrl.pathname !== "/api/rakuten/search") {
        await route.fulfill({
          body: JSON.stringify({ error: "provider_unavailable" }),
          contentType: "application/json",
          status: 502,
        });
        return;
      }
      if (requestUrl.searchParams.get("sort") === "sales") {
        await route.fulfill({ json: { items: [] } });
        return;
      }
      const requestedTitle = requestUrl.searchParams.get("title");
      expect([externalTitle, externalMergeTitle]).toContain(requestedTitle);
      const isMergeRequest = requestedTitle === externalMergeTitle;
      await route.fulfill({
        body: JSON.stringify({
          items: [
            {
              title: isMergeRequest ? externalMergeTitle : externalTitle,
              author: externalCreator,
              publisherName: "E2E 出版社",
              isbn: isMergeRequest ? externalMergeIsbn : externalIsbn,
              itemPrice: 880,
              itemUrl: isMergeRequest
                ? "https://books.rakuten.co.jp/rb/e2e-external-work-merge/"
                : "https://books.rakuten.co.jp/rb/e2e-external-work/",
              availability: 1,
              reviewAverage: 4.2,
              reviewCount: 9,
            },
          ],
        }),
        contentType: "application/json",
        status: 200,
      });
    });

    let appPage = page;
    await appPage.goto("/library");
    await expect(appPage.getByRole("heading", { level: 1, name: "ライブラリ" })).toBeVisible();

    const catalogSearch = await openLibrarySearch(appPage, catalogTitle);
    const catalogResult = catalogSearch.getByRole("listitem").filter({ hasText: catalogTitle });
    await expect(catalogResult).toHaveCount(1);
    await catalogResult.getByRole("button", { name: "読みたいに追加" }).click();
    await expect(
      catalogSearch.getByText(`「${catalogTitle}」を読みたいに追加しました。`, {
        exact: true,
      }),
    ).toBeVisible();
    await catalogSearch.getByRole("button", { name: "閉じる" }).click();
    await expect(catalogSearch).toBeHidden();

    await appPage
      .getByRole("tabpanel", { name: "すべて" })
      .getByRole("button", { name: `「${catalogTitle}」の記録を編集` })
      .click();
    const catalogEditor = appPage.getByRole("dialog", { name: catalogTitle });
    await expect(catalogEditor).toHaveAccessibleName(catalogTitle);
    await expect(
      catalogEditor.getByRole("heading", { level: 2, name: catalogTitle }),
    ).toBeVisible();
    const catalogDialogEvidence = await catalogEditor.evaluate((element) => {
      const labelledby = element.getAttribute("aria-labelledby");
      return {
        ariaLabel: element.getAttribute("aria-label"),
        idCount:
          labelledby === null ? 0 : document.querySelectorAll(`#${CSS.escape(labelledby)}`).length,
        labelText:
          labelledby === null ? null : (document.getElementById(labelledby)?.textContent ?? null),
        labelledby,
      };
    });
    expect(catalogDialogEvidence).toMatchObject({
      ariaLabel: catalogTitle,
      idCount: 0,
      labelledby: null,
      labelText: null,
    });
    await expect(
      catalogEditor.getByRole("heading", { level: 2, name: catalogTitle }),
    ).toHaveAttribute("id", "library-detail-title");
    await catalogEditor
      .getByRole("radiogroup", { name: "読書状態" })
      .getByText("読んだ", { exact: true })
      .click();
    await catalogEditor
      .getByRole("radiogroup", { name: "感想" })
      .getByText("良かった", { exact: true })
      .click();
    await catalogEditor.getByText("進み具合（任意）", { exact: true }).click();
    await catalogEditor.getByRole("spinbutton", { name: "巻" }).fill("7");
    await catalogEditor.getByRole("button", { name: "変更を保存" }).click();
    await expect(
      catalogEditor.getByText("読書記録を保存しました。", { exact: true }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        (await readProductState(appPage)).userWorks.find(
          (record) => record.workId === catalogWorkId,
        ),
      )
      .toEqual(
        expect.objectContaining({
          progress: { volume: 7 },
          reaction: "liked",
          readingState: "completed",
          workId: catalogWorkId,
        }),
      );
    await catalogEditor.getByRole("button", { name: "閉じる" }).click();
    await expect(catalogEditor).toBeHidden();

    const restartedPage = await context.newPage();
    await appPage.close();
    appPage = restartedPage;
    await appPage.goto("/library");
    await appPage.getByRole("tab", { name: "読んだ" }).click();
    await expect(
      appPage.getByRole("button", { name: `「${catalogTitle}」の記録を編集` }),
    ).toBeVisible();
    await appPage.getByRole("button", { name: `「${catalogTitle}」の記録を編集` }).click();
    const restoredCatalogEditor = appPage.getByRole("dialog", { name: catalogTitle });
    await expect(
      restoredCatalogEditor.getByRole("heading", { level: 2, name: catalogTitle }),
    ).toBeVisible();
    await expect(
      restoredCatalogEditor
        .getByRole("radiogroup", { name: "読書状態" })
        .getByRole("radio", { name: "読んだ", exact: true }),
    ).toBeChecked();
    await expect(
      restoredCatalogEditor
        .getByRole("radiogroup", { name: "感想" })
        .getByRole("radio", { name: "良かった", exact: true }),
    ).toBeChecked();
    await expect(restoredCatalogEditor.getByRole("spinbutton", { name: "巻" })).toHaveValue("7");
    await restoredCatalogEditor.getByRole("button", { name: "閉じる" }).click();
    await expect(restoredCatalogEditor).toBeHidden();

    const stalePage = await context.newPage();
    await stalePage.goto("/library");
    const staleSearch = await openLibrarySearch(stalePage, externalTitle);
    await staleSearch.getByRole("button", { name: "楽天ブックスで探す" }).click();
    const staleProviderResult = staleSearch
      .getByRole("listitem")
      .filter({ hasText: externalTitle });
    await expect(staleProviderResult).toHaveCount(1);
    const staleAdd = staleProviderResult.getByRole("button", {
      name: "カタログ外として追加",
    });
    await expect(staleAdd).toBeEnabled();

    const externalSearch = await openLibrarySearch(appPage, externalTitle);
    await expect(externalSearch.getByText("カタログ内では見つかりませんでした。")).toBeVisible();
    await externalSearch.getByRole("button", { name: "楽天ブックスで探す" }).click();
    const providerResult = externalSearch.getByRole("listitem").filter({ hasText: externalTitle });
    await expect(providerResult).toHaveCount(1);
    await providerResult.getByRole("button", { name: "カタログ外として追加" }).click();
    await expect(
      externalSearch.getByText(`「${externalTitle}」を読みたいに追加しました。`, {
        exact: true,
      }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        (await readProductState(appPage)).externalWorks.find((record) => record.id === externalId),
      )
      .toEqual(
        expect.objectContaining({
          creators: [externalCreator],
          id: externalId,
          isbnSamples: [externalIsbn],
          normalizedKey: externalNormalizedKey,
          record: expect.objectContaining({
            readingState: "planned",
            workId: externalId,
          }),
          title: externalWorkTitle,
        }),
      );
    const storedIdentity = (await readProductState(appPage)).externalWorks.find(
      (record) => record.id === externalId,
    );
    expect(storedIdentity?.id).toMatch(/^ext:rakuten:v1:[0-9a-f]{64}$/u);
    expect(storedIdentity?.id.slice("ext:rakuten:v1:".length)).toHaveLength(64);
    await externalSearch.getByRole("button", { name: "閉じる" }).click();
    await expect(externalSearch).toBeHidden();

    await appPage.getByRole("tab", { name: "読みたい" }).click();
    await appPage.getByRole("button", { name: `「${externalWorkTitle}」の記録を編集` }).click();
    const externalEditor = appPage.getByRole("dialog", { name: externalWorkTitle });
    await expect(
      externalEditor.getByRole("heading", { level: 2, name: externalWorkTitle }),
    ).toBeVisible();
    const externalDetailLink = externalEditor.getByRole("link", {
      name: "カタログ外作品の詳細を見る",
    });
    await expect(externalDetailLink).toHaveAttribute("href", canonicalExternalHref);
    await externalEditor
      .getByRole("radiogroup", { name: "読書状態" })
      .getByText("読んだ", { exact: true })
      .click();
    await externalEditor
      .getByRole("radiogroup", { name: "感想" })
      .getByText("最高", { exact: true })
      .click();
    await externalEditor.getByText("進み具合（任意）", { exact: true }).click();
    await externalEditor.getByRole("spinbutton", { name: "巻" }).fill("3");

    const mergePage = await context.newPage();
    await mergePage.goto("/library");
    const mergeSearch = await openLibrarySearch(mergePage, externalMergeTitle);
    await mergeSearch.getByRole("button", { name: "楽天ブックスで探す" }).click();
    const mergeProviderResult = mergeSearch
      .getByRole("listitem")
      .filter({ hasText: externalMergeTitle });
    await expect(mergeProviderResult).toHaveCount(1);
    // Another volume of the registered work is that work, not a new one to add (audit [35]).
    await expect(
      mergeProviderResult.getByRole("button", { name: "同じ作品を登録済み" }),
    ).toBeDisabled();
    await expect(
      mergeProviderResult.getByRole("button", { name: "カタログ外として追加" }),
    ).toHaveCount(0);
    expect(
      (await readProductState(mergePage)).externalWorks.find((record) => record.id === externalId),
    ).toEqual(
      expect.objectContaining({
        isbnSamples: [externalIsbn],
        record: expect.objectContaining({
          readingState: "planned",
          workId: externalId,
        }),
        title: externalWorkTitle,
      }),
    );
    await mergePage.close();

    await externalEditor.getByRole("button", { name: "変更を保存" }).click();
    await expect(
      externalEditor.getByText("読書記録を保存しました。", { exact: true }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        (await readProductState(appPage)).externalWorks.find((record) => record.id === externalId),
      )
      .toEqual(
        expect.objectContaining({
          isbnSamples: [externalIsbn],
          record: expect.objectContaining({
            progress: { volume: 3 },
            reaction: "favorite",
            readingState: "completed",
            workId: externalId,
          }),
        }),
      );
    const meaningfulExternalRecord = (await readProductState(appPage)).externalWorks.find(
      (record) => record.id === externalId,
    );
    expect(meaningfulExternalRecord).toBeTruthy();

    await staleAdd.click();
    await expect(
      staleSearch.getByText(
        `「${externalTitle}」はすでにライブラリにあります。最新の記録を表示しています。`,
        { exact: true },
      ),
    ).toBeVisible();
    expect(
      (await readProductState(stalePage)).externalWorks.find((record) => record.id === externalId),
    ).toEqual(meaningfulExternalRecord);
    await stalePage.close();

    const providerCountBeforeDetail = providerRequests.length;
    await externalDetailLink.click();
    await expect(appPage).toHaveURL(/\/works\/external\?workId=/u);
    expect(`${new URL(appPage.url()).pathname}${new URL(appPage.url()).search}`).toBe(
      canonicalExternalHref,
    );
    const externalDetail = appPage.locator(`main[data-external-work-detail='${externalId}']`);
    await expect(
      externalDetail.getByRole("heading", { level: 1, name: externalWorkTitle }),
    ).toBeVisible();
    await expect(
      externalDetail
        .getByRole("radiogroup", { name: "読書状態" })
        .getByRole("radio", { name: "読んだ", exact: true }),
    ).toBeChecked();
    await expect(
      externalDetail
        .getByRole("radiogroup", { name: "感想" })
        .getByRole("radio", { name: "最高", exact: true }),
    ).toBeChecked();
    await expect(externalDetail.getByRole("spinbutton", { name: "巻" })).toHaveValue("3");
    expect(providerRequests).toHaveLength(providerCountBeforeDetail);

    await appPage.reload();
    const reloadedExternalDetail = appPage.locator(
      `main[data-external-work-detail='${externalId}']`,
    );
    await expect(
      reloadedExternalDetail.getByRole("heading", { level: 1, name: externalWorkTitle }),
    ).toBeVisible();
    await expect(
      reloadedExternalDetail
        .getByRole("radiogroup", { name: "読書状態" })
        .getByRole("radio", { name: "読んだ", exact: true }),
    ).toBeChecked();
    expect(providerRequests).toHaveLength(providerCountBeforeDetail);

    const cleanProviderRequests: string[] = [];
    const cleanContext = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      viewport: appPage.viewportSize() ?? undefined,
    });
    await cleanContext.route(/\/api\/rakuten\/(?:search|item)(?:\?|$)/u, async (route) => {
      cleanProviderRequests.push(route.request().url());
      await route.fulfill({
        body: JSON.stringify({ error: "provider_unavailable" }),
        contentType: "application/json",
        status: 502,
      });
    });
    const cleanPage = await cleanContext.newPage();
    await cleanPage.goto(canonicalExternalHref);
    await expect(cleanPage.locator("main[data-external-detail-state='missing']")).toBeVisible();
    await expect(
      cleanPage.getByRole("heading", { level: 1, name: "作品が見つかりません" }),
    ).toBeVisible();
    expect(cleanProviderRequests).toHaveLength(0);
    await cleanContext.close();

    const duplicateExternalUrl = `${canonicalExternalHref}&workId=${encodeURIComponent(externalId)}`;
    await appPage.goto(duplicateExternalUrl);
    await expect(appPage.locator("main[data-external-detail-state='invalid']")).toBeVisible();
    await expect(
      appPage.getByRole("heading", { level: 1, name: "作品を指定できませんでした" }),
    ).toBeVisible();
    expect(providerRequests).toHaveLength(providerCountBeforeDetail);

    const corruptId = `ext:rakuten:v1:${"a".repeat(64)}`;
    const corruptTitle = "破損した外部作品";
    const corruptIsbnItemRequestsBefore = providerItemRequestCount(externalMergeIsbn);
    await putRawExternalWork(appPage, {
      id: corruptId,
      normalizedKey: '["破損した外部作品","破損作者"]',
      title: corruptTitle,
      creators: ["破損作者"],
      isbnSamples: ["9784101010021"],
      record: {
        workId: corruptId,
        readingState: "planned",
        updatedAt: "2026-08-14T00:00:00.000Z",
      },
    });
    await appPage.goto("/library");
    await appPage.getByRole("tab", { name: /^読んだ、/u }).click();
    await expect(
      appPage.getByRole("button", { name: `「${externalWorkTitle}」の記録を編集` }),
    ).toBeVisible();
    await expect(
      appPage.getByRole("button", { name: `「${corruptTitle}」の記録を編集` }),
    ).toHaveCount(0);
    expect(providerItemRequestCount(externalMergeIsbn)).toBe(corruptIsbnItemRequestsBefore);

    const corruptHref = `/works/external?workId=${encodeURIComponent(corruptId)}`;
    await appPage.goto(corruptHref);
    await expect(appPage.locator("main[data-external-detail-state='corrupt']")).toBeVisible();
    await expect(
      appPage.getByRole("heading", { level: 1, name: "作品情報を表示できません" }),
    ).toBeVisible();
    await expect(appPage.getByText(corruptTitle, { exact: true })).toHaveCount(0);
    expect(providerItemRequestCount(externalMergeIsbn)).toBe(corruptIsbnItemRequestsBefore);
  });
});

test.describe("Slice 10 data-sovereignty journey", () => {
  test("round-trips real local data and rejects invalid replacement files atomically", async ({
    browser,
    context,
    page,
  }, testInfo) => {
    test.setTimeout(300_000);
    const externalTitle = "E2E カタログ外作品 完全版 1";
    // The library keeps the work, not the listed volume (audit [35]).
    const externalWorkTitle = "E2E カタログ外作品 完全版";
    const externalCreator = "検証作者";
    const externalIsbn = "9784101010014";
    const externalNormalizedKey = '["e2e かたろぐ外作品","検証作者"]';
    const externalId =
      "ext:rakuten:v1:8f15e88b5fc3c988159efae9d61c75424802455d0d8ff057c2a2081fa668a840";
    const canonicalExternalHref = `/works/external?workId=${encodeURIComponent(externalId)}`;
    const providerCaption = "E2E のキャッシュ境界を確認する作品紹介です。";

    await context.route(/\/api\/rakuten\/(?:search|item)(?:\?|$)/u, async (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.pathname === "/api/rakuten/item") {
        const isbn = requestUrl.searchParams.get("isbn");
        expect(isbn).toMatch(/^\d{13}$/u);
        await route.fulfill({
          body: JSON.stringify({
            listing: {
              title: "E2E キャッシュ確認 1",
              author: "E2E 著者",
              publisherName: "E2E 出版社",
              isbn,
              itemCaption: providerCaption,
              itemPrice: 770,
              itemUrl: "https://books.rakuten.co.jp/rb/e2e-sovereignty-cache/",
              availability: 1,
              reviewAverage: 4.4,
              reviewCount: 11,
            },
          }),
          contentType: "application/json",
          status: 200,
        });
        return;
      }

      expect(requestUrl.pathname).toBe("/api/rakuten/search");
      if (requestUrl.searchParams.get("sort") === "sales") {
        await route.fulfill({ json: { items: [] } });
        return;
      }
      expect(requestUrl.searchParams.get("title")).toBe(externalTitle);
      await route.fulfill({
        body: JSON.stringify({
          items: [
            {
              title: externalTitle,
              author: externalCreator,
              publisherName: "E2E 出版社",
              isbn: externalIsbn,
              itemPrice: 880,
              itemUrl: "https://books.rakuten.co.jp/rb/e2e-sovereignty-external/",
              availability: 1,
              reviewAverage: 4.2,
              reviewCount: 9,
            },
          ],
        }),
        contentType: "application/json",
        status: 200,
      });
    });

    await completeKeyboardOnboarding(page);

    const firstRecommendation = page
      .locator("li[data-recommendation-work-id]:not([data-carousel-clone])")
      .first();
    const providerWorkId = await firstRecommendation.getAttribute("data-recommendation-work-id");
    expect(providerWorkId).toBeTruthy();
    await expect
      .poll(
        async () => {
          const cachedWorkIds = new Set(
            (await readProductState(page)).providerCache.map((record) => record.workId),
          );
          return providerWorkId !== null && cachedWorkIds.has(providerWorkId);
        },
        { timeout: 45_000 },
      )
      .toBe(true);
    const providerCacheBeforeDetail = (await readProductState(page)).providerCache;
    const cachedProviderWorkBeforeDetail = providerCacheBeforeDetail.find(
      (record) => record.workId === providerWorkId,
    );
    expect(cachedProviderWorkBeforeDetail).toBeTruthy();
    await openRecommendationDetail(page, providerWorkId!);
    await expect(page.locator(`main[data-work-detail-id='${providerWorkId}']`)).toBeVisible();
    const collectedCaption = catalogJson.volumes.find(
      (volume) =>
        volume.isbn === cachedProviderWorkBeforeDetail?.isbn && volume.workId === providerWorkId,
    )?.metadata?.itemCaption;
    await expect(page.locator("#work-synopsis-content")).toHaveText(
      collectedCaption?.trim() || providerCaption,
    );
    await expect
      .poll(async () =>
        (await readProductState(page)).providerCache.find(
          (record) => record.workId === providerWorkId,
        ),
      )
      .toEqual(cachedProviderWorkBeforeDetail);
    await page.goBack();
    if (new URL(page.url()).searchParams.has("preview")) await page.goBack();
    await expect(page).toHaveURL(/\/recommendations$/u);
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);

    const beforePolicyHash = await page
      .locator("main[data-recommendation-input-hash]")
      .getAttribute("data-recommendation-input-hash");
    expect(beforePolicyHash).toMatch(/^[a-f0-9]{64}$/u);

    await page.goto("/library");
    const externalSearch = await openLibrarySearch(page, externalTitle);
    await expect(externalSearch.getByText("カタログ内では見つかりませんでした。")).toBeVisible();
    await externalSearch.getByRole("button", { name: "楽天ブックスで探す" }).click();
    const externalResult = externalSearch.getByRole("listitem").filter({ hasText: externalTitle });
    await expect(externalResult).toHaveCount(1);
    await externalResult.getByRole("button", { name: "カタログ外として追加" }).click();
    await expect(
      externalSearch.getByText(`「${externalTitle}」を読みたいに追加しました。`, {
        exact: true,
      }),
    ).toBeVisible();
    await externalSearch.getByRole("button", { name: "閉じる" }).click();

    await page.getByRole("tab", { name: "読みたい" }).click();
    await page.getByRole("button", { name: `「${externalWorkTitle}」の記録を編集` }).click();
    const externalEditor = page.getByRole("dialog", { name: externalWorkTitle });
    await expect(
      externalEditor.getByRole("link", { name: "カタログ外作品の詳細を見る" }),
    ).toHaveAttribute("href", canonicalExternalHref);
    await externalEditor
      .getByRole("radiogroup", { name: "読書状態" })
      .getByText("読んだ", { exact: true })
      .click();
    await externalEditor
      .getByRole("radiogroup", { name: "感想" })
      .getByText("最高", { exact: true })
      .click();
    await externalEditor.getByText("進み具合（任意）", { exact: true }).click();
    await externalEditor.getByRole("spinbutton", { name: "巻" }).fill("3");
    await externalEditor.getByRole("button", { name: "変更を保存" }).click();
    await expect(
      externalEditor.getByText("読書記録を保存しました。", { exact: true }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        (await readProductState(page)).externalWorks.find((record) => record.id === externalId),
      )
      .toEqual(
        expect.objectContaining({
          id: externalId,
          normalizedKey: externalNormalizedKey,
          record: expect.objectContaining({
            progress: { volume: 3 },
            reaction: "favorite",
            readingState: "completed",
            workId: externalId,
          }),
        }),
      );
    await externalEditor.getByRole("button", { name: "閉じる" }).click();

    await page.goto("/settings");
    await expect(page.getByRole("heading", { level: 1, name: "設定" })).toBeVisible({
      timeout: 15_000,
    });
    const persistedBefore = await page.evaluate(() => navigator.storage.persisted());
    if (!persistedBefore) {
      await page.getByRole("button", { name: "自動削除の抑制をリクエスト", exact: true }).click();
    }
    await expect(
      page.getByText(
        /^(ブラウザは、空き容量不足による自動削除を抑えるリクエストを承認しています。|このブラウザでは保護を有効にできませんでした。定期的にエクスポートしてください。)$/u,
      ),
    ).toBeVisible();
    const persistedAfter = await page.evaluate(() => navigator.storage.persisted());
    await expect(
      page.getByText(
        persistedAfter
          ? "ブラウザは、空き容量不足による自動削除を抑えるリクエストを承認しています。"
          : "このブラウザでは保護を有効にできませんでした。定期的にエクスポートしてください。",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByText(/自動削除の抑制が承認されても、手動のデータ削除やシークレット/u),
    ).toBeVisible();
    await testInfo.attach("actual-storage-persistence", {
      body: JSON.stringify({ context: "non-persistent Chromium", persistedBefore, persistedAfter }),
      contentType: "application/json",
    });
    const verifiedPolicy = page.getByRole("switch", { name: "評価・実績を重視" });
    await expect(verifiedPolicy).not.toBeChecked();
    await verifiedPolicy.click();
    await expect(verifiedPolicy).toBeChecked();
    await expect
      .poll(async () => (await readStoredRecord(page, "profile", "policies"))?.value)
      .toEqual({
        preferCompleted: false,
        preferHidden: false,
        preferVerified: true,
        excludeIncomplete: false,
      });

    const initialState = await readProductState(page);
    expect(initialState.userWorks).toHaveLength(9);
    expect(initialState.externalWorks).toHaveLength(1);
    expect(initialState.onboardingDraft).toEqual([]);
    expect(initialState.recommendationCache).toEqual([]);
    expect(initialState.providerCache.length).toBeGreaterThan(0);
    const exported = await downloadExport(page);
    expect(Object.keys(exported.file).sort()).toEqual([
      "catalogVersion",
      "exportedAt",
      "externalWorks",
      "format",
      "onboardingDraft",
      "profile",
      "schemaVersion",
      "userWorks",
    ]);
    expect(exported.file).toMatchObject({
      format: "konocomics-export",
      schemaVersion: 1,
      userWorks: jsonNormalized(initialState.userWorks),
      externalWorks: jsonNormalized(initialState.externalWorks),
      onboardingDraft: null,
    });
    expect(exported.file.profile.policies).toEqual({
      preferCompleted: false,
      preferHidden: false,
      preferVerified: true,
      excludeIncomplete: false,
    });
    expect(exported.file.profile.onboardingCompletedAt).toBe(
      profileValues(initialState).onboardingCompletedAt,
    );
    expect(Object.hasOwn(exported.file, "recommendationCache")).toBe(false);
    expect(Object.hasOwn(exported.file, "providerCache")).toBe(false);
    expect(Object.hasOwn(exported.file, "meta")).toBe(false);

    await deleteAllDataThroughSettings(page);
    const deletedState = await readProductState(page);
    expectEmptyDataStores(deletedState);
    expectCurrentRuntimeMeta(deletedState, exported.file.catalogVersion);

    const guardedPage = await context.newPage();
    await guardedPage.goto("/recommendations");
    await expect(guardedPage).toHaveURL(/\/onboarding$/u);
    await expect(
      guardedPage.getByRole("heading", {
        level: 1,
        name: "あなたの Manga DNA を作りましょう",
      }),
    ).toBeVisible();
    await guardedPage.close();

    await openSettingsFromLanding(page);
    await selectImportFile(page, exported.filename, exported.buffer);
    await expect(page.locator('[data-import-state="ready"]')).toContainText("10 作品");
    await confirmImport(page);
    const importedState = await readProductState(page);
    expect(importedState.userWorks).toEqual(exported.file.userWorks);
    expect(importedState.externalWorks).toEqual(exported.file.externalWorks);
    expect(profileValues(importedState)).toEqual({
      adjustments: exported.file.profile.adjustments,
      onboardingCompletedAt: exported.file.profile.onboardingCompletedAt,
      policies: exported.file.profile.policies,
    });
    expect(importedState.onboardingDraft).toEqual([]);
    expect(importedState.recommendationCache).toEqual([]);
    expect(importedState.providerCache).toEqual([]);
    expectCurrentRuntimeMeta(importedState, exported.file.catalogVersion);
    await expect(page.getByRole("switch", { name: "評価・実績を重視" })).toBeChecked();

    const beforeIntroductionBypass = stateBytes(importedState);
    await page.goto("/?landing=1");
    await expect(page.locator('main[data-landing-state="introduction"]')).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: /^好みから見つける、\s*次のマンガ。$/u }),
    ).toBeVisible();
    expect(stateBytes(await readProductState(page))).toBe(beforeIntroductionBypass);

    await page.goto("/");
    await expect(page).toHaveURL(/\/recommendations$/u);
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);
    const recomputedHash = await page
      .locator("main[data-recommendation-input-hash]")
      .getAttribute("data-recommendation-input-hash");
    if (recomputedHash === null) throw new Error("The recomputed recommendation hash is missing");
    expect(recomputedHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(recomputedHash).not.toBe(beforePolicyHash);
    expect((await readProductState(page)).recommendationCache).toEqual([]);

    await page.goto("/library");
    await page.getByRole("tab", { name: "読んだ" }).click();
    await expect(page.getByRole("button", { name: "「鋼の錬金術師」の記録を編集" })).toBeVisible();
    await page.getByRole("tab", { name: /^読んだ、/u }).click();
    await page.getByRole("button", { name: `「${externalWorkTitle}」の記録を編集` }).click();
    const restoredExternalEditor = page.getByRole("dialog", { name: externalWorkTitle });
    await expect(
      restoredExternalEditor
        .getByRole("radiogroup", { name: "読書状態" })
        .getByRole("radio", { name: "読んだ", exact: true }),
    ).toBeChecked();
    await expect(
      restoredExternalEditor
        .getByRole("radiogroup", { name: "感想" })
        .getByRole("radio", { name: "最高", exact: true }),
    ).toBeChecked();
    await expect(restoredExternalEditor.getByRole("spinbutton", { name: "巻" })).toHaveValue("3");
    await expect(
      restoredExternalEditor.getByRole("link", { name: "カタログ外作品の詳細を見る" }),
    ).toHaveAttribute("href", canonicalExternalHref);
    await restoredExternalEditor.getByRole("button", { name: "閉じる" }).click();

    await page.goto("/settings");
    const beforeCorruptImport = await readProductState(page);
    const corruptId = `ext:rakuten:v1:${"a".repeat(64)}`;
    const corruptExport: DownloadedExportFile = {
      ...exported.file,
      externalWorks: exported.file.externalWorks.map((record, index) =>
        index === 0
          ? {
              ...record,
              id: corruptId,
              record: { ...record.record, workId: corruptId },
            }
          : record,
      ),
    };
    await selectImportFile(
      page,
      "konocomics-corrupt-external.json",
      Buffer.from(`${JSON.stringify(corruptExport, null, 2)}\n`),
    );
    await expect(
      page.getByRole("alert").filter({ hasText: "識別情報が壊れています" }),
    ).toContainText("識別情報が壊れています");
    await expect(page.locator('[data-import-state="ready"]')).toHaveCount(0);
    expect(stateBytes(await readProductState(page))).toBe(stateBytes(beforeCorruptImport));

    const catalogMissingWorkId = "removed-from-current-catalog-e2e";
    const mismatchExport: DownloadedExportFile = {
      ...exported.file,
      catalogVersion: `${exported.file.catalogVersion}-previous`,
      userWorks: [
        ...exported.file.userWorks,
        {
          workId: catalogMissingWorkId,
          readingState: "planned",
          updatedAt: exported.file.exportedAt,
        },
      ],
    };
    await selectImportFile(
      page,
      "konocomics-previous-catalog.json",
      Buffer.from(`${JSON.stringify(mismatchExport, null, 2)}\n`),
    );
    await expect(page.locator(".settings-import-preview__warning")).toContainText(
      "カタログのバージョンが異なります",
    );
    await confirmImport(page);
    const mismatchState = await readProductState(page);
    expect(mismatchState.userWorks).toContainEqual(
      expect.objectContaining({ workId: catalogMissingWorkId, readingState: "planned" }),
    );
    expect(mismatchState.externalWorks).toEqual(exported.file.externalWorks);
    expect(mismatchState.recommendationCache).toEqual([]);
    expect(mismatchState.providerCache).toEqual([]);
    expectCurrentRuntimeMeta(mismatchState, exported.file.catalogVersion);

    await page.goto("/library");
    const catalogMissingRow = page.locator(
      `[data-library-row-kind='catalog-missing'][data-work-id='${catalogMissingWorkId}']`,
    );
    await expect(catalogMissingRow).toBeVisible();
    await expect(catalogMissingRow).toContainText("現在のカタログ外");
    await expect(catalogMissingRow).toContainText(`作品ID: ${catalogMissingWorkId}`);

    await page.goto("/recommendations");
    await expect(
      page.locator("li[data-recommendation-work-id]:not([data-carousel-clone])"),
    ).toHaveCount(10);
    await expect(page.locator("main[data-recommendation-input-hash]")).toHaveAttribute(
      "data-recommendation-input-hash",
      recomputedHash,
    );

    const preProfileContext = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      viewport: page.viewportSize() ?? undefined,
    });
    try {
      const preProfilePage = await preProfileContext.newPage();
      const legacy: ProductState = {
        ...initialState,
        recommendationCache: ["a", "b"].map((key) => ({
          inputHash: key.repeat(64),
          plan: [{ workId: "old-recommendation" }],
        })),
        onboardingDraft: [
          {
            id: "current",
            mode: "add",
            step: 1,
            positiveEntries: [],
            negativeEntries: [],
            updatedAt: exported.file.exportedAt,
          },
        ],
        meta: [
          { key: "catalogVersion", value: exported.file.catalogVersion },
          { key: "schemaVersion", value: 2 },
        ],
      };
      await seedVersionTwo(preProfilePage, legacy);
      await preProfilePage.goto("/settings");
      await expect
        .poll(() => readProductState(preProfilePage))
        .toEqual({
          ...legacy,
          recommendationCache: [],
          meta: [legacy.meta[0], { key: "schemaVersion", value: 3 }],
        });
      await deleteAllDataThroughSettings(preProfilePage);
      await preProfilePage
        .getByRole("link", { name: "好きなマンガから始める", exact: true })
        .first()
        .click();
      await expect(preProfilePage).toHaveURL(/\/onboarding$/u);
      const draftSearch = preProfilePage.getByRole("searchbox", { name: "好きなマンガを検索" });
      await draftSearch.fill("鋼の錬金術師");
      const draftSearchResults = preProfilePage.locator(".work-search-grid");
      await expect(draftSearchResults).toBeVisible();
      const draftSelection = draftSearchResults.getByRole("button", {
        name: "鋼の錬金術師 — 好きに追加",
      });
      await expect(draftSelection).toBeVisible();
      await draftSelection.click();
      await expect
        .poll(
          async () =>
            (await readProductState(preProfilePage)).onboardingDraft[0]?.positiveEntries.length,
        )
        .toBe(1);

      await preProfilePage.goBack();
      await expect(preProfilePage.locator('main[data-landing-state="introduction"]')).toBeVisible();
      await openSettingsFromLanding(preProfilePage);
      const preProfileExport = await downloadExport(preProfilePage);
      expect(preProfileExport.file.userWorks).toEqual([]);
      expect(preProfileExport.file.externalWorks).toEqual([]);
      expect(preProfileExport.file.profile).toEqual({
        adjustments: { axes: {}, themes: {} },
        policies: {
          preferCompleted: false,
          preferHidden: false,
          preferVerified: false,
          excludeIncomplete: false,
        },
        onboardingCompletedAt: null,
      });
      expect(preProfileExport.file.onboardingDraft).toMatchObject({
        id: "current",
        mode: "firstRun",
        positiveEntries: [expect.objectContaining({ workId: "fullmetal-alchemist" })],
      });

      await deleteAllDataThroughSettings(preProfilePage);
      const deletedPreProfile = await readProductState(preProfilePage);
      expectEmptyDataStores(deletedPreProfile);
      expectCurrentRuntimeMeta(deletedPreProfile, preProfileExport.file.catalogVersion);

      await openSettingsFromLanding(preProfilePage);
      await selectImportFile(preProfilePage, preProfileExport.filename, preProfileExport.buffer);
      await confirmImport(preProfilePage);
      const restoredPreProfile = await readProductState(preProfilePage);
      expect(restoredPreProfile.userWorks).toEqual([]);
      expect(restoredPreProfile.externalWorks).toEqual([]);
      expect(restoredPreProfile.onboardingDraft).toEqual([preProfileExport.file.onboardingDraft]);
      expect(profileValues(restoredPreProfile)).toEqual({
        adjustments: preProfileExport.file.profile.adjustments,
        policies: preProfileExport.file.profile.policies,
      });
      expect(profileValues(restoredPreProfile)).not.toHaveProperty("onboardingCompletedAt");
      expect(restoredPreProfile.recommendationCache).toEqual([]);
      expect(restoredPreProfile.providerCache).toEqual([]);
      expectCurrentRuntimeMeta(restoredPreProfile, preProfileExport.file.catalogVersion);

      await preProfilePage.goto("/onboarding");
      await preProfilePage
        .getByRole("searchbox", { name: "好きなマンガを検索" })
        .fill("鋼の錬金術師");
      await expect(
        preProfilePage
          .locator(".work-search-grid")
          .getByRole("button", { name: "鋼の錬金術師 — 選択を解除" }),
      ).toHaveAttribute("aria-pressed", "true");
    } finally {
      await preProfileContext.close();
    }
  });
});
