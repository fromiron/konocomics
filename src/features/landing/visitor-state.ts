import { usePersonalProfile } from "@/features/catalog/personal-catalog-provider";
import { usePersistence } from "@/infrastructure/db";

import type { LandingVisitorState } from "./home-hero";

/**
 * Where the visitor stands, read from local state without changing it. Until storage and the
 * profile check have answered it is "pending", so the action never shows a guess first and then
 * changes under the visitor (03 §1, 2026-12-10 audit [17]).
 */
export function useLandingVisitorState(): LandingVisitorState {
  const { onboardingCompletedAt, onboardingDraft } = usePersistence();
  const { hasProfile, error } = usePersonalProfile();
  return (hasProfile === undefined && !error) || onboardingCompletedAt === undefined
    ? "pending"
    : hasProfile === true
      ? "profile"
      : onboardingCompletedAt !== null
        ? "recovery"
        : (onboardingDraft?.positiveEntries.length ?? 0) > 0
          ? "resume"
          : "new";
}
