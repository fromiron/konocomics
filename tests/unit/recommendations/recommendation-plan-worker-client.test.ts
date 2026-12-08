import { afterEach, describe, expect, it, vi } from "vitest";

import catalogJson from "@/data/generated/catalog-v1.json";
import contextJson from "@/data/generated/recommendation-context-v1.json";
import { catalogV1Schema } from "@/domain/catalog/schema";
import { recommendationContextSchema } from "@/domain/recommendation/context-schema";
import { buildRecommendationPlan } from "@/domain/recommendation/rank";
import { selectRecommendationPlanEntries } from "@/domain/recommendation/ordering";
import { buildRuntimeAssets } from "../../../scripts/catalog/runtime-assets";
import type { RecommendationInput } from "@/domain/recommendation/types";
import { projectRecommendationScreen } from "@/features/recommendations/recommendation-screen";
import type { CatalogManifest } from "@/features/catalog/catalog-assets-schema";
import { RecommendationPlanWorkerClient } from "@/features/recommendations/recommendation-plan-worker-client";
import type {
  RecommendationPlanWorkerRequest,
  RecommendationPlanWorkerResponse,
} from "@/features/recommendations/recommendation-plan-worker-protocol";

const input: RecommendationInput = {
  catalog: {
    schemaVersion: 1,
    catalogVersion: "test",
    factorDictionaryVersion: "v1",
    works: [],
    volumes: [],
    representativeVolumeByWorkId: {},
  },
  context: {
    constraintByWorkId: {},
    marketSnapshot: { catalogVersion: "test", catalogAverageRating: 0, byWorkId: {} },
  },
  records: [],
  adjustments: { axes: {}, themes: {} },
  policies: {
    preferCompleted: false,
    preferHidden: false,
    preferVerified: false,
    excludeIncomplete: false,
  },
};

const query = { mood: null, excludedWorkIds: [], dismissedWorkIds: [] };
const manifest: CatalogManifest = {
  schemaVersion: 1,
  catalogVersion: "test",
  root: "a".repeat(64),
  eligibilityRoot: "c".repeat(64),
  recommendationRoot: "b".repeat(64),
  workCount: 0,
  catalogAverageRating: 0,
};

