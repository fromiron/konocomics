import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import {
  Children,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { Button } from "@/components/design-system/button";
import { SectionHeading } from "@/components/layout/section-heading";
import { mediaStrings } from "@/lib/strings";
import { cn } from "@/lib/utils";

type MediaShelfProps = Readonly<{
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  listType?: "ordered" | "unordered";
  trackClassName?: string;
  trackData?: Readonly<{
    [key: `data-${string}`]: string | boolean | undefined;
  }>;
  compactHeading?: boolean;
  /** Omit the visual heading when a parent section already supplies its context. */
  hideHeading?: boolean;
  headingLevel?: 2 | 3;
  controlsPlacement?: "heading" | "overlay";
  onPageChange?: (firstVisibleIndex: number) => void;
  /**
   * Keep the position line's space even when everything fits. A shelf of expand cards needs it:
   * an opening card can make the track overflow, and the line must not push the page then
   * (03 §5, 2026-12-10 audit [26]).
   */
  keepPositionSpace?: boolean;
}>;

type ScrollState = Readonly<{
  /** False until the browser has laid the track out (server render and before hydration). */
  measured: boolean;
  hasOverflow: boolean;
  canScrollBack: boolean;
  canScrollForward: boolean;
  first: number;
  last: number;
  total: number;
  /** The first cover's vertical centre in the track, where the overlay controls sit. */
  controlTop: number | null;
}>;

const initialScrollState: ScrollState = {
  measured: false,
  hasOverflow: false,
  canScrollBack: false,
  canScrollForward: false,
  first: 0,
  last: 0,
  total: 0,
  controlTop: null,
};

/** The faded edges of the track: cards outside the scroll padding are not fully shown (04 §7). */
function trackInset(track: HTMLElement) {
  const style = getComputedStyle(track);
  return {
    start: parseFloat(style.scrollPaddingLeft) || 0,
    end: parseFloat(style.scrollPaddingRight) || 0,
  };
}

function coverCentre(track: HTMLElement, trackTop: number) {
  const cover = track.querySelector(".cover-image")?.getBoundingClientRect();
  return cover === undefined || cover.height <= 0
    ? null
    : Math.round(cover.top + cover.height / 2 - trackTop);
}

const focusableCardTarget =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function MediaShelf({
  action,
  children,
  className,
  compactHeading = false,
  hideHeading = false,
  headingLevel = 2,
  controlsPlacement = "heading",
  description,
  listType,
  onPageChange,
  keepPositionSpace = false,
  title,
  trackClassName: customTrackClassName,
  trackData,
}: MediaShelfProps) {
  const headingId = useId();
  const trackRef = useRef<HTMLElement | null>(null);
  const previousButtonRef = useRef<HTMLButtonElement | null>(null);
  const nextButtonRef = useRef<HTMLButtonElement | null>(null);
  // A focused control that disappears at its end hands focus to the opposite control.
  const pendingFocusRef = useRef<-1 | 1 | null>(null);
  const lastScrollStateRef = useRef<ScrollState | null>(null);
  const [scrollState, setScrollState] = useState(initialScrollState);
  const updateScrollState = useCallback(() => {
    const track = trackRef.current;
    if (track === null) return;

    const maximum = Math.max(0, track.scrollWidth - track.clientWidth);
    const cards = Array.from(track.children);
    const bounds = track.getBoundingClientRect();
    const { start, end } = trackInset(track);
    const visibleLeft = bounds.left + start;
    const visibleRight = bounds.right - end;
    // A card counts as shown when at least half of it is outside the faded edges.
    const visible = cards.flatMap((card, index) => {
      const rect = card.getBoundingClientRect();
      const shown = Math.min(rect.right, visibleRight) - Math.max(rect.left, visibleLeft);
      return shown > 0 && shown >= rect.width / 2 ? [index + 1] : [];
    });
    // Snapping can rest the first card a few pixels past `scrollLeft` 0, so going back also needs
    // the first card to start before the visible edge (2026-12-10 audit [48]).
    const firstRect = cards[0]?.getBoundingClientRect();
    const firstCardShownWhole =
      firstRect !== undefined && firstRect.width > 0 && firstRect.left >= visibleLeft - 1;
    const next = {
      measured: true,
      hasOverflow: maximum > 1,
      canScrollBack: track.scrollLeft > 1 && !firstCardShownWhole,
      canScrollForward: track.scrollLeft < maximum - 1,
      first: visible[0] ?? (cards.length > 0 ? 1 : 0),
      last: visible.at(-1) ?? cards.length,
      total: cards.length,
      controlTop: coverCentre(track, bounds.top),
    };
    // Hand focus over only when the focused control's direction just ran out. A disabled heading
    // control stays focusable (`aria-disabled`), so Tab can rest on one that was never usable;
    // a handoff queued then would not run (the state is unchanged) and would later pull focus
    // off the card the reader is on (2026-12-10 audit verification).
    const previous = lastScrollStateRef.current;
    lastScrollStateRef.current = next;
    const active = document.activeElement;
    if (
      active !== null &&
      active === previousButtonRef.current &&
      previous?.canScrollBack === true &&
      !next.canScrollBack
    ) {
      pendingFocusRef.current = 1;
    } else if (
      active !== null &&
      active === nextButtonRef.current &&
      previous?.canScrollForward === true &&
      !next.canScrollForward
    ) {
      pendingFocusRef.current = -1;
    }
    setScrollState((current) =>
      current.measured &&
      current.hasOverflow === next.hasOverflow &&
      current.canScrollBack === next.canScrollBack &&
      current.canScrollForward === next.canScrollForward &&
      current.first === next.first &&
      current.last === next.last &&
      current.total === next.total &&
      current.controlTop === next.controlTop
        ? current
        : next,
    );
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (track === null) return;
    updateScrollState();
    track.addEventListener("scroll", updateScrollState, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateScrollState);
    observer?.observe(track);
    for (const child of track.children) observer?.observe(child);
    return () => {
      track.removeEventListener("scroll", updateScrollState);
      observer?.disconnect();
    };
  }, [children, updateScrollState]);

  useLayoutEffect(updateScrollState, [children, updateScrollState]);

  useLayoutEffect(() => {
    const direction = pendingFocusRef.current;
    if (direction === null) return;
    pendingFocusRef.current = null;
    (direction === -1 ? previousButtonRef : nextButtonRef).current?.focus({ preventScroll: true });
  }, [scrollState]);

  if (Children.count(children) === 0) return null;

  const move = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (track === null) return;
    const maximum = Math.max(0, track.scrollWidth - track.clientWidth);
    const { start, end } = trackInset(track);
    const page = Math.max(0, track.clientWidth - start - end);
    const targetLeft = Math.min(maximum, Math.max(0, track.scrollLeft + direction * page));
    const cards = Array.from(track.children).filter(
      (element): element is HTMLElement => element instanceof HTMLElement,
    );
    const firstVisibleIndex = cards.findIndex(
      (card) => card.offsetLeft - start + card.offsetWidth > targetLeft + 1,
    );
    onPageChange?.(firstVisibleIndex < 0 ? Math.max(0, cards.length - 1) : firstVisibleIndex);
    track.scrollBy({ left: direction * page });
  };
  const moveCardFocus = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) {
      return;
    }

    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const cards = Array.from(event.currentTarget.children);
    const currentIndex = cards.findIndex((card) => card.contains(target));
    if (currentIndex < 0) return;

    const direction = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = currentIndex + direction;
    if (nextIndex < 0 || nextIndex >= cards.length) return;
    const nextCard = cards[nextIndex];
    const nextTarget = nextCard?.querySelector<HTMLElement>(focusableCardTarget);
    if (nextTarget === undefined || nextTarget === null) return;

    event.preventDefault();
    nextTarget.focus({ preventScroll: true });
    nextTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };
  // A card reached with Tab can sit under the edge fade or the next button: bring it fully into
  // the track, so the position line follows the focus (WCAG 2.4.12, 2026-12-10 audit [30]).
  const revealFocusedCard = (event: FocusEvent<HTMLElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches(":focus-visible")) return;
    const card = Array.from(event.currentTarget.children).find((child) => child.contains(target));
    card?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };
  const trackClassName = cn(
    "flex snap-x gap-[var(--space-content-loose)] overflow-x-auto overscroll-x-contain scroll-smooth pb-[var(--space-3)] [scrollbar-width:none] motion-reduce:scroll-auto [&::-webkit-scrollbar]:hidden",
    "snap-mandatory",
  );
  const setTrack = (node: HTMLElement | null) => {
    trackRef.current = node;
  };
  const track =
    listType === "ordered" ? (
      <ol
        {...trackData}
        aria-label={title}
        className={cn(trackClassName, "m-0 list-none p-0", customTrackClassName)}
        data-media-shelf-track
        data-overflow={scrollState.hasOverflow || undefined}
        onFocus={revealFocusedCard}
        onKeyDown={moveCardFocus}
        ref={setTrack}
        role="list"
      >
        {children}
      </ol>
    ) : listType === "unordered" ? (
      <ul
        {...trackData}
        aria-label={title}
        className={cn(trackClassName, "m-0 list-none p-0", customTrackClassName)}
        data-media-shelf-track
        data-overflow={scrollState.hasOverflow || undefined}
        onFocus={revealFocusedCard}
        onKeyDown={moveCardFocus}
        ref={setTrack}
        role="list"
      >
        {children}
      </ul>
    ) : (
      <div
        {...trackData}
        aria-label={title}
        className={cn(trackClassName, customTrackClassName)}
        data-media-shelf-track
        data-overflow={scrollState.hasOverflow || undefined}
        onFocus={revealFocusedCard}
        onKeyDown={moveCardFocus}
        ref={setTrack}
      >
        {children}
      </div>
    );
  const scrollButton = (direction: -1 | 1) => (
    <Button
      aria-label={direction === -1 ? mediaStrings.previous(title) : mediaStrings.next(title)}
      className={
        controlsPlacement === "overlay"
          ? "media-shelf-overlay__button pointer-events-auto rounded-full border-line bg-surface-overlay"
          : "rounded-full"
      }
      // Overlay controls are not rendered at their own end; heading controls keep their place.
      disabled={
        controlsPlacement === "overlay"
          ? undefined
          : direction === -1
            ? !scrollState.canScrollBack
            : !scrollState.canScrollForward
      }
      onClick={() => move(direction)}
      ref={direction === -1 ? previousButtonRef : nextButtonRef}
      size="icon"
      type="button"
      variant="outline"
    >
      {direction === -1 ? (
        <ChevronLeftIcon aria-hidden="true" />
      ) : (
        <ChevronRightIcon aria-hidden="true" />
      )}
    </Button>
  );
  const controlStyle = { top: scrollState.controlTop ?? "50%" };

  const hasHeadingControls = scrollState.hasOverflow && controlsPlacement === "heading";
  const headingAction = (
    <>
      {action}
      {hasHeadingControls ? (
        <span className="hidden gap-[var(--space-content-tight)] fine-hover:flex">
          {scrollButton(-1)}
          {scrollButton(1)}
        </span>
      ) : null}
    </>
  );

  return (
    <section
      aria-label={hideHeading ? title : undefined}
      aria-labelledby={hideHeading ? undefined : headingId}
      className={cn("media-shelf relative min-w-0", className)}
    >
      {hideHeading ? (
        action != null || hasHeadingControls ? (
          <div className="mb-[var(--space-2)] flex justify-end">{headingAction}</div>
        ) : null
      ) : (
        <SectionHeading
          action={headingAction}
          compact={compactHeading}
          description={description}
          headingLevel={headingLevel}
          id={headingId}
          title={title}
        />
      )}
      {/* A position only means something when the shelf can scroll past what is shown. Until the
          track is measured (server render, before hydration) the line keeps its space blank, so
          an overflowing shelf does not push the page down when its position arrives. */}
      {scrollState.measured && !scrollState.hasOverflow && !keepPositionSpace ? null : (
        <p
          className={cn(
            "mb-[var(--space-2)] text-[length:var(--text-caption-size)] text-text-muted",
            !(scrollState.measured && scrollState.hasOverflow) && "invisible",
          )}
          aria-live="polite"
          aria-atomic="true"
        >
          {scrollState.measured && scrollState.hasOverflow
            ? mediaStrings.shelfPosition(scrollState.first, scrollState.last, scrollState.total)
            : "\u00a0"}
        </p>
      )}
      {controlsPlacement === "overlay" ? (
        // The overlay is its own stacking context: fades and controls sit over the cards but never
        // over the sticky header or anything else on the page (04 §7).
        // The controls come before the cards in the DOM, as they do in the heading, so every
        // shelf is tabbed in the same order (2026-12-10 audit [44]); they are drawn over the
        // track either way.
        <div className="media-shelf-overlay relative">
          {scrollState.hasOverflow ? (
            <span className="pointer-events-none absolute inset-0 z-10 hidden fine-hover:block">
              <span
                aria-hidden="true"
                className={cn(
                  "media-shelf-edge-fade media-shelf-edge-fade--start absolute inset-y-0 left-0",
                  !scrollState.canScrollBack && "hidden",
                )}
              />
              <span
                aria-hidden="true"
                className={cn(
                  "media-shelf-edge-fade media-shelf-edge-fade--end absolute inset-y-0 right-0",
                  !scrollState.canScrollForward && "hidden",
                )}
              />
              {scrollState.canScrollBack ? (
                <span
                  className="media-shelf-overlay__control--start absolute left-0 z-10 -translate-y-1/2"
                  style={controlStyle}
                >
                  {scrollButton(-1)}
                </span>
              ) : null}
              {scrollState.canScrollForward ? (
                <span
                  className="media-shelf-overlay__control--end absolute right-0 z-10 -translate-y-1/2"
                  style={controlStyle}
                >
                  {scrollButton(1)}
                </span>
              ) : null}
            </span>
          ) : null}
          {track}
        </div>
      ) : (
        track
      )}
    </section>
  );
}
