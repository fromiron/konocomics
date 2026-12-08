import * as z from "zod/v4";
import type { Work } from "../../domain/catalog/types";

import { COVERAGE_GROUPS } from "../../domain/catalog/constants";
import {
  axisIdSchema,
  genreTagSchema,
  themeTagSchema,
  volumeSchema,
  workSchema,
} from "../../domain/catalog/schema";
import {
  recommendationConstraintMetadataSchema,
  recommendationWorkMarketSignalSchema,
} from "../../domain/recommendation/context-schema";
import { CONTRAST_AXIS_IDS } from "../../domain/recommendation/contrast";

const cardSchema = workSchema.pick({ id: true, title: true, creators: true }).extend({
  isbn: volumeSchema.shape.isbn.optional(),
});
const authorCardSchema = cardSchema.extend({
  tags: z.array(z.union([genreTagSchema, themeTagSchema])),
  sharedAuthors: z.array(z.string()),
  imageUrl: z.url().optional(),
});
const contrastCardSchema = cardSchema.extend({
  axisId: z.enum(CONTRAST_AXIS_IDS),
  direction: z.enum(["higher", "lower"]),
});
const relatedCardSchema = cardSchema.extend({
  genres: z.array(genreTagSchema),
  group: z.enum(COVERAGE_GROUPS),
  factorId: z.union([axisIdSchema, genreTagSchema, themeTagSchema]),
});

export const workDetailSchema = z.strictObject({
  catalogVersion: z.string().min(1),
  work: workSchema,
  representative: volumeSchema.optional(),
  volumeCount: z.number().int().nonnegative(),
  constraint: recommendationConstraintMetadataSchema.optional(),
  market: recommendationWorkMarketSignalSchema.optional(),
  sameAuthor: z
    .strictObject({
      authors: z.array(z.string()),
      featured: authorCardSchema
        .extend({
          status: workSchema.shape.status,
          volumeCount: z.number().int().nonnegative(),
          reviewAverage: z.number().optional(),
          reviewCount: z.number().optional(),
        })
        .nullable(),
      others: z.array(authorCardSchema),
    })
    .nullable(),
  nearby: z.array(relatedCardSchema).max(16),
  contrast: z.array(contrastCardSchema),
  hasMoreContrast: z.boolean(),
});
export type WorkDetailAsset = Omit<z.infer<typeof workDetailSchema>, "work"> & { work: Work };
export type ContrastCard = z.infer<typeof contrastCardSchema>;

export function detailAssetPath(catalogVersion: string, workId: string, continuation = false) {
  return `catalog/detail-v1/${encodeURIComponent(catalogVersion)}/${encodeURIComponent(workId)}${continuation ? ".contrast" : ""}.json`;
}