class TestWorker {
  static instances: TestWorker[] = [];
  onmessage: ((event: MessageEvent<RecommendationPlanWorkerResponse>) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  readonly messages: RecommendationPlanWorkerRequest[] = [];
  terminated = false;

  constructor() {
    TestWorker.instances.push(this);
  }

  postMessage(message: RecommendationPlanWorkerRequest) {
    this.messages.push(message);
  }

  respond(response: RecommendationPlanWorkerResponse) {
    this.onmessage?.(new MessageEvent("message", { data: response }));
  }

  crash() {
    this.onerror?.();
  }

  terminate() {
    this.terminated = true;
  }
}

afterEach(() => {
  TestWorker.instances = [];
  vi.unstubAllGlobals();
});

describe("RecommendationPlanWorkerClient", () => {
  it("sends only the manifest and reader inputs, and retries from a clean worker after a crash", async () => {
    vi.stubGlobal("Worker", TestWorker);
    const client = new RecommendationPlanWorkerClient();
    const view = projectRecommendationScreen(input, [], query);
    const first = client.screen(manifest, input, query);
    const worker = TestWorker.instances[0]!;
    const request = worker.messages[0]!;
    expect(request).toMatchObject({ type: "screen", manifest, query });
    if (request.type !== "screen" || !request.input) throw new Error("Expected screen request");
    expect(Object.keys(request.input).sort()).toEqual(["adjustments", "policies", "records"]);
    worker.respond({ type: "screen-result", requestId: request.requestId, screen: view });
    await expect(first).resolves.toEqual(view);

    const failures = Promise.allSettled([
      client.screen(manifest, input, query),
      client.profile(manifest, input),
    ]);
    expect(worker.messages[1]).not.toHaveProperty("input");
    worker.crash();
    expect(await failures).toEqual(
      Array.from({ length: 2 }, () => ({
        status: "rejected",
        reason: expect.objectContaining({ message: "Recommendation worker crashed" }),
      })),
    );
    expect(worker.terminated).toBe(true);

    const retry = client.screen(manifest, input, query);
    const retryWorker = TestWorker.instances[1]!;
    const retryRequest = retryWorker.messages[0]!;
    expect(retryRequest.manifest).toEqual(manifest);
    expect(retryRequest).toHaveProperty("input.records", []);
    retryWorker.respond({ type: "screen-result", requestId: retryRequest.requestId, screen: view });
    await expect(retry).resolves.toEqual(view);
    client.terminate();
  });

  it("resolves a deep-linked candidate from the full Worker plan and returns only visible card data", async () => {
    const catalog = catalogV1Schema.parse(catalogJson);
    const context = recommendationContextSchema.parse(contextJson);
    const records = catalog.works
      .filter((work) => work.eligibility.recommendationEligible)
      .slice(0, 5)
      .map((work) => ({
        workId: work.id,
        readingState: "completed" as const,
        reaction: "liked" as const,
        updatedAt: "2026-10-01T00:00:00Z",
      }));
    const dynamic = { records, policies: input.policies, adjustments: input.adjustments };
    const plan = buildRecommendationPlan({ catalog, context, ...dynamic });
    const expectedTop = selectRecommendationPlanEntries(plan, dynamic.policies).map(
      ({ workId }) => workId,
    );
    const deepCandidate = plan.at(-1)!;
    const runtime = buildRuntimeAssets(catalog, context);
    vi.stubGlobal(
      "fetch",
      async (url: string) =>
        new Response(runtime.assets.get(url.split("/").at(-1)!.replace(".json", ""))),
    );
    const listeners = new EventTarget();
    const scope = Object.assign(listeners, {
      postMessage: (data: RecommendationPlanWorkerResponse) =>
        listeners.dispatchEvent(new MessageEvent("response", { data })),
    });
    vi.stubGlobal("self", scope);
    await import("@/features/recommendations/recommendation-plan.worker");
    const response = new Promise<RecommendationPlanWorkerResponse>((resolve) =>
      listeners.addEventListener(
        "response",
        (event) => resolve((event as MessageEvent<RecommendationPlanWorkerResponse>).data),
        { once: true },
      ),
    );
    listeners.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type: "screen",
          requestId: 1,
          manifest: runtime.manifest,
          input: dynamic,
          query: { ...query, previewWorkId: deepCandidate.workId },
        } satisfies RecommendationPlanWorkerRequest,
      }),
    );
    const reply = await response;
    if (reply.type !== "screen-result") throw new Error(JSON.stringify(reply));
    const view = reply.screen;
    expect(view.featuredEntries.map(({ work }) => work.id)).toEqual(expectedTop);
    expect(view.previewEntry?.work.id).toBe(deepCandidate.workId);
    const visibleItems = [
      ...view.featuredEntries,
      ...view.rankingEntries,
      ...view.discoveryEntries,
      ...view.lensShelves.flatMap((shelf) => shelf.items),
      view.previewEntry!,
    ];
    const visibleIds = new Set(visibleItems.map((item) => item.work.id));
    expect(visibleItems.every((item) => item.confidenceLabel !== "")).toBe(true);
    expect(view.featuredEntries[0]).not.toHaveProperty("explanation");
    expect(view.previewEntry?.leadReason).toEqual(
      view.previewEntry?.explanation.positiveReasons[0],
    );
    expect(visibleIds.size).toBeLessThanOrEqual(51);
    expect(view.featuredEntries[0]?.entry).not.toHaveProperty("contributions");
    expect(view.featuredEntries[0]?.work).not.toHaveProperty("axes");
  });
});
