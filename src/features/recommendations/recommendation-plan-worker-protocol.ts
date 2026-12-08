import type { CatalogV1, GenreTag, Work } from "@/domain/catalog/types";
import type {
  TasteExplanationSentence,
  TasteRecommendationExplanation,
} from "@/domain/explanation/types";
import type { DnaTopPreference } from "@/domain/profile/dna-summary";
import type {
  PopularBookIdentity,
  PopularCatalogMatches,
} from "@/features/discovery/popular-catalog";
import type { RecommendationMood } from "@/domain/recommendation/mood";
import type { RecommendationInput, RecommendationPlanEntry } from "@/domain/recommendation/types";
import type { CatalogManifest } from "@/features/catalog/catalog-assets-schema";
import type { RecommendationCoverTarget } from "./recommendation-cover-targets";

export type RecommendationDynamicInput = Pick<
  RecommendationInput,
  "records" | "adjustments" | "policies"
>;

export type RecommendationScreenQuery = Readonly<{
  genre?: GenreTag;
  mood: RecommendationMood | null;
  dismissedWorkIds: readonly string[];
  excludedWorkIds: readonly string[];
  survivorWorkIds?: readonly string[];
  previewWorkId?: string;
}>;

export type RecommendationScreenEntry = Pick<RecommendationPlanEntry, "workId">;
export type RecommendationScreenWork = Pick<
  Work,
  "id" | "title" | "creators" | "status" | "genres"
>;
export type RecommendationScreenItem = {
  entry: RecommendationScreenEntry;
  leadReason?: TasteExplanationSentence;
  confidenceLabel: string;
  work: RecommendationScreenWork;
};

export type RecommendationScreenResult = {
  visibleEntries: RecommendationScreenEntry[];
  displayedEntries: RecommendationScreenEntry[];
  renderedEntries: RecommendationScreenEntry[];
  featuredEntries: RecommendationScreenItem[];
  discoveryEntries: RecommendationScreenItem[];
  rankingEntries: RecommendationScreenItem[];
  lensShelves: {
    key: string;
    variant: "anchor" | "factor";
    navigationLabel: string;
    title: string;
    items: RecommendationScreenItem[];
  }[];
  previewEntry: (RecommendationScreenItem & { explanation: TasteRecommendationExplanation }) | null;
  previewMatchesMood: boolean;
  moodCandidateCount: number;
  titleById: Map<string, string>;
  volumeCounts: Map<string, number>;
  coverTargets: RecommendationCoverTarget[];
};

export type TastePreviewInput = RecommendationDynamicInput & {
  baselineAdjustments: RecommendationInput["adjustments"];
};
export type TastePreviewResult = Readonly<{
  before: RecommendationPlanEntry[];
  after: RecommendationPlanEntry[];
  catalog: CatalogV1;
}>;
export type RecommendationScreenProfile = {
  inputHash: string;
  analyzedWorkCount: number;
  negativeWorkCount: number;
  excludedWorkCount: number;
  topPreferences: Pick<DnaTopPreference, "kind" | "factorId">[];
};
export type RecommendationPlanWorkerRequest = (
  | { type: "preview"; input: TastePreviewInput }
  | { type: "screen"; input?: RecommendationDynamicInput; query: RecommendationScreenQuery }
  | { type: "profile"; input: RecommendationDynamicInput }
  | { type: "discovery"; items: readonly PopularBookIdentity[]; recordedWorkIds: readonly string[] }
) & { requestId: number; manifest: CatalogManifest };

export type RecommendationPlanWorkerResponse = (
  | { type: "preview-result"; preview: TastePreviewResult }
  | { type: "screen-result"; screen: RecommendationScreenResult }
  | { type: "profile-result"; profile: RecommendationScreenProfile }
  | { type: "discovery-result"; matches: PopularCatalogMatches }
  | { type: "error"; message: string }
) & { requestId: number };
