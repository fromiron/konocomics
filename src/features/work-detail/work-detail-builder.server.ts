import { createWorkDetailBuilder } from "../../../scripts/catalog/work-detail-assets";
import catalogJson from "@/data/generated/catalog-v1.json";
import contextJson from "@/data/generated/recommendation-context-v1.json";
import { catalogV1Schema } from "@/domain/catalog/schema";
import { recommendationContextSchema } from "@/domain/recommendation/context-schema";

// The prerender and the public JSON use the same projection. This module is server-only.
export const buildWorkDetail = createWorkDetailBuilder(
  catalogV1Schema.parse(catalogJson),
  recommendationContextSchema.parse(contextJson),
);
