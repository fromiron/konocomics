"use client";

import type { CoverSource } from "@/components/cover/cover-source";
import { BanIcon, StarIcon, ThumbsDownIcon } from "lucide-react";
import { useId } from "react";

import { CoverImage } from "@/components/cover/CoverImage";
import { Button } from "@/components/design-system/button";
import {
  COVER_CARD_META_CLASSNAME,
  COVER_CARD_SURFACE_CLASSNAME,
  COVER_CARD_SURFACE_TRANSITION_CLASSNAME,
  COVER_CARD_TITLE_CLASSNAME,
} from "@/components/media/cover-card";
import type { Work } from "@/domain/catalog/types";
import type { UserWorkRecord } from "@/domain/profile/types";
import type { ExternalWorkRecord } from "@/infrastructure/db";
import { libraryStrings } from "@/lib/strings";
import { cn } from "@/lib/utils";

type CatalogRow = Readonly<{
  id: string;
  kind: "catalog";
  work: Work;
  record: UserWorkRecord;
}>;

type ExternalRow = Readonly<{
  id: string;
  kind: "external";
  external: ExternalWorkRecord;
  record: UserWorkRecord;
}>;

type CatalogMissingRow = Readonly<{
  id: string;
  kind: "catalog-missing";
  record: UserWorkRecord;
}>;

export type LibraryRow = CatalogRow | ExternalRow | CatalogMissingRow;

const updatedAtFormatter = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "medium",
  timeZone: "Asia/Tokyo",
});

export function rowTitle(row: LibraryRow) {
  if (row.kind === "catalog") return row.work.title;
  if (row.kind === "external") return row.external.title;
  return libraryStrings.catalogMissing.title;
}

export function rowCreators(row: LibraryRow) {
  if (row.kind === "catalog") return row.work.creators;
  if (row.kind === "external") return row.external.creators;
  return [];
}

function rowCoverUrl(row: LibraryRow, catalogCoverUrls: ReadonlyMap<string, CoverSource>) {
  if (row.kind === "external") return row.external.coverUrl;
  return row.kind === "catalog" ? catalogCoverUrls.get(row.id) : undefined;
}

function rowOpenLabel(row: LibraryRow) {
  return row.kind === "catalog-missing"
    ? libraryStrings.catalogMissing.openRecord(row.id)
    : libraryStrings.openRecord(rowTitle(row));
}

export function formatUpdatedAt(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? updatedAtFormatter.format(new Date(time)) : value;
}

export function RowMedia({
  catalogCoverUrls,
  className,
  coverUrl,
  onCoverVisible,
  requestedSize = 400,
  row,
}: Readonly<{
  catalogCoverUrls: ReadonlyMap<string, CoverSource>;
  className?: string;
  coverUrl?: string;
  onCoverVisible?(workId: string): void;
  requestedSize?: 200 | 400;
  row: LibraryRow;
}>) {
  if (row.kind === "catalog-missing") {
    return (
      <div
        className={cn(
          "grid w-full place-items-center overflow-hidden rounded-[var(--radius-cover)] border border-dashed border-line bg-canvas text-text-muted [aspect-ratio:30/43]",
          className,
        )}
      >
        <span className="px-[var(--space-2)] text-center text-[length:var(--text-caption-size)] leading-[var(--line-height-body)]">
          {libraryStrings.catalogMissing.coverUnavailable}
        </span>
      </div>
    );
  }

  return (
    <CoverImage
      className={className}
      coverUrl={coverUrl ?? rowCoverUrl(row, catalogCoverUrls)}
      creators={rowCreators(row)}
      onVisible={row.kind === "catalog" ? () => onCoverVisible?.(row.id) : undefined}
      requestedSize={requestedSize}
      title={rowTitle(row)}
    />
  );
}

