import type {
  PopularBookIdentity,
  PopularCatalogMatches,
} from "@/features/discovery/popular-catalog";
import type { CatalogManifest } from "@/features/catalog/catalog-assets-schema";

import type {
  RecommendationScreenProfile,
  RecommendationDynamicInput,
  RecommendationPlanWorkerRequest,
  RecommendationPlanWorkerResponse,
  RecommendationScreenQuery,
  RecommendationScreenResult,
  TastePreviewInput,
  TastePreviewResult,
} from "./recommendation-plan-worker-protocol";

type PendingRequest = {
  resolve: (response: RecommendationPlanWorkerResponse) => void;
  reject: (error: Error) => void;
};

function readerInput({
  records,
  policies,
  adjustments,
}: RecommendationDynamicInput): RecommendationDynamicInput {
  return {
    records: records.map(
      ({ workId, readingState, updatedAt, reaction, negativeReasons, droppedReasons }) => ({
        workId,
        readingState,
        updatedAt,
        reaction,
        negativeReasons,
        droppedReasons,
      }),
    ),
    policies,
    adjustments,
  };
}

export class RecommendationPlanWorkerClient {
  private worker: Worker | null = null;
  private nextRequestId = 1;
  private screenInput: RecommendationDynamicInput | null = null;
  private readonly pending = new Map<number, PendingRequest>();

  async screen(
    manifest: CatalogManifest,
    input: RecommendationDynamicInput,
    query: RecommendationScreenQuery,
  ): Promise<RecommendationScreenResult> {
    const previous = this.screenInput;
    const reuse =
      this.worker !== null &&
      previous?.records === input.records &&
      previous.adjustments === input.adjustments &&
      previous.policies === input.policies;
    this.screenInput = {
      records: input.records,
      adjustments: input.adjustments,
      policies: input.policies,
    };
    const response = await this.send({
      type: "screen",
      requestId: this.nextRequestId++,
      manifest,
      ...(reuse ? {} : { input: readerInput(input) }),
      query,
    });
    if (response.type !== "screen-result")
      throw new Error("Unexpected recommendation screen response");
    return response.screen;
  }

  async preview(manifest: CatalogManifest, input: TastePreviewInput): Promise<TastePreviewResult> {
    const response = await this.send({
      type: "preview",
      requestId: this.nextRequestId++,
      manifest,
      input: { ...readerInput(input), baselineAdjustments: input.baselineAdjustments },
    });
    if (response.type !== "preview-result") throw new Error("Unexpected taste preview response");
    return response.preview;
  }

  async profile(
    manifest: CatalogManifest,
    input: RecommendationDynamicInput,
  ): Promise<RecommendationScreenProfile> {
    const response = await this.send({
      type: "profile",
      requestId: this.nextRequestId++,
      manifest,
      input: readerInput(input),
    });
    if (response.type !== "profile-result")
      throw new Error("Unexpected recommendation profile response");
    return response.profile;
  }

  async discoveryMatches(
    manifest: CatalogManifest,
    items: readonly PopularBookIdentity[],
    recordedWorkIds: readonly string[],
  ): Promise<PopularCatalogMatches> {
    if (items.length === 0) return { matches: {}, excludedIsbns: [] };
    const response = await this.send({
      type: "discovery",
      requestId: this.nextRequestId++,
      manifest,
      items,
      recordedWorkIds,
    });
    if (response.type !== "discovery-result") throw new Error("Unexpected discovery response");
    return response.matches;
  }

  private send(request: RecommendationPlanWorkerRequest) {
    if (typeof Worker === "undefined") throw new Error("Recommendation Worker is unavailable");
    const worker = this.worker ?? this.createWorker();
    return new Promise<RecommendationPlanWorkerResponse>((resolve, reject) => {
      this.pending.set(request.requestId, { resolve, reject });
      try {
        worker.postMessage(request);
      } catch (error) {
        this.reset(error instanceof Error ? error : new Error("Recommendation worker failed"));
      }
    });
  }

  terminate() {
    this.reset(new Error("Recommendation worker terminated"));
  }

  private createWorker() {
    const worker = new Worker(new URL("./recommendation-plan.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (event: MessageEvent<RecommendationPlanWorkerResponse>) => {
      const response = event.data;
      const pending = this.pending.get(response.requestId);
      if (pending === undefined) return;
      this.pending.delete(response.requestId);
      if (response.type === "error") pending.reject(new Error(response.message));
      else pending.resolve(response);
    };
    worker.onerror = () => this.reset(new Error("Recommendation worker crashed"));
    worker.onmessageerror = () => this.reset(new Error("Recommendation worker response failed"));
    this.worker = worker;
    return worker;
  }

  private reset(error: Error) {
    const worker = this.worker;
    this.worker = null;
    this.screenInput = null;
    if (worker !== null) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    }
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
  }
}
