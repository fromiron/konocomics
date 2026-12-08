import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { describe, expect, it } from "vitest";

import catalogJson from "@/data/generated/catalog-v1.json";
import catalogIdentityJson from "@/data/generated/catalog-identity-v1.json";
import landingJson from "@/data/generated/landing-v1.json";
import contextJson from "@/data/generated/recommendation-context-v1.json";
import { parseExternalWorkId } from "@/domain/catalog/external-work";
import { catalogV1Schema } from "@/domain/catalog/schema";
import { recommendationContextSchema } from "@/domain/recommendation/context-schema";
import { landingProjectionSchema } from "@/features/landing/landing-types";
import { parseCurrentCatalogIdentity } from "@/infrastructure/db";
import {
  externalWorkSearchSchema,
  landingSearchSchema,
  librarySearchSchema,
  onboardingSearchSchema,
  recommendationsSearchSchema,
  settingsSearchSchema,
  tasteSearchSchema,
} from "@/lib/route-search";
import { prerenderPaths } from "../../../vite.config";

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const externalWorkId = parseExternalWorkId(`ext:rakuten:v1:${"a".repeat(64)}`);
const clientOnlyRoutes = [
  "src/routes/onboarding.tsx",
  "src/routes/taste.tsx",
  "src/routes/recommendations.tsx",
  "src/routes/library.tsx",
  "src/routes/settings.tsx",
  "src/routes/works/external.tsx",
  "src/routes/share.tsx",
] as const;
const fixedPrerenderPaths = [
  "/",
  "/onboarding",
  "/taste",
  "/recommendations",
  "/library",
  "/settings",
  "/works/external",
  "/share",
  "/about",
] as const;
const routedSearchCases = [
  {
    parse: (input: unknown) => recommendationsSearchSchema.parse(input),
    valid: {
      mood: "warm",
      preview: "monster",
      genre: "fantasy",
      sort: "recommended",
      shelf: "top_10",
    },
    malformed: {
      mood: "invalid",
      preview: ["monster"],
      genre: ["fantasy"],
      sort: ["recommended"],
      shelf: ["top_10"],
    },
    malformedDefault: {
      mood: undefined,
      preview: undefined,
      genre: undefined,
      sort: undefined,
      shelf: undefined,
    },
  },
  {
    parse: (input: unknown) => librarySearchSchema.parse(input),
    valid: { state: "dropped", q: "monster", sort: "title", view: "grid", favorite: "1", page: 2 },
    malformed: {
      state: ["dropped"],
      q: ["monster"],
      sort: ["title"],
      view: ["grid"],
      favorite: ["1"],
      page: ["2"],
    },
    malformedDefault: {
      state: undefined,
      q: undefined,
      sort: undefined,
      view: undefined,
      favorite: undefined,
      page: undefined,
    },
  },
  {
    parse: (input: unknown) => settingsSearchSchema.parse(input),
    valid: { section: "data" },
    malformed: { section: ["data"] },
    malformedDefault: { section: undefined },
  },
] as const;