function CreatorLine({ row }: Readonly<{ row: LibraryRow }>) {
  return (
    <span className={COVER_CARD_META_CLASSNAME}>
      {row.kind === "catalog-missing"
        ? libraryStrings.catalogMissing.workId(row.id)
        : rowCreators(row).join("・") || libraryStrings.unknownCreator}
    </span>
  );
}

/**
 * The card's status line: reading state and reaction joined on one quiet line, leaving out
 * whatever the cover stamp already says (the stamp carries "いまいち", "途中でやめた", "興味なし"
 * and "最高").
 */
function RowBadges({
  row,
  showState,
  showStamp,
}: Readonly<{ row: LibraryRow; showState: boolean; showStamp: boolean }>) {
  const stamp = showStamp ? recordStamp(row) : undefined;
  const { reaction, readingState } = row.record;
  const parts = [
    showState && stamp?.part !== "state" ? libraryStrings.tabs[readingState] : undefined,
    reaction !== undefined && stamp?.part !== "reaction"
      ? libraryStrings.reactions[reaction]
      : undefined,
  ].filter((part) => part !== undefined);
  const badge =
    row.kind === "external"
      ? libraryStrings.externalBadge
      : row.kind === "catalog-missing"
        ? libraryStrings.catalogMissing.badge
        : undefined;
  if (parts.length === 0 && badge === undefined) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-[var(--space-content-tight)] text-[length:var(--text-caption-size)] text-text-muted">
      {parts.length === 0 ? null : <span>{parts.join("・")}</span>}
      {badge === undefined ? null : (
        <span className="rounded-[var(--radius-pill)] bg-surface-2 px-[var(--space-2)] py-[var(--space-1)]">
          {badge}
        </span>
      )}
    </span>
  );
}

/**
 * How a record reads at a glance: a disliked, dropped or hidden work is "negative" (an ink stamp,
 * since it now counts against similar recommendations), a favourite is "favorite" (an accent
 * stamp). The cover itself is never dimmed.
 */
function recordTone(row: LibraryRow): "negative" | "favorite" | undefined {
  const { reaction, readingState } = row.record;
  if (reaction === "disliked" || readingState === "dropped" || readingState === "hidden") {
    return "negative";
  }
  return reaction === "favorite" ? "favorite" : undefined;
}

/** What the cover stamp says, if anything, and which part of the record it stands for. */
function recordStamp(row: LibraryRow) {
  const { reaction, readingState } = row.record;
  if (reaction === "disliked") {
    return {
      part: "reaction",
      Icon: ThumbsDownIcon,
      label: libraryStrings.reactions.disliked,
    } as const;
  }
  if (readingState === "dropped" || readingState === "hidden") {
    return { part: "state", Icon: BanIcon, label: libraryStrings.tabs[readingState] } as const;
  }
  if (reaction === "favorite") {
    return { part: "reaction", Icon: StarIcon, label: libraryStrings.reactions.favorite } as const;
  }
  return undefined;
}

/** A stamp on the cover naming why the record stands out. */
function RecordStamp({ row }: Readonly<{ row: LibraryRow }>) {
  const stamp = recordStamp(row);
  if (stamp === undefined) return null;
  return (
    <span aria-hidden="true" className="library-card__stamp">
      <stamp.Icon className="size-3.5 shrink-0" />
      {stamp.label}
    </span>
  );
}

