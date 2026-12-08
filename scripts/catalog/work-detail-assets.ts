import { confirmedSeriesVolumeCounts } from "../../src/domain/catalog/series";
import type { CatalogV1, Work } from "../../src/domain/catalog/types";
import {
  describeContrast,
  MAX_CONTRASTING_WORKS,
  rankContrastingWorks,
} from "../../src/domain/recommendation/contrast";
import { selectRelatedWorks } from "../../src/domain/recommendation/related";
import { createSimilarityKernel } from "../../src/domain/recommendation/similarity";
import type { RecommendationContext } from "../../src/domain/recommendation/types";
import { selectSameAuthorWorks } from "../../src/features/work-detail/work-detail-data";
import type { WorkDetailAsset } from "../../src/features/work-detail/detail-asset";

export function createWorkDetailBuilder(catalog: CatalogV1, context: RecommendationContext) {
  const byId = new Map(catalog.works.map((work) => [work.id, work]));
  const volumeById = new Map(catalog.volumes.map((volume) => [volume.id, volume]));
  const representative = (work: Work) =>
    volumeById.get(catalog.representativeVolumeByWorkId[work.id]!);
  const counts = confirmedSeriesVolumeCounts(
    catalog,
    (id) => context.constraintByWorkId[id]?.volumeCount,
    byId.keys(),
  );
  const kernel = createSimilarityKernel();
  const card = (work: Work) => ({
    id: work.id,
    title: work.title,
    creators: work.creators,
    isbn: representative(work)?.isbn,
  });

  return (workId: string) => {
    const work = byId.get(workId);
    if (!work) return null;
    const sameAuthor = selectSameAuthorWorks(
      catalog,
      work,
      (id) => context.marketSnapshot.byWorkId[id]?.reviewCount,
    );
    const authorCard = (other: Work) => ({
      ...card(other),
      tags: [
        ...other.genres,
        ...other.themes.filter((theme) => theme.centrality === 2).map((theme) => theme.id),
      ].slice(0, 3),
      imageUrl: representative(other)?.metadata?.imageUrl,
      sharedAuthors: sameAuthor?.sharedAuthorsByWorkId.get(other.id) ?? [],
    });
    const featured = sameAuthor?.featured;
    const nearby = selectRelatedWorks({ source: work, candidates: catalog.works, kernel }).map(
      ({ work: other, contributions }) => ({
        ...card(other),
        genres: other.genres.slice(0, 3),
        group: contributions[0]!.group,
        factorId: contributions[0]!.factorId,
      }),
    );
    const ranked = rankContrastingWorks({
      source: work,
      candidates: catalog.works,
      excludedWorkIds: [
        ...nearby.map((other) => other.id),
        ...(sameAuthor?.sharedAuthorsByWorkId.keys() ?? []),
      ],
    });
    // The first two shelves cover routine personal exclusions without another request.
    const prefixSize = MAX_CONTRASTING_WORKS * 2;
    const detail: WorkDetailAsset = {
      catalogVersion: catalog.catalogVersion,
      work,
      representative: representative(work),
      volumeCount: counts.get(work.id) ?? 0,
      constraint: context.constraintByWorkId[work.id],
      market: context.marketSnapshot.byWorkId[work.id],
      sameAuthor:
        sameAuthor === null
          ? null
          : {
              authors: sameAuthor.authors,
              featured: !featured
                ? null
                : {
                    ...authorCard(featured),
                    status: featured.status,
                    volumeCount: counts.get(featured.id) ?? 0,
                    reviewAverage: context.marketSnapshot.byWorkId[featured.id]?.reviewAverage,
                    reviewCount: context.marketSnapshot.byWorkId[featured.id]?.reviewCount,
                  },
              others: sameAuthor.others.map(authorCard),
            },
      nearby,
      contrast: ranked.slice(0, prefixSize).map((match) => {
        const { axisId, direction } = describeContrast(work, match).contributions[0]!;
        return { ...card(match.work), axisId, direction };
      }),
      hasMoreContrast: ranked.length > prefixSize,
    };
    return { detail, remainingIds: ranked.slice(prefixSize).map((match) => match.work.id) };
  };
}
