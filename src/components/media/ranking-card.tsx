import type { CoverSource } from "@/components/cover/cover-source";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { CoverImage } from "@/components/cover/CoverImage";
import { RankCrown, rankMedalFor } from "@/components/media/rank-crown";
import { mediaStrings } from "@/lib/strings";
import { cn } from "@/lib/utils";

type RankingCardProps = Readonly<{
  workId: string;
  title: string;
  creators: readonly string[];
  coverUrl?: CoverSource;
  metadata?: ReactNode;
  metadataAccessibleLabel?: string;
  priority?: boolean;
  onCoverVisible?: () => void;
  className?: string;
}> &
  (
    | Readonly<{
        variant?: "ranking";
        rankingKind: "editorial-ranking" | "personalized-ranking";
        position: number;
      }>
    | Readonly<{ variant: "unranked"; rankingKind?: never; position?: never }>
  );

export function RankingCard(props: RankingCardProps) {
  const {
    className,
    coverUrl,
    creators,
    metadata,
    metadataAccessibleLabel,
    onCoverVisible,
    position,
    priority = false,
    rankingKind,
    title,
    variant = "ranking",
    workId,
  } = props;
  const isEditorialRanking = rankingKind === "editorial-ranking";
  const linkLabel = rankingCardLinkLabel({
    metadataAccessibleLabel,
    position,
    rankingKind,
    title,
  });

  return (
    <li
      className={cn(
        "min-w-0 shrink-0 snap-start",
        isEditorialRanking ? "w-24 sm:w-28" : "w-44",
        className,
      )}
      data-ranking-kind={rankingKind}
      data-ranking-position={position}
    >
      {isEditorialRanking ? (
        <article className="grid min-w-0 content-start gap-[var(--space-2)]">
          <Link
            aria-label={linkLabel}
            className="group/ranking relative block min-h-[var(--control-min-size)] overflow-hidden rounded-[var(--radius-cover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            params={{ workId }}
            preload={false}
            to="/works/$workId"
          >
            <CoverImage
              className="w-full transition-transform duration-[var(--motion-duration-value)] ease-[var(--motion-ease-direct)] motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:group-hover/ranking:scale-[1.03]"
              coverUrl={coverUrl}
              creators={creators}
              onVisible={onCoverVisible}
              priority={priority && position === 1}
              requestedSize={400}
              title={title}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-[linear-gradient(to_top,color-mix(in_oklch,var(--canvas)_82%,transparent),transparent)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-[var(--space-1)] left-[var(--space-2)] font-display text-[length:var(--font-size-32)] leading-none font-bold text-text-strong tabular-nums [text-shadow:0_2px_10px_color-mix(in_oklch,var(--canvas)_80%,transparent)]"
              data-ranking-editorial-position="true"
            >
              {position}
            </span>
          </Link>
          <div className="grid min-w-0 content-start gap-[var(--space-content-tight)]">
            <h3 className="line-clamp-2 text-[length:var(--font-size-14)] leading-snug font-bold text-text-strong [overflow-wrap:anywhere]">
              {title}
            </h3>
            {metadata === undefined ? null : (
              <p className="text-[length:var(--text-caption-size)] leading-tight text-text-muted">
                {metadata}
              </p>
            )}
          </div>
        </article>
      ) : (
        <article className="h-full min-w-0">
          <Link
            aria-label={linkLabel}
            className="ranking-card-link group/ranking relative grid h-full min-h-[var(--control-min-size)] content-start gap-[var(--space-2)] rounded-[var(--radius-media-card)] bg-transparent p-[var(--space-3)] transition-colors duration-[var(--motion-duration-value)] ease-[var(--motion-ease-direct)] focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:hover:bg-surface-2"
            params={{ workId }}
            preload={false}
            to="/works/$workId"
          >
            <RankingCardBody
              coverUrl={coverUrl}
              creators={creators}
              metadata={metadata}
              onCoverVisible={onCoverVisible}
              position={position}
              priority={priority && position === 1}
              title={title}
              variant={variant}
            />
          </Link>
        </article>
      )}
    </li>
  );
}

/** The ranking card link's accessible name: rank, destination, then the metadata it shows. */
export function rankingCardLinkLabel({
  metadataAccessibleLabel,
  position,
  rankingKind,
  title,
}: Readonly<{
  title: string;
  position?: number;
  rankingKind?: "editorial-ranking" | "personalized-ranking";
  metadataAccessibleLabel?: string;
}>) {
  const positionLabel =
    position === undefined
      ? undefined
      : rankingKind === "editorial-ranking"
        ? mediaStrings.editorialRank(position)
        : mediaStrings.rank(position);
  return [positionLabel, mediaStrings.openDetails(title), metadataAccessibleLabel]
    .filter(Boolean)
    .join(" · ");
}

type RankingCardBodyProps = Readonly<{
  title: string;
  creators: readonly string[];
  coverUrl?: CoverSource;
  metadata?: ReactNode;
  /** Drawn as the always-visible badge on the cover. */
  position?: number;
  priority?: boolean;
  onCoverVisible?: () => void;
  variant: "ranking" | "unranked";
}>;

/**
 * The cover with its rank badge, then the title and metadata. The caller owns the link around
 * it (a `ranking-card-link` grid) and the card surface.
 */
export function RankingCardBody({
  coverUrl,
  creators,
  metadata,
  onCoverVisible,
  position,
  priority = false,
  title,
  variant,
}: RankingCardBodyProps) {
  // Gold, silver, and bronze mark only the personalized top three (04 §2.5).
  const medal = rankMedalFor(position);

  return (
    <>
      <span className="relative block">
        <CoverImage
          className="w-full shadow-[var(--shadow-cover-featured)]"
          coverUrl={coverUrl}
          creators={creators}
          // Portrait covers keep their whole page (no crop, AGENTS §1); only square sources fill.
          fit="cover-square"
          onVisible={onCoverVisible}
          priority={priority}
          requestedSize={400}
          title={title}
        />
        {position === undefined ? null : (
          <span
            aria-hidden="true"
            className="ranking-badge pointer-events-none absolute right-[var(--space-2)] bottom-[var(--space-2)] grid size-[var(--space-12)] place-items-center rounded-full bg-accent font-display text-[length:var(--font-size-16)] leading-none font-bold text-on-accent shadow-[var(--shadow-floating-action)] tabular-nums"
            data-medal={medal}
            data-ranking-badge-position="true"
          >
            {position}
            {medal === undefined ? null : <RankCrown medal={medal} />}
          </span>
        )}
      </span>
      <span className="grid min-w-0 gap-[var(--space-content-tight)]">
        <span
          className={cn(
            "ranking-card-title line-clamp-2 text-[length:var(--font-size-16)] leading-snug font-medium text-text-strong [overflow-wrap:anywhere]",
            // Ranked rows keep their labels on one line; elsewhere metadata follows the title.
            variant === "ranking" && "min-h-[2lh]",
          )}
        >
          {title}
        </span>
        {metadata === undefined ? null : (
          <span
            className="ranking-card-meta text-[length:var(--font-size-14)] leading-snug text-text-muted"
            data-ranking-label={variant === "ranking" ? "true" : undefined}
          >
            {metadata}
          </span>
        )}
      </span>
    </>
  );
}
