import type {
  ProfileAdjustments,
  RecommendationPolicies,
  UserWorkRecord,
} from "@/domain/profile/types";
import type { ExternalWorkId } from "@/domain/catalog/external-work";

export const DATABASE_SCHEMA_VERSION = 3 as const;

export type ExternalWorkRecord = {
  id: ExternalWorkId;
  normalizedKey: string;
  title: string;
  creators: string[];
  isbnSamples: string[];
  coverUrl?: string;
  record: UserWorkRecord;
};

export type ProfileRecord =
  | { key: "adjustments"; value: ProfileAdjustments }
  | { key: "policies"; value: RecommendationPolicies }
  | { key: "onboardingCompletedAt"; value: string };

export type ProviderCacheRecord = {
  workId: string;
  provider: "rakuten";
  isbn: string;
  imageUrl?: string;
  itemUrl?: string;
  affiliateUrl?: string;
  chirayomiUrl?: string;
  itemCaption?: string;
  publisherName?: string;
  salesDate?: string;
  itemPrice?: number;
  availability?: 1 | 2 | 3 | 4 | 5 | 6;
  reviewAverage?: number;
  reviewCount?: number;
  fetchedAt: string;
  commercialExpiresAt: string;
  metadataExpiresAt: string;
};

export type MetaRecord =
  | { key: "schemaVersion"; value: 1 | 2 | typeof DATABASE_SCHEMA_VERSION }
  | { key: "catalogVersion"; value: string };
