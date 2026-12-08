import Dexie, { type Table } from "dexie";

import type { OnboardingDraft } from "@/domain/profile/onboarding";
import type { UserWorkRecord } from "@/domain/profile/types";

import {
  DATABASE_SCHEMA_VERSION,
  type ExternalWorkRecord,
  type MetaRecord,
  type ProfileRecord,
  type ProviderCacheRecord,
} from "./records";

export { DATABASE_SCHEMA_VERSION } from "./records";

export const DATABASE_NAME = "konocomics";

export const DATABASE_SCHEMA_V1 = {
  userWorks: "workId, readingState, updatedAt",
  externalWorks: "id, record.updatedAt",
  profile: "key",
  onboardingDraft: "id",
  recommendationCache: "inputHash",
  providerCache: "isbn, expiresAt",
  meta: "key",
} as const;

export const DATABASE_SCHEMA_V2 = {
  ...DATABASE_SCHEMA_V1,
  providerCache: "isbn",
} as const;

export class KonocomicsDatabase extends Dexie {
  userWorks!: Table<UserWorkRecord, string>;
  externalWorks!: Table<ExternalWorkRecord, string>;
  profile!: Table<ProfileRecord, ProfileRecord["key"]>;
  onboardingDraft!: Table<OnboardingDraft, "current">;
  // Legacy store retained for seven-store Import and deletion readback.
  recommendationCache!: Table<unknown, string>;
  providerCache!: Table<ProviderCacheRecord, string>;
  meta!: Table<MetaRecord, MetaRecord["key"]>;

  constructor(name = DATABASE_NAME) {
    super(name);
    this.version(1).stores(DATABASE_SCHEMA_V1);
    this.version(2).stores(DATABASE_SCHEMA_V2);
    this.version(DATABASE_SCHEMA_VERSION)
      .stores(DATABASE_SCHEMA_V2)
      .upgrade((transaction) => transaction.table("recommendationCache").clear());
  }
}
