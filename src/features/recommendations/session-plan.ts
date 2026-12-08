import { RecommendationPlanWorkerClient } from "./recommendation-plan-worker-client";

let client: RecommendationPlanWorkerClient | null = null;

/** Keep the tab's bounded plan cache in its Worker across detail round trips. */
export function sessionRecommendationWorker() {
  return (client ??= new RecommendationPlanWorkerClient());
}

export function resetSessionPlan() {
  client?.terminate();
  client = null;
}
