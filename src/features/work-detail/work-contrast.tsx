import type { CoverSource } from "@/components/cover/cover-source";

import { DiscoveryCard } from "@/components/media/discovery-card";
import { MediaShelf } from "@/components/media/media-shelf";
import type { ContrastCard } from "./detail-asset";
import { workDetailStrings } from "@/lib/strings";

type WorkContrastProps = Readonly<{
  entries: readonly ContrastCard[];
  coverUrls: ReadonlyMap<string, CoverSource>;
  onCoverVisible(workId: string): void;
}>;

export function WorkContrastSection({ entries, coverUrls, onCoverVisible }: WorkContrastProps) {
  if (entries.length === 0) return null;
  const strings = workDetailStrings.contrast;
  return (
    <MediaShelf
      compactHeading
      controlsPlacement="overlay"
      description={strings.description}
      title={strings.heading}
      trackClassName="!pb-[var(--space-1)]"
    >
      {entries.map((work) => {
        const reason = strings.differences[work.axisId][work.direction];
        return (
          // The title is the card's one link; a third 「作品を見る」 to the same page is gone
          // (2026-12-10 audit [44]).
          <DiscoveryCard
            coverUrl={coverUrls.get(work.id)}
            creators={work.creators}
            id={`work-contrast-${work.id}`}
            key={work.id}
            marker="contrast"
            onCoverVisible={() => onCoverVisible(work.id)}
            reason={reason}
            title={work.title}
            workId={work.id}
          />
        );
      })}
    </MediaShelf>
  );
}