const contracts = [
  {
    name: "keeps the legacy landing and reveal flags typed for string and numeric router input",
    verify: () => {
      expect(landingSearchSchema.parse({ landing: "1" })).toEqual({ landing: "1" });
      expect(landingSearchSchema.parse({ landing: 1 })).toEqual({ landing: "1" });
      expect(tasteSearchSchema.parse({ reveal: "1" }).reveal).toBe("1");
      expect(tasteSearchSchema.parse({ reveal: 1 }).reveal).toBe("1");
      expect(librarySearchSchema.parse({ favorite: 1 }).favorite).toBe("1");
      expect(librarySearchSchema.parse({ favorite: "yes" }).favorite).toBeUndefined();
      expect(librarySearchSchema.parse({ page: "2" }).page).toBe(2);
      for (const page of [1, 0, -1, 2.5, "2.5", "all", true]) {
        expect(librarySearchSchema.parse({ page }).page).toBeUndefined();
      }
    },
  },
  {
    name: "defaults malformed and repeated search values without throwing",
    verify: () => {
      expect(landingSearchSchema.parse({ landing: ["1", "1"] })).toEqual({
        landing: undefined,
      });
      expect(tasteSearchSchema.parse({ reveal: "yes", mode: ["adjust"] })).toEqual({
        mode: undefined,
        group: undefined,
        reveal: undefined,
      });
      expect(onboardingSearchSchema.parse({ q: ["monster"], genre: "unknown" })).toEqual({
        q: undefined,
        genre: undefined,
        shelf: undefined,
      });
      expect(
        externalWorkSearchSchema.parse({ workId: [externalWorkId, externalWorkId] }).workId,
      ).toBeUndefined();
      for (const { malformed, malformedDefault, parse, valid } of routedSearchCases) {
        expect(parse(valid)).toEqual(valid);
        expect(parse({})).toEqual({});
        expect(parse(malformed)).toEqual(malformedDefault);
      }
      // Existing reading links preserve the explicitly recorded state.
      expect(librarySearchSchema.parse({ state: "reading" }).state).toBe("reading");
    },
  },
  {
    name: "keeps IndexedDB routes client-only while public and bundled work routes retain SSR",
    verify: () => {
      for (const route of clientOnlyRoutes) {
        expect(source(route)).toMatch(/\bssr:\s*false\b/u);
        expect(source(route)).toContain("validateSearch:");
      }
      for (const route of ["src/routes/index.tsx", "src/routes/works/$workId.tsx"]) {
        expect(source(route)).not.toMatch(/\bssr:\s*false\b/u);
        expect(source(route)).toContain("validateSearch:");
      }
      const rootRoute = source("src/routes/__root.tsx");
      expect(rootRoute).toContain("errorComponent:");
      expect(rootRoute).toContain("notFoundComponent:");
      expect(rootRoute).toContain("pendingComponent:");
      expect(source("src/routes/works/$workId.tsx")).toContain("throw notFound()");
    },
  },
  {
    name: "prerenders the eight fixed shells and every bundled work path",
    verify: () => {
      expect(catalogJson.works.length).toBeGreaterThanOrEqual(1_000);
      expect(new Set(catalogJson.works.map((work) => work.id))).toHaveLength(
        catalogJson.works.length,
      );

      const expectedPaths = [
        ...fixedPrerenderPaths,
        ...catalogJson.works.map((work) => `/works/${encodeURIComponent(work.id)}`),
      ];
      expect(prerenderPaths).toHaveLength(expectedPaths.length);
      expect(new Set(prerenderPaths)).toEqual(new Set(expectedPaths));
    },
  },
  {
    name: "keeps common routes on small generated projections instead of the full Catalog",
    verify: () => {
      for (const path of [
        "src/routes/__root.tsx",
        "src/routes/index.tsx",
        "src/routes/settings.tsx",
        "src/routes/works/$workId.tsx",
        "src/components/nav/app-shell.tsx",
        "src/features/landing/landing-flow.tsx",
      ]) {
        expect(source(path)).not.toContain("@/data/generated/catalog-v1.json");
      }

      const identity = parseCurrentCatalogIdentity(catalogIdentityJson);
      expect(identity.catalogVersion).toBe(catalogJson.catalogVersion);
      expect(identity.workIds).toEqual(catalogJson.works.map((work) => work.id));
      expect(identity.profileWorkIds).toEqual(
        catalogJson.works
          .filter((work) => work.eligibility.recommendationEligible)
          .map((work) => work.id),
      );
      expect(landingProjectionSchema.parse(landingJson).catalogVersion).toBe(
        catalogJson.catalogVersion,
      );
      for (const route of ["src/routes/recommendations.tsx", "src/routes/works/$workId.tsx"]) {
        expect(source(route)).not.toMatch(
          /BundledCatalogProvider|StaticAssetCatalogProvider|useCatalogIdentity/u,
        );
      }
      expect(source("src/features/recommendations/recommendation-plan.worker.ts")).toContain(
        "loadCompleteCatalog",
      );
      expect(source("src/routes/works/$workId.tsx")).toContain("loadWorkDetail");
      expect(source("src/routes/__root.tsx")).not.toContain(
        "@/data/generated/catalog-identity-v1.json",
      );
      expect(source("src/routes/taste.tsx")).toContain("<PersonalTasteCatalogProvider>");
      expect(source("src/features/taste/taste-flow.tsx")).not.toContain("buildRecommendationPlan");
      expect(source("src/features/taste/taste-flow.tsx")).not.toContain(
        "recommendation-context-v1.json",
      );
    },
  },
  {
    // The browser reads these bundled files without parsing them again (05 §2).
    name: "keeps schema parsing a no-op for the bundled Catalog and context",
    verify: () => {
      expect(isDeepStrictEqual(catalogV1Schema.parse(catalogJson), catalogJson)).toBe(true);
      expect(isDeepStrictEqual(recommendationContextSchema.parse(contextJson), contextJson)).toBe(
        true,
      );
    },
  },
] as const;

describe("TanStack route contract", () => {
  it.each(contracts)("$name", ({ verify }) => verify());
});
