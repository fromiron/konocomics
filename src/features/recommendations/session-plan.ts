import type { RecommendationPlanEntry } from "@/domain/recommendation/types";

/**
 * The last plan shown in this page session. A plan is a pure function of its input hash, so
 * returning to the screen reuses it instead of reading and validating megabytes from storage
 * again. Memory only; reload, Import and full deletion clear it.
 */
export type SessionPlan = Readonly<{ inputHash: string; plan: RecommendationPlanEntry[] }>;

let remembered: SessionPlan | null = null;

export function recallSessionPlan(inputHash: string): SessionPlan | null {
  return remembered?.inputHash === inputHash ? remembered : null;
}

export function rememberSessionPlan(next: SessionPlan) {
  remembered = next;
}

export function resetSessionPlan() {
  remembered = null;
}
