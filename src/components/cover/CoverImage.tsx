"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { coverStrings } from "@/lib/strings";
import { cn } from "@/lib/utils";

import { CoverShimmer } from "./CoverShimmer";
import { coverLookupOf, coverUrlOf, type CoverSource } from "./cover-source";

export type CoverImageSize = 200 | 400 | 600;

export type CoverImageProps = Readonly<{
  title: string;
  creators: readonly string[];
  /** A URL, `null`/absent for no cover, or a provider lookup still running or failed. */
  coverUrl?: CoverSource;
  requestedSize?: CoverImageSize;
  /** The LCP-grade cover: eager and high fetch priority. */
  priority?: boolean;
  /** A cover fixed on the first screen: eager at the default fetch priority (04 §4.1). */
  eager?: boolean;
  className?: string;
  decorative?: boolean;
  variant?: "standard" | "hero";
  fit?: "contain" | "cover" | "cover-square";
  matchSourceAspectRatio?: boolean;
  onVisible?: () => void;
  onSettled?: () => void;
}>;

type FailureState = Readonly<{
  primarySource: string;
  stage: "requested" | "fallback";
}>;

const COVER_FRAME_ASPECT_RATIO = 30 / 43;

/** Only Rakuten's thumbnail server understands `_ex`; a publisher's image keeps its own URL. */
function acceptsSizeParameter(source: string) {
  try {
    return new URL(source).hostname === "thumbnail.image.rakuten.co.jp";
  } catch {
    return false;
  }
}

