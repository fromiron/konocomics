import type { CatalogV1, Volume } from "@/domain/catalog/types";
import { rakutenIsbnSchema } from "@/infrastructure/rakuten/schema";

export type RecommendationCoverTarget = Readonly<{
  workId: string;
  isbn: string;
}>;

const volumeIdIndexes = new WeakMap<readonly Volume[], Map<string, Volume>>();

export function createRecommendationCoverTargets(
  catalog: CatalogV1,
  orderedWorkIds: readonly string[],
): RecommendationCoverTarget[] {
  if (orderedWorkIds.length === 0) return [];
  let volumesById = volumeIdIndexes.get(catalog.volumes);
  if (volumesById === undefined) {
    volumesById = new Map();
    for (const volume of catalog.volumes) volumesById.set(volume.id, volume);
    volumeIdIndexes.set(catalog.volumes, volumesById);
  }
  return orderedWorkIds.flatMap((workId) => {
    const representativeVolumeId = catalog.representativeVolumeByWorkId[workId];
    const volume =
      representativeVolumeId === undefined ? undefined : volumesById.get(representativeVolumeId);
    if (volume === undefined || volume.workId !== workId) return [];
    const parsedIsbn = rakutenIsbnSchema.safeParse(volume.isbn);
    return parsedIsbn.success ? [{ workId, isbn: parsedIsbn.data }] : [];
  });
}