function ProgressDisplay({
  row,
  volumeCountByWorkId,
}: Readonly<{
  row: LibraryRow;
  volumeCountByWorkId: ReadonlyMap<string, number>;
}>) {
  const volume = row.record.progress?.volume;
  const chapter = row.record.progress?.chapter;
  if (volume === undefined && chapter === undefined) return null;

  const label = libraryStrings.progress(volume, chapter);
  const total = row.kind === "catalog" ? volumeCountByWorkId.get(row.id) : undefined;
  const percentage =
    (row.record.readingState !== "reading" &&
      row.record.readingState !== "completed" &&
      row.record.readingState !== "dropped") ||
    volume === undefined ||
    total === undefined ||
    total < 1 ||
    volume > total
      ? undefined
      : Math.round((volume / total) * 100);

  const knownProgress =
    percentage === undefined || total === undefined || volume === undefined
      ? undefined
      : libraryStrings.progressAgainstKnownVolumes(volume, total, percentage);

  return (
    <span className="grid gap-[var(--space-content-tight)] text-[length:var(--text-caption-size)] text-text-muted">
      <span className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
        <span>{label}</span>
        {percentage === undefined ? null : (
          <span className="font-bold text-text tabular-nums">{knownProgress}</span>
        )}
      </span>
      {percentage === undefined || total === undefined || volume === undefined ? null : (
        <progress
          aria-label={libraryStrings.editor.progress}
          aria-valuetext={[label, knownProgress].join("・")}
          className="h-[var(--space-content-tight)] w-full overflow-hidden rounded-[var(--radius-pill)] border-0 bg-surface-3 text-accent-ink [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-surface-3 [&::-webkit-progress-value]:bg-accent"
          max={total}
          value={volume}
        />
      )}
    </span>
  );
}

type LibraryCardProps = Readonly<{
  catalogCoverUrls: ReadonlyMap<string, CoverSource>;
  onCoverVisible?(workId: string): void;
  onOpen(opener: HTMLElement, row: LibraryRow): void;
  row: LibraryRow;
  showState: boolean;
  view: "grid" | "list";
  volumeCountByWorkId: ReadonlyMap<string, number>;
}>;

export function LibraryStateCard({
  catalogCoverUrls,
  onCoverVisible,
  onOpen,
  row,
  showState,
  view,
  volumeCountByWorkId,
}: LibraryCardProps) {
  const descriptionId = useId();
  return (
    <article
      className="h-full min-w-0"
      data-library-row-kind={row.kind}
      data-reading-state={row.record.readingState}
      data-work-id={row.id}
    >
      <Button
        aria-label={rowOpenLabel(row)}
        aria-describedby={descriptionId}
        className={cn(
          "group/card !grid h-full min-h-[var(--control-min-size)] w-full items-start justify-stretch gap-[var(--space-2)] rounded-[var(--radius-media-card)] border border-transparent p-[var(--space-2)] text-start whitespace-normal text-text",
          COVER_CARD_SURFACE_CLASSNAME,
          COVER_CARD_SURFACE_TRANSITION_CLASSNAME,
          view === "list" ? "grid-cols-[calc(var(--space-8)*2)_minmax(0,1fr)]" : "content-start",
        )}
        onClick={(event) => onOpen(event.currentTarget, row)}
        type="button"
        variant="ghost"
      >
        <span className="library-card__cover" data-tone={recordTone(row)}>
          <RowMedia
            catalogCoverUrls={catalogCoverUrls}
            className="aspect-[30/43] w-full overflow-hidden rounded-[var(--radius-cover)] border border-line/60"
            onCoverVisible={onCoverVisible}
            row={row}
          />
          {view === "grid" ? <RecordStamp row={row} /> : null}
        </span>
        <span className="grid min-w-0 content-start gap-[var(--space-content-tight)]">
          <strong
            className={cn(
              COVER_CARD_TITLE_CLASSNAME,
              "[overflow-wrap:anywhere]",
              view === "list" && "min-h-0",
            )}
          >
            {rowTitle(row)}
          </strong>
          <CreatorLine row={row} />
          <RowBadges row={row} showState={showState} showStamp={view === "grid"} />
          <ProgressDisplay row={row} volumeCountByWorkId={volumeCountByWorkId} />
        </span>
      </Button>
      <span className="sr-only" id={descriptionId}>
        {[
          libraryStrings.tabs[row.record.readingState],
          row.record.reaction === undefined
            ? undefined
            : libraryStrings.reactions[row.record.reaction],
        ]
          .filter(Boolean)
          .join("・")}
      </span>
    </article>
  );
}