export function coverSourceForSize(source: string, size: CoverImageSize) {
  if (!acceptsSizeParameter(source)) {
    return source;
  }

  const hashIndex = source.indexOf("#");
  const base = hashIndex === -1 ? source : source.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : source.slice(hashIndex);
  const sizeValue = `${size}x${size}`;
  const sizedBase = /([?&])_ex=[^&#]*/u.test(base)
    ? base.replace(/([?&])_ex=[^&#]*/u, `$1_ex=${sizeValue}`)
    : `${base}${base.includes("?") ? "&" : "?"}_ex=${sizeValue}`;

  return `${sizedBase}${hash}`;
}

/**
 * The typographic placeholder's words (04 §4.3): the title, the creators below it and a corner of
 * screentone. A missing cover shows them for good; a loading cover shows them on its shimmer, so a
 * slot is never an empty box. On the shimmer the words are `generated`: CSS draws them from a data
 * attribute, so the page's text keeps one copy of the title beside the card's own heading.
 */
function PlaceholderContent({
  creatorLine,
  generated = false,
  title,
}: Readonly<{ creatorLine: string; generated?: boolean; title: string }>) {
  return (
    <span
      aria-hidden="true"
      className="cover-image__placeholder-content absolute inset-0 grid place-items-center text-text-muted"
    >
      {/* The shimmer is already a screentone; only the settled placeholder adds the corner. */}
      {generated ? null : (
        <span
          aria-hidden="true"
          className="cover-image__screentone absolute top-0 right-0 h-[30%] w-[42%] bg-[radial-gradient(color-mix(in_oklch,var(--text-strong)_8%,transparent)_1px,transparent_1px)] [background-size:12px_12px]"
        />
      )}
      <span
        className="cover-image__placeholder-title relative z-10 line-clamp-2 w-[72%] text-center text-[length:var(--font-size-14)] leading-[1.55] font-medium tracking-[0.06em] text-balance text-text-muted [overflow-wrap:anywhere]"
        data-placeholder-text={generated ? title : undefined}
      >
        {generated ? null : title}
      </span>
      <span
        className="cover-image__placeholder-creator absolute right-[var(--space-3)] bottom-[var(--space-3)] left-[var(--space-3)] z-10 truncate text-[length:var(--text-caption-size)] leading-[1.4]"
        data-placeholder-text={generated ? creatorLine : undefined}
      >
        {generated ? null : creatorLine}
      </span>
    </span>
  );
}

export function CoverImage({
  title,
  creators,
  coverUrl,
  requestedSize = 400,
  priority = false,
  eager = false,
  className,
  decorative = false,
  fit = "contain",
  matchSourceAspectRatio = false,
  variant = "standard",
  onVisible,
  onSettled,
}: CoverImageProps) {
  const lookup = coverLookupOf(coverUrl);
  const normalizedCoverUrl = coverUrlOf(coverUrl)?.trim() ?? "";
  const requestedSource = normalizedCoverUrl
    ? coverSourceForSize(normalizedCoverUrl, requestedSize)
    : "";
  const fallbackSource = normalizedCoverUrl ? coverSourceForSize(normalizedCoverUrl, 200) : "";
  const [failure, setFailure] = useState<FailureState | null>(null);
  const [loadingSource, setLoadingSource] = useState<string | null>(null);
  const [loadedSource, setLoadedSource] = useState<string | null>(null);
  const [sourceAspectRatio, setSourceAspectRatio] = useState<{
    source: string;
    value: number;
  } | null>(null);
  const settledSourceRef = useRef<string | null>(null);
  const visibilityRootRef = useRef<HTMLElement | null>(null);
  const visibilityReportedRef = useRef(false);
  const setVisibilityRoot = useCallback((node: HTMLElement | null) => {
    visibilityRootRef.current = node;
  }, []);
  const failureStage = failure?.primarySource === requestedSource ? failure.stage : null;
  const requestedAndFallbackMatch = requestedSource === fallbackSource;
  const imageFailed =
    failureStage === "fallback" || (failureStage === "requested" && requestedAndFallbackMatch);
  const lookupPending = lookup === "pending";
  const showPlaceholder = !lookupPending && (!requestedSource || imageFailed);
  const currentSource = failureStage === "requested" ? fallbackSource : requestedSource;
  const loaded = loadedSource === currentSource;
  const activeSourceAspectRatio =
    sourceAspectRatio?.source === currentSource ? sourceAspectRatio.value : undefined;
  const coverFit = fit === "cover" || (fit === "cover-square" && activeSourceAspectRatio === 1);
  const frameAspectRatio =
    !coverFit && matchSourceAspectRatio ? activeSourceAspectRatio : undefined;
  const artworkStyle =
    coverFit || activeSourceAspectRatio === undefined
      ? undefined
      : activeSourceAspectRatio <= COVER_FRAME_ASPECT_RATIO
        ? { aspectRatio: activeSourceAspectRatio, height: "100%", width: "auto" }
        : { aspectRatio: activeSourceAspectRatio, height: "auto", width: "100%" };
  const creatorLine = coverStrings.creatorLine(creators);
  // A failed lookup or image says so; only a settled lookup without an image says there is none.
  const placeholderLabel =
    lookup === "failed" || imageFailed
      ? coverStrings.failedLabel(title, creatorLine)
      : coverStrings.placeholderLabel(title, creatorLine);
  const notifySettled = useCallback(() => {
    if (onSettled === undefined || settledSourceRef.current === requestedSource) return;
    settledSourceRef.current = requestedSource;
    onSettled();
  }, [onSettled, requestedSource]);
  const markImageLoaded = useCallback(
    (image: HTMLImageElement) => {
      if (
        variant !== "hero" &&
        fit !== "cover" &&
        image.naturalWidth > 0 &&
        image.naturalHeight > 0
      ) {
        setSourceAspectRatio({
          source: currentSource,
          value: image.naturalWidth / image.naturalHeight,
        });
      }
      setLoadedSource(currentSource);
    },
    [currentSource, fit, variant],
  );
  const setImageRef = useCallback(
    (image: HTMLImageElement | null) => {
      if (image === null) return;
      // A cached image can finish before hydration attaches its load handler.
      if (image.complete && image.naturalWidth > 0) {
        markImageLoaded(image);
      } else if (image.complete) {
        // A cached failure can also settle before hydration attaches its error handler.
        setFailure({
          primarySource: requestedSource,
          stage: failureStage === "requested" ? "fallback" : "requested",
        });
      } else {
        setLoadingSource(currentSource);
      }
    },
    [currentSource, failureStage, markImageLoaded, requestedSource],
  );

  useEffect(() => {
    if (showPlaceholder || loaded) notifySettled();
  }, [loaded, notifySettled, showPlaceholder]);

  useEffect(() => {
    const node = visibilityRootRef.current;
    if (onVisible === undefined || node === null || visibilityReportedRef.current) return;

    const notifyVisible = () => {
      if (visibilityReportedRef.current) return;
      visibilityReportedRef.current = true;
      onVisible();
    };
    if (typeof IntersectionObserver === "undefined") {
      notifyVisible();
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      if (visibilityReportedRef.current || !entries.some((entry) => entry.isIntersecting)) {
        return;
      }
      observer.disconnect();
      notifyVisible();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [onVisible]);

  if (showPlaceholder) {
    if (variant === "hero") {
      return (
        <div
          ref={setVisibilityRoot}
          className={cn(
            "cover-image cover-image--hero relative isolate grid h-[40vh] max-h-[40vh] w-full place-items-center overflow-hidden rounded-[var(--radius-card)] border border-line/50 bg-surface-1",
            className,
          )}
        >
          <div
            aria-hidden={decorative || undefined}
            aria-label={decorative ? undefined : placeholderLabel}
            className="cover-image__hero-frame cover-image--placeholder relative z-10 h-[calc(100%-var(--space-8))] w-auto max-w-[calc(100%-var(--space-8))] overflow-hidden rounded-[var(--radius-cover)] border border-line/50 bg-surface-1 text-text-muted shadow-[var(--shadow-raised)] aspect-[30/43]"
            role={decorative ? undefined : "img"}
          >
            <PlaceholderContent creatorLine={creatorLine} title={title} />
          </div>
        </div>
      );
    }

    return (
      <span
        ref={setVisibilityRoot}
        aria-hidden={decorative || undefined}
        aria-label={decorative ? undefined : placeholderLabel}
        className={cn(
          "cover-image cover-image--placeholder relative isolate block w-full overflow-hidden rounded-[var(--radius-cover)] border border-line/50 bg-surface-1 text-text-muted aspect-[30/43]",
          className,
        )}
        role={decorative ? undefined : "img"}
      >
        <PlaceholderContent creatorLine={creatorLine} title={title} />
      </span>
    );
  }

  if (lookupPending) {
    const pendingLabel = decorative ? undefined : coverStrings.loadingLabel(title);
    const shimmer = (
      <CoverShimmer loaded={false}>
        <PlaceholderContent creatorLine={creatorLine} generated title={title} />
      </CoverShimmer>
    );
    if (variant === "hero") {
      return (
        <div
          ref={setVisibilityRoot}
          className={cn(
            "cover-image cover-image--hero relative isolate grid h-[40vh] max-h-[40vh] w-full place-items-center overflow-hidden rounded-[var(--radius-card)] border border-line/50 bg-surface-1",
            className,
          )}
        >
          <div
            aria-busy="true"
            aria-hidden={decorative || undefined}
            aria-label={pendingLabel}
            className="cover-image__hero-frame relative z-10 h-[calc(100%-var(--space-8))] w-auto max-w-[calc(100%-var(--space-8))] overflow-hidden rounded-[var(--radius-cover)] border border-line/50 bg-surface-1 shadow-[var(--shadow-raised)] aspect-[30/43]"
            role={decorative ? undefined : "img"}
          >
            {shimmer}
          </div>
        </div>
      );
    }

    return (
      <span
        ref={setVisibilityRoot}
        aria-busy="true"
        aria-hidden={decorative || undefined}
        aria-label={pendingLabel}
        className={cn(
          "cover-image relative isolate grid w-full place-items-center overflow-hidden rounded-[var(--radius-cover)] border border-line/50 bg-surface-1 aspect-[30/43]",
          className,
        )}
        data-cover-lookup="pending"
        role={decorative ? undefined : "img"}
      >
        {shimmer}
      </span>
    );
  }

  if (variant === "hero") {
    return (
      <div
        ref={setVisibilityRoot}
        className={cn(
          "cover-image cover-image--hero relative isolate grid h-[40vh] max-h-[40vh] w-full place-items-center overflow-hidden rounded-[var(--radius-card)] border border-line/50 bg-surface-1",
          className,
        )}
      >
        {/* The decorative and informative images intentionally share one current source. */}
        <img
          alt=""
          aria-hidden="true"
          className="cover-image__hero-blur pointer-events-none absolute inset-0 size-full scale-125 object-cover opacity-30 blur-[var(--space-12)]"
          data-cover-source={currentSource}
          src={currentSource}
        />
        <span
          aria-hidden="true"
          className="cover-image__hero-paper pointer-events-none absolute inset-0 z-0 bg-cover-paper"
        />
        <div className="cover-image__hero-frame relative z-10 h-[calc(100%-var(--space-8))] w-auto max-w-[calc(100%-var(--space-8))] overflow-hidden rounded-[var(--radius-cover)] border border-line/50 bg-surface-1 shadow-[var(--shadow-raised)] aspect-[30/43]">
          <CoverShimmer loaded={loaded}>
            <PlaceholderContent creatorLine={creatorLine} generated title={title} />
          </CoverShimmer>
          <img
            ref={setImageRef}
            alt={decorative ? "" : coverStrings.alt(title)}
            className="cover-image__image absolute inset-0 size-full object-contain"
            data-cover-source={currentSource}
            data-loaded={loaded ? "true" : "false"}
            data-loading={loadingSource === currentSource && !loaded ? "true" : undefined}
            data-reduced-motion="fade"
            decoding="async"
            draggable={false}
            fetchPriority={priority ? "high" : "auto"}
            height={Math.round((requestedSize * 43) / 30)}
            loading={priority || eager ? "eager" : "lazy"}
            onError={() => {
              setFailure({
                primarySource: requestedSource,
                stage: failureStage === "requested" ? "fallback" : "requested",
              });
            }}
            onLoad={(event) => markImageLoaded(event.currentTarget)}
            src={currentSource}
            width={requestedSize}
          />
        </div>
      </div>
    );
  }

  return (
    <span
      ref={setVisibilityRoot}
      className={cn(
        "cover-image relative isolate grid w-full place-items-center overflow-hidden rounded-[var(--radius-cover)] border border-line/50 bg-surface-1 aspect-[30/43]",
        className,
      )}
      style={frameAspectRatio === undefined ? undefined : { aspectRatio: frameAspectRatio }}
    >
      <CoverShimmer loaded={loaded}>
        <PlaceholderContent creatorLine={creatorLine} generated title={title} />
      </CoverShimmer>
      <span
        className={cn(
          "cover-image__artwork relative z-[1] block max-h-full max-w-full overflow-hidden rounded-[var(--radius-cover)]",
          (coverFit || activeSourceAspectRatio === undefined) && "absolute inset-0",
        )}
        style={artworkStyle}
      >
        <img
          ref={setImageRef}
          alt={decorative ? "" : coverStrings.alt(title)}
          className={cn(
            "cover-image__image absolute inset-0 size-full rounded-[var(--radius-cover)]",
            coverFit ? "object-cover object-center" : "object-contain",
          )}
          data-loaded={loaded ? "true" : "false"}
          data-loading={loadingSource === currentSource && !loaded ? "true" : undefined}
          data-reduced-motion="fade"
          decoding="async"
          draggable={false}
          fetchPriority={priority ? "high" : "auto"}
          height={Math.round((requestedSize * 43) / 30)}
          loading={priority || eager ? "eager" : "lazy"}
          onError={() => {
            setFailure({
              primarySource: requestedSource,
              stage: failureStage === "requested" ? "fallback" : "requested",
            });
          }}
          onLoad={(event) => markImageLoaded(event.currentTarget)}
          src={currentSource}
          width={requestedSize}
        />
      </span>
    </span>
  );
}
