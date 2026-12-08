import contextJson from "@/data/generated/recommendation-context-v1.json";
import type { RecommendationContext } from "@/domain/recommendation/types";

/**
 * Part of the build, not an external input: the build parses this file with
 * `recommendationContextSchema` (vite.config.ts) and a unit test keeps that parse a no-op, so
 * the browser does not validate it again.
 */
export const bundledRecommendationContext = contextJson as RecommendationContext;
