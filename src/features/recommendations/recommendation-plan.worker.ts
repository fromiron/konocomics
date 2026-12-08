/// <reference lib="webworker" />
import { buildRecommendationPlanSteps } from "@/domain/recommendation/rank";
import { selectRecommendationPlanEntries } from "@/domain/recommendation/ordering";
import { serializeRecommendationInput } from "@/domain/recommendation/input-hash";
import type { RecommendationInput, RecommendationPlanEntry } from "@/domain/recommendation/types";
import { loadCompleteCatalog, type CatalogSelection } from "@/features/catalog/catalog-assets";
import type { CatalogManifest } from "@/features/catalog/catalog-assets-schema";
import { lookupPopularCatalog } from "@/features/discovery/popular-catalog";
import type {
  RecommendationDynamicInput,
  RecommendationPlanWorkerRequest,
  RecommendationPlanWorkerResponse,
  RecommendationScreenResult,
} from "./recommendation-plan-worker-protocol";
import {
  createRecommendationScreenProfile,
  projectRecommendationScreen,
} from "./recommendation-screen";

const workerScope = self as DedicatedWorkerGlobalScope;
let assets: { key: string; promise: Promise<CatalogSelection> } | undefined;
let latestPreview = 0;
let latestScreen = 0;
// Screen queries reference the last screen input on this Worker, independently of newer
// profile checks (the reader may still be looking at a stale list until pressing Update).
let screenInput: { dynamic: RecommendationDynamicInput; key?: string } | undefined;
let activePlan:
  { key: string; wanted: () => boolean; promise: Promise<RecommendationPlanEntry[]> } | undefined;
let lastScreen:
  | { plan: RecommendationPlanEntry[]; query: string; result: RecommendationScreenResult }
  | undefined;
const previews = new Map<string, RecommendationPlanEntry[]>();
const WORKER_SLICE_MS = 8;

function completeCatalog(manifest: CatalogManifest) {
  const key = JSON.stringify(manifest);
  if (assets?.key !== key) {
    activePlan = undefined;
    if (screenInput) screenInput.key = undefined;
    lastScreen = undefined;
    previews.clear();
    const promise = loadCompleteCatalog(manifest);
    assets = { key, promise };
    void promise.catch(() => {
      if (assets?.promise === promise) assets = undefined;
    });
  }
  return assets.promise;
}

function ensureCurrent(current: boolean) {
  if (!current) throw new Error("Recommendation request superseded");
}

async function calculate(input: RecommendationInput, isCurrent: () => boolean) {
  const steps = buildRecommendationPlanSteps(input);
  let sliceStarted = performance.now();
  let next = steps.next();
  while (!next.done) {
    if (performance.now() - sliceStarted >= WORKER_SLICE_MS) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      ensureCurrent(isCurrent());
      sliceStarted = performance.now();
    }
    next = steps.next();
  }
  return next.value;
}

function rankedPlan(input: RecommendationInput, key: string, wanted: () => boolean) {
  if (activePlan?.key === key) {
    activePlan.wanted = wanted;
    return activePlan.promise;
  }
  lastScreen = undefined;
  const promise: Promise<RecommendationPlanEntry[]> = calculate(
    input,
    () => activePlan?.promise === promise && activePlan.wanted(),
  );
  activePlan = { key, wanted, promise };
  void promise.catch(() => {
    if (activePlan?.promise === promise) activePlan = undefined;
  });
  return promise;
}

async function previewFor(input: RecommendationInput, current: () => boolean) {
  ensureCurrent(current());
  const key = serializeRecommendationInput(input);
  const cached = previews.get(key);
  if (cached !== undefined) return cached;
  const plan = await rankedPlan(input, key, current);
  ensureCurrent(current());
  const result = selectRecommendationPlanEntries(plan, input.policies).slice(0, 4);
  previews.set(key, result);
  if (previews.size > 4) previews.delete(previews.keys().next().value!);
  return result;
}

async function run(
  request: RecommendationPlanWorkerRequest,
): Promise<RecommendationPlanWorkerResponse> {
  const { requestId } = request;
  const full = await completeCatalog(request.manifest);
  switch (request.type) {
    case "profile":
      return {
        type: "profile-result",
        requestId,
        profile: await createRecommendationScreenProfile({ ...full, ...request.input }),
      };
    case "discovery":
      return {
        type: "discovery-result",
        requestId,
        matches: lookupPopularCatalog(full.catalog, request.items, request.recordedWorkIds),
      };
    case "screen": {
      ensureCurrent(latestScreen === requestId);
      if (!screenInput) throw new Error("Missing recommendation screen input");
      const input = { ...full, ...screenInput.dynamic };
      screenInput.key ??= serializeRecommendationInput(input);
      const plan = await rankedPlan(input, screenInput.key, () => latestScreen === requestId);
      ensureCurrent(latestScreen === requestId);
      const query = JSON.stringify(request.query);
      if (lastScreen?.plan !== plan || lastScreen.query !== query) {
        lastScreen = {
          plan,
          query,
          result: projectRecommendationScreen(input, plan, request.query),
        };
      }
      return { type: "screen-result", requestId, screen: lastScreen.result };
    }
    case "preview": {
      const current = () => latestPreview === requestId;
      ensureCurrent(current());
      const before = await previewFor(
        { ...full, ...request.input, adjustments: request.input.baselineAdjustments },
        current,
      );
      const after = await previewFor({ ...full, ...request.input }, current);
      ensureCurrent(current());
      const ids = new Set([...before, ...after].map((entry) => entry.workId));
      const catalog = {
        ...full.catalog,
        works: full.catalog.works.filter((work) => ids.has(work.id)),
        volumes: full.catalog.volumes.filter((volume) => ids.has(volume.workId)),
        representativeVolumeByWorkId: Object.fromEntries(
          Object.entries(full.catalog.representativeVolumeByWorkId).filter(([id]) => ids.has(id)),
        ),
      };
      return { type: "preview-result", requestId, preview: { before, after, catalog } };
    }
  }
}

workerScope.addEventListener("message", (event: MessageEvent<RecommendationPlanWorkerRequest>) => {
  const request = event.data;
  if (request.type === "preview") latestPreview = request.requestId;
  if (request.type === "screen") {
    latestScreen = request.requestId;
    if (request.input !== undefined) screenInput = { dynamic: request.input };
  }
  if (request.type === "profile" || request.type === "screen") latestPreview = 0;
  void run(request).then(
    (response) => workerScope.postMessage(response),
    (error: unknown) =>
      workerScope.postMessage({
        type: "error",
        requestId: request.requestId,
        message: error instanceof Error ? error.message : "Recommendation calculation failed",
      } satisfies RecommendationPlanWorkerResponse),
  );
});
