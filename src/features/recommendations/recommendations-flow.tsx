"use client";

import { Link } from "@tanstack/react-router";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

import { GenreChips } from "@/components/media/genre-chips";
import { Snackbar, snackbarClassName, type SnackbarNotice } from "@/components/layout/snackbar";
import { Button } from "@/components/design-system/button";
import { PageHeader } from "@/components/layout/page-header";
import { MediaShelf } from "@/components/media/media-shelf";
import { RankingShelf } from "@/components/media/ranking-shelf";
import { EXPAND_SHELF_TRACK_CLASSNAME, useExpandShelf } from "@/components/media/use-expand-shelf";
import { confirmedSeriesVolumeCounts } from "@/domain/catalog/series";
import type { GenreTag } from "@/domain/catalog/types";
import type { ExplanationFactorId } from "@/domain/explanation";
import {
  generateTasteExplanation,
  generateVariedTasteExplanations,
} from "@/domain/explanation/generate";
import {
  groupRecommendationLenses,
  RECOMMENDATION_LENS_CANDIDATE_LIMIT,
} from "@/domain/explanation/lens";
import { recommendationProfileRecords } from "@/domain/profile/catalog-profile";
import {
  createRecommendationFeedbackRecord,
  type CompletedRecommendationReaction,
} from "@/domain/profile/recommendation-feedback";
import { summarizeMangaDna } from "@/domain/profile/dna-summary";
import type {
  ProfileAdjustments,
  RecommendationPolicies,
  UserWorkRecord,
} from "@/domain/profile/types";
import {
  RECOMMENDATION_CACHE_SCHEMA_VERSION,
  RECOMMENDATION_ENGINE_VERSION,
  serializeRecommendationInput,
} from "@/domain/recommendation/input-hash";
import {
  backfillRecommendationPlanEntries,
  selectRecommendationPlanEntries,
} from "@/domain/recommendation/ordering";
import {
  filterPlanForMood,
  type RecommendationMood,
  workMatchesMood,
} from "@/domain/recommendation/mood";
import type {
  RecommendationContext,
  RecommendationInput,
  RecommendationPlanEntry,
} from "@/domain/recommendation/types";
import { useCatalog } from "@/features/catalog/catalog-provider";
import { PopularWorkDiscovery } from "@/features/discovery/popular-work-discovery";
import { usePersistence, UserWorkConflictError } from "@/infrastructure/db";
import {
  explanationLexicon,
  onboardingStrings,
  libraryStrings,
  recommendationStrings,
  tasteStrings,
} from "@/lib/strings";
import { cn } from "@/lib/utils";

import type { PendingRecommendationFeedback, RecommendationRemovalKind } from "./feedback-dialog";
import { FeedbackImpactSummary } from "./feedback-impact-summary";
import { dismissForMood, selectMood, useMoodSession } from "./mood-session";
import { RecommendationCard } from "./recommendation-card";
import { RecommendationCriteriaSummary } from "./recommendation-criteria-summary";
import {
  createRecommendationCoverTargets,
  useRecommendationCovers,
} from "./recommendation-cover-resolver";
import { RecommendationPlanWorkerClient } from "./recommendation-plan-worker-client";
import { RecommendationFilterBar, type VisiblePolicyKey } from "./recommendation-filter-bar";
import { RecommendationMoodBar } from "./recommendation-mood-bar";
import {
  RecommendationShelfNavigation,
  type RecommendationShelf,
  type RecommendationShelfDestination,
} from "./recommendation-shelf-navigation";
import { loadRecommendationMotionList } from "./recommendation-motion-loader";
import { RecommendationsLoadingPage, RecommendationsSkeleton } from "./recommendations-skeleton";
import { RecommendationShelfCard, rankingShelfCardId } from "./recommendation-shelf-card";
import { recallSessionPlan, rememberSessionPlan } from "./session-plan";
import type {
  RecommendationMotionItem,
  RecommendationMotionListProps,
} from "./recommendation-motion-list";

const RECOMMENDATION_CAROUSEL_TRACK_CLASSNAME =
  "recommendations-list relative items-stretch gap-[var(--space-3)] [--featured-card-basis:17rem] sm:[--featured-card-basis:19rem] fine-hover:[--featured-card-basis:21.5rem]";

function scrollToRecommendationShelf(shelf: string, focus = false) {
  const target = document.getElementById(`recommendation-shelf-${shelf}`);
  const heading = target?.querySelector("h2") ?? target?.nextElementSibling?.querySelector("h2");
  if (target === null || !(heading instanceof HTMLElement)) return;
  target.scrollIntoView({ block: "start" });
  if (focus) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

const DEFAULT_POLICIES: RecommendationPolicies = {
  preferCompleted: false,
  preferHidden: false,
  preferVerified: false,
  excludeIncomplete: false,
};
const EMPTY_ADJUSTMENTS: ProfileAdjustments = { axes: {}, themes: {} };
const EMPTY_RECORDS: readonly UserWorkRecord[] = [];

/** What a 「読んだ」/「興味なし」 removal replaced, so the snackbar can put it back. */
type RecommendationRemoval = Readonly<{
  kind: RecommendationRemovalKind;
  workId: string;
  title: string;
  updatedAt: string;
  previousRecord: UserWorkRecord | undefined;
  previousVisibleEntries: RecommendationPlanEntry[];
  removedVisibleEntries: RecommendationPlanEntry[];
}>;
/**
 * Why the stale-input 「更新」 notice waits after an undoable removal (「読んだ」 or 「興味なし」,
 * 03 §5): the removal is still being saved or its follow-up sheet is open, its 「元に戻す」 notice
 * is on screen, or an undo has not yet reached the hashed input.
 */
type StaleNoticeHold =
  | Readonly<{ kind: "pending" }>
  | Readonly<{ kind: "undoNotice"; noticeId: number }>
  | Readonly<{ kind: "undoing"; workId: string; updatedAt: string }>;
function mergeFeedbackRecord(previous: UserWorkRecord | undefined, feedback: UserWorkRecord) {
  const next = { ...previous, ...feedback };
  if (next.reaction !== "disliked") delete next.negativeReasons;
  if (next.readingState !== "dropped") delete next.droppedReasons;
  return next;
}

const FEATURED_RECOMMENDATION_LIMIT = 10;
const RANKING_RECOMMENDATION_LIMIT = 10;
type RecommendationMotionListComponent = ComponentType<RecommendationMotionListProps>;
const FeedbackDialog = lazy(async () => {
  const module = await import("./feedback-dialog");
  return { default: module.FeedbackDialog };
});
const QuickPreviewDialog = lazy(async () => {
  const module = await import("@/components/media/quick-preview-dialog");
  return { default: module.QuickPreviewDialog };
});
type MotionFocusTarget = Readonly<{
  workId: string;
  action: "completed" | "hidden" | null;
}>;
type RecommendationsFlowProps = Readonly<{
  context: RecommendationContext | null;
  onReady?: () => void;
  restoreShelfFromUrl?: boolean;
  previewWorkId?: string;
  genre?: GenreTag;
  mood?: RecommendationMood | null;
  onMoodChange?: (mood: RecommendationMood | null) => void;
  shelf?: string;
  onPreviewOpen?: (workId: string) => void;
  onPreviewClose?: () => void;
  onGenreChange?: (genre: GenreTag | undefined) => void;
  onShelfChange?: (shelf: RecommendationShelf | undefined) => void;
}>;

function StaticRecommendationItems({
  items,
  entryConsumed,
}: Readonly<{ items: readonly RecommendationMotionItem[]; entryConsumed: RefObject<boolean> }>) {
  const entryElements = useRef(new Map<string, HTMLLIElement>());
  useLayoutEffect(() => {
    if (entryConsumed.current || typeof window.matchMedia !== "function") return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (
      typeof preference.addEventListener !== "function" ||
      typeof preference.removeEventListener !== "function"
    )
      return;
    const animations: Animation[] = [];
    const finish = () => animations.forEach((animation) => animation.cancel());
    // The Shelf's layout effect first restores the canonical copy and scroll position.
    const frame = window.requestAnimationFrame(() => {
      if (entryConsumed.current) return;
      entryConsumed.current = true;
      const visible = [...entryElements.current.values()]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          const track = element.parentElement?.getBoundingClientRect();
          return (
            track !== undefined &&
            rect.bottom > 0 &&
            rect.top < window.innerHeight &&
            rect.right > Math.max(0, track.left) &&
            rect.left < Math.min(window.innerWidth, track.right)
          );
        })
        .slice(0, 4);
      visible.forEach((element, index) => {
        if (typeof element.animate !== "function") return;
        animations.push(
          element.animate(
            preference.matches
              ? [{ opacity: 0.7 }, { opacity: 1 }]
              : [
                  { opacity: 0.7, transform: "translateY(8px)" },
                  { opacity: 1, transform: "none" },
                ],
            {
              duration: preference.matches ? 160 : 240,
              delay: preference.matches ? 0 : index * 60,
              easing: "ease-out",
              fill: "backwards",
            },
          ),
        );
      });
    });
    preference.addEventListener("change", finish);
    return () => {
      window.cancelAnimationFrame(frame);
      preference.removeEventListener("change", finish);
      finish();
    };
  }, [entryConsumed]);
  return (
    <>
      {items.map((item) => (
        <li
          className="basis-[var(--featured-card-basis)] shrink-0 snap-start overflow-visible"
          data-recommendation-work-id={item.workId}
          ref={(element) => {
            if (element === null) entryElements.current.delete(item.workId);
            else entryElements.current.set(item.workId, element);
          }}
          key={item.workId}
          {...(item.animateIn
            ? { "data-reduced-motion": "fade", "data-reduced-motion-enter": "" }
            : {})}
        >
          {item.content}
        </li>
      ))}
    </>
  );
}

function FeaturedRecommendationState({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <section
      aria-labelledby="recommendation-featured-heading"
      className="grid scroll-mt-[var(--space-4)] md:scroll-mt-[calc(var(--control-min-size)+var(--space-2))] gap-[var(--space-content)]"
      id="recommendation-shelf-featured"
    >
      <h2
        className="border-l-[length:var(--space-1)] border-accent pl-[var(--space-4)]"
        id="recommendation-featured-heading"
      >
        {recommendationStrings.shelves.featured.title()}
      </h2>
      {children}
    </section>
  );
}

function planReferencesCurrentInput(
  plan: readonly RecommendationPlanEntry[],
  input: RecommendationInput,
) {
  const catalogWorkIds = new Set(input.catalog.works.map((work) => work.id));
  const profileWorkIds = new Set(
    input.catalog.works
      .filter((work) => work.eligibility.recommendationEligible)
      .map((work) => work.id),
  );
  const positiveAnchorIds = new Set(
    recommendationProfileRecords(input.records, input.catalog.works)
      .filter((record) => record.reaction === "favorite" || record.reaction === "liked")
      .map((record) => record.workId),
  );
  const seen = new Set<string>();
  return plan.every((entry) => {
    const metadata = input.context.constraintByWorkId[entry.workId];
    if (
      seen.has(entry.workId) ||
      !catalogWorkIds.has(entry.workId) ||
      !positiveAnchorIds.has(entry.bestAnchorId) ||
      metadata === undefined ||
      metadata.workId !== entry.workId ||
      entry.contributions.some((contribution) =>
        contribution.anchorWorkIds.some((workId) => !profileWorkIds.has(workId)),
      )
    ) {
      return false;
    }
    seen.add(entry.workId);
    return true;
  });
}

async function sha256(value: string) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function recommendationInputHash(input: RecommendationInput) {
  return sha256(serializeRecommendationInput(input));
}

export function RecommendationsFlow({
  context,
  genre,
  mood: urlMood,
  onMoodChange,
  onGenreChange,
  onReady,
  restoreShelfFromUrl = true,
  onPreviewClose,
  onPreviewOpen,
  onShelfChange,
  previewWorkId,
  shelf,
}: RecommendationsFlowProps) {
  const catalog = useCatalog();
  const {
    adjustments: storedAdjustments,
    getProviderCache,
    getRecommendationCache,
    policies: storedPolicies,
    savePolicies,
    saveProviderCache,
    saveRecommendationCache,
    addUserWorkIfAbsent,
    removeUserWorkIfUnchanged,
    saveUserWork,
    status,
    userWorks,
    externalWorks,
  } = usePersistence();
  const [localPolicies, setLocalPolicies] = useState<RecommendationPolicies | null>(null);
  // The one open shelf card panel on the page: a lens card's work ID, or `ranking:<workId>` for
  // a ranks 11-20 card, since the same work can be in both shelves.
  const expandShelf = useExpandShelf();
  const introRef = useRef<HTMLDivElement>(null);
  const featuredEntryConsumed = useRef(false);
  const restoredShelf = useRef<string | undefined>(undefined);
  const [isPolicySaving, setIsPolicySaving] = useState(false);
  const [plan, setPlan] = useState<RecommendationPlanEntry[] | null>(null);
  const [planPolicies, setPlanPolicies] = useState<RecommendationPolicies | null>(null);
  const [visibleEntries, setVisibleEntries] = useState<RecommendationPlanEntry[]>([]);
  const [displayedHash, setDisplayedHash] = useState<string | null>(null);
  const [currentHashResult, setCurrentHashResult] = useState<{
    input: RecommendationInput;
    hash: string;
  } | null>(null);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [isComputing, setIsComputing] = useState(false);
  const [calculationError, setCalculationError] = useState("");
  const [actionError, setActionError] = useState("");
  const [liveAnnouncement, setLiveAnnouncement] = useState({ sequence: 0, text: "" });
  const [busyWorkIds, setBusyWorkIds] = useState<ReadonlySet<string>>(new Set());
  const [optimisticPlannedIds, setOptimisticPlannedIds] = useState<ReadonlySet<string>>(new Set());
  const [backfillIds, setBackfillIds] = useState<ReadonlySet<string>>(new Set());
  const [feedback, setFeedback] = useState<PendingRecommendationFeedback | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackBaseBusy, setFeedbackBaseBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState("");
  const [undoNotice, setUndoNotice] = useState<SnackbarNotice | undefined>(undefined);
  const [staleNoticeHold, setStaleNoticeHold] = useState<StaleNoticeHold | null>(null);
  const lastRemoval = useRef<RecommendationRemoval | null>(null);
  const undoNoticeSequence = useRef(0);
  const [MotionList, setMotionList] = useState<RecommendationMotionListComponent | null>(null);
  const [recommendationPlanWorker] = useState(() => new RecommendationPlanWorkerClient());
  const calculationSequence = useRef(0);
  const calculationInFlight = useRef(false);
  const hashSequence = useRef(0);
  const initialLoadHash = useRef<string | null>(null);
  const policySaveInFlight = useRef(false);
  const feedbackBaseInFlight = useRef(false);
  const [excludedWorkIds, setExcludedWorkIds] = useState<ReadonlySet<string>>(new Set());
  const articleRefs = useRef(new Map<string, HTMLElement>());
  const updateButtonRef = useRef<HTMLButtonElement>(null);
  const restoreUpdateFocus = useRef(false);
  const motionAllowed = useRef(false);
  const motionListActive = useRef(false);
  const loadedMotionList = useRef<RecommendationMotionListComponent | null>(null);
  const motionListRequest = useRef<Promise<void> | null>(null);
  const pendingMotionFocus = useRef<MotionFocusTarget | null>(null);
  const [previewOpener, setPreviewOpener] = useState<HTMLElement | null>(null);
  const [previewShelf, setPreviewShelf] = useState<"ranking" | undefined>(undefined);
  const records = userWorks ?? EMPTY_RECORDS;
  const libraryRecords = [...records, ...(externalWorks ?? []).map((work) => work.record)];
  const profileRecords = useMemo(
    () => recommendationProfileRecords(records, catalog.works),
    [catalog.works, records],
  );
  const adjustments = storedAdjustments ?? EMPTY_ADJUSTMENTS;
  const policies = localPolicies ?? storedPolicies ?? DEFAULT_POLICIES;
  const worksById = useMemo(
    () => new Map(catalog.works.map((work) => [work.id, work] as const)),
    [catalog.works],
  );
  const seriesVolumeCounts = useMemo(
    () =>
      confirmedSeriesVolumeCounts(
        catalog,
        (workId) => context?.constraintByWorkId[workId]?.volumeCount,
        catalog.works.map((work) => work.id),
      ),
    [catalog, context],
  );
  const recommendationInput = useMemo<RecommendationInput | null>(() => {
    if (
      userWorks === undefined ||
      storedAdjustments === undefined ||
      storedPolicies === undefined ||
      context === null
    ) {
      return null;
    }
    return {
      catalog,
      records: userWorks,
      adjustments,
      policies,
      context,
    };
  }, [adjustments, catalog, context, policies, storedAdjustments, storedPolicies, userWorks]);
  const dnaSummary = useMemo(
    () => summarizeMangaDna(catalog.works, profileRecords),
    [catalog.works, profileRecords],
  );
  const plannedIds = useMemo(() => {
    const ids = new Set(optimisticPlannedIds);
    records.forEach((record) => {
      if (record.readingState === "planned") ids.add(record.workId);
    });
    return ids;
  }, [optimisticPlannedIds, records]);
  // Mood narrows the already ranked plan; scores, reasons, and order stay the plan's own.
  const moodSession = useMoodSession(catalog.catalogVersion);
  const mood = urlMood === undefined ? moodSession.mood : urlMood;
  const moodDismissedWorkIds = useMemo(
    () => new Set(mood === null ? [] : (moodSession.dismissedByMood[mood] ?? [])),
    [mood, moodSession.dismissedByMood],
  );
  const moodPlan = useMemo(
    () =>
      mood === null || plan === null
        ? null
        : filterPlanForMood({
            plan,
            worksById,
            mood,
            dismissedWorkIds: moodDismissedWorkIds,
            excludedWorkIds,
          }),
    [excludedWorkIds, mood, moodDismissedWorkIds, plan, worksById],
  );
  const moodVisibleEntries = useMemo(
    () =>
      moodPlan === null
        ? null
        : selectRecommendationPlanEntries(moodPlan, planPolicies ?? policies),
    [moodPlan, planPolicies, policies],
  );
  const displayedEntries = moodVisibleEntries ?? visibleEntries;
  // Ranks 11-20 continue the all-genre list with the same list constraints.
  // A short top list means the constraints found nothing more, so ranks 11-20 stay empty.
  const rankingPlanEntries = useMemo(() => {
    const hasCatalogData = (entry: RecommendationPlanEntry) =>
      !excludedWorkIds.has(entry.workId) &&
      worksById.has(entry.workId) &&
      context?.constraintByWorkId[entry.workId] !== undefined;
    const renderedEntries = displayedEntries.filter(hasCatalogData);
    if (renderedEntries.length < FEATURED_RECOMMENDATION_LIMIT) return [];
    const renderedWorkIds = new Set(renderedEntries.map((entry) => entry.workId));
    const candidates = (moodPlan ?? plan ?? []).filter(hasCatalogData);
    const rankingWorkIds = new Set(
      selectRecommendationPlanEntries(
        candidates.filter((entry) => !renderedWorkIds.has(entry.workId)),
        planPolicies ?? policies,
        RANKING_RECOMMENDATION_LIMIT,
      ).map((entry) => entry.workId),
    );
    return candidates.filter((entry) => rankingWorkIds.has(entry.workId));
  }, [
    context,
    displayedEntries,
    excludedWorkIds,
    moodPlan,
    plan,
    planPolicies,
    policies,
    worksById,
  ]);
  const explanations = useMemo(
    () =>
      generateVariedTasteExplanations(
        [
          ...displayedEntries,
          ...(moodPlan ?? plan ?? [])
            .filter(
              (entry) => genre === undefined || worksById.get(entry.workId)?.genres.includes(genre),
            )
            .slice(0, RECOMMENDATION_LENS_CANDIDATE_LIMIT),
          // Last, so their cards and Quick Preview share one reason without changing the rest.
          ...rankingPlanEntries,
        ].map((entry) => ({
          workId: entry.workId,
          contributions: entry.contributions,
          confidenceLevel: entry.confidenceLevel,
          lexicon: explanationLexicon,
          resolveTitle: (workId: string) => worksById.get(workId)?.title,
        })),
      ),
    [displayedEntries, genre, moodPlan, plan, rankingPlanEntries, worksById],
  );
  const {
    discoveryEntries,
    featuredEntries,
    lensShelves,
    previewEntry,
    rankingEntries,
    renderedEntries,
  } = useMemo(() => {
    const nextRenderedEntries = displayedEntries.flatMap((entry) => {
      if (excludedWorkIds.has(entry.workId)) return [];
      const work = worksById.get(entry.workId);
      const metadata = context?.constraintByWorkId[entry.workId];
      return work === undefined || metadata === undefined ? [] : [{ entry, metadata, work }];
    });
    const withCatalogData = (entries: readonly RecommendationPlanEntry[]) =>
      entries.flatMap((entry) => {
        if (excludedWorkIds.has(entry.workId)) return [];
        const work = worksById.get(entry.workId);
        const metadata = context?.constraintByWorkId[entry.workId];
        return work === undefined || metadata === undefined ? [] : [{ entry, metadata, work }];
      });
    const nextAllPlanEntries = withCatalogData(plan ?? []);
    // Shelves draw from the same mood-filtered candidates as the main list.
    const candidatePlanEntries = moodPlan === null ? nextAllPlanEntries : withCatalogData(moodPlan);
    // A genre can use the full ranked candidate pool, even when the all-genre Top 10 misses it.
    const nextFeaturedEntries = (
      genre === undefined
        ? nextRenderedEntries
        : candidatePlanEntries.filter(({ work }) => work.genres.includes(genre))
    ).slice(0, FEATURED_RECOMMENDATION_LIMIT);
    const visibleWorkIds = new Set(nextFeaturedEntries.map(({ entry }) => entry.workId));
    const auxiliaryEntries = candidatePlanEntries.filter(
      ({ entry, work }) =>
        !visibleWorkIds.has(entry.workId) && (genre === undefined || work.genres.includes(genre)),
    );
    const resolveTitle = (workId: string) => worksById.get(workId)?.title;
    const lenses = groupRecommendationLenses({
      items: auxiliaryEntries,
      leadReasonOf: ({ entry }) =>
        (
          explanations.get(entry.workId) ??
          generateTasteExplanation({
            contributions: entry.contributions,
            confidenceLevel: entry.confidenceLevel,
            lexicon: explanationLexicon,
            resolveTitle,
          })
        ).positiveReasons[0],
      lexicon: explanationLexicon,
      resolveTitle,
    });
    // Anchor lenses always precede the factor lens, so the index is the anchor ordinal.
    const nextLensShelves = lenses.map((lens, index) => {
      if (lens.kind === "factor") {
        return {
          key: "factor",
          variant: "factor" as const,
          navigationLabel: recommendationStrings.lensShelves.factor.navigationLabel(
            lens.factorLabel,
          ),
          title: recommendationStrings.lensShelves.factor.title(lens.factorLabel),
          items: lens.items,
        };
      }
      return {
        key: index === 0 ? "anchor" : `anchor-${String(index + 1)}`,
        variant: "anchor" as const,
        navigationLabel: recommendationStrings.lensShelves.anchor.navigationLabel(lens.anchorTitle),
        title: recommendationStrings.lensShelves.anchor.title(lens.anchorTitle),
        items: lens.items,
      };
    });
    const usedAuxiliaryIds = new Set(
      nextLensShelves.flatMap(({ items }) => items.map(({ entry }) => entry.workId)),
    );
    const nextDiscoveryEntries = auxiliaryEntries
      .filter(({ entry }) => entry.isDiscovery && !usedAuxiliaryIds.has(entry.workId))
      .slice(0, 6);

    return {
      discoveryEntries: nextDiscoveryEntries,
      featuredEntries: nextFeaturedEntries,
      lensShelves: nextLensShelves,
      previewEntry: nextAllPlanEntries.find(({ entry }) => entry.workId === previewWorkId) ?? null,
      rankingEntries: withCatalogData(rankingPlanEntries),
      renderedEntries: nextRenderedEntries,
    };
  }, [
    context,
    displayedEntries,
    explanations,
    excludedWorkIds,
    genre,
    moodPlan,
    plan,
    previewWorkId,
    rankingPlanEntries,
    worksById,
  ]);
  const shelfDestinations = useMemo<RecommendationShelfDestination[]>(() => {
    const destination = (key: "discovery" | "ranking") => ({
      key,
      ...recommendationStrings.shelves[key],
    });
    return [
      {
        key: "featured",
        navigationLabel: recommendationStrings.shelves.featured.navigationLabel,
        title: recommendationStrings.shelves.featured.title(featuredEntries.length),
      },
      ...lensShelves.map(({ key, navigationLabel, title }) => ({ key, navigationLabel, title })),
      ...(discoveryEntries.length > 0 ? [destination("discovery")] : []),
      ...(rankingEntries.length > 0 ? [destination("ranking")] : []),
    ];
  }, [discoveryEntries.length, featuredEntries.length, lensShelves, rankingEntries.length]);
  const coverWorkIds = useMemo(() => {
    const orderedIds = [
      ...featuredEntries.map(({ entry }) => entry.workId),
      ...rankingEntries.map(({ entry }) => entry.workId),
      ...lensShelves.flatMap(({ items }) => items.map(({ entry }) => entry.workId)),
      ...discoveryEntries.map(({ entry }) => entry.workId),
      ...(previewEntry === null ? [] : [previewEntry.entry.workId]),
    ];
    return [...new Set(orderedIds)];
  }, [discoveryEntries, lensShelves, featuredEntries, previewEntry, rankingEntries]);
  const recommendationCoverTargets = useMemo(
    () => createRecommendationCoverTargets(catalog, coverWorkIds),
    [catalog, coverWorkIds],
  );
  const {
    coverUrls: recommendationCoverUrls,
    itemCaptions,
    requestCover,
  } = useRecommendationCovers({
    targets: recommendationCoverTargets,
    getProviderCache,
    saveProviderCache,
  });
  const announce = useCallback((text: string) => {
    setLiveAnnouncement((current) => ({ sequence: current.sequence + 1, text }));
  }, []);

  useEffect(
    () => () => {
      calculationSequence.current += 1;
      recommendationPlanWorker.terminate();
    },
    [recommendationPlanWorker],
  );

  const captureMotionFocus = useCallback((): MotionFocusTarget | null => {
    const activeElement = document.activeElement;
    if (!(activeElement instanceof HTMLElement)) return null;
    const listItem = activeElement.closest<HTMLElement>("li[data-recommendation-work-id]");
    const workId = listItem?.dataset.recommendationWorkId;
    if (workId === undefined) return null;
    const action = activeElement.dataset.recommendationAction;
    return {
      workId,
      action: action === "completed" || action === "hidden" ? action : null,
    };
  }, []);

  const requestRemovalMotion = useCallback(() => {
    if (
      !motionAllowed.current ||
      motionListRequest.current !== null ||
      calculationInFlight.current ||
      policySaveInFlight.current ||
      feedbackBaseInFlight.current
    ) {
      return;
    }
    try {
      motionListRequest.current = loadRecommendationMotionList().then(
        (component) => {
          loadedMotionList.current = component;
        },
        () => undefined,
      );
    } catch {
      motionListRequest.current = Promise.resolve();
    }
  }, []);

  const activateLoadedMotionList = useCallback(() => {
    const component = loadedMotionList.current;
    if (!motionAllowed.current || motionListActive.current || component === null) return false;
    pendingMotionFocus.current = captureMotionFocus();
    motionListActive.current = true;
    flushSync(() => setMotionList(() => component));
    return true;
  }, [captureMotionFocus]);

  const deactivateMotionList = useCallback(() => {
    if (!motionListActive.current) return;
    pendingMotionFocus.current = captureMotionFocus();
    motionListActive.current = false;
    setMotionList(null);
  }, [captureMotionFocus]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    let mediaQuery: MediaQueryList;
    try {
      mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    } catch {
      return;
    }
    if (typeof mediaQuery.addEventListener !== "function") return;
    motionAllowed.current = !mediaQuery.matches;
    const handleChange = (event: MediaQueryListEvent) => {
      motionAllowed.current = !event.matches;
      if (event.matches && motionListActive.current) {
        deactivateMotionList();
      }
    };
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [deactivateMotionList]);

  useLayoutEffect(() => {
    const target = pendingMotionFocus.current;
    if (target === null) return;
    pendingMotionFocus.current = null;
    const article = articleRefs.current.get(target.workId);
    if (article === undefined) return;
    const action =
      target.action === null
        ? null
        : article.querySelector<HTMLButtonElement>(
            `[data-recommendation-action="${target.action}"]`,
          );
    if (action !== null && !action.disabled) action.focus();
    else article.focus();
  }, [MotionList]);

  useEffect(() => {
    if (plan === null || restoredShelf.current === shelf) return;
    restoredShelf.current = shelf;
    if (shelf !== undefined && restoreShelfFromUrl) scrollToRecommendationShelf(shelf);
  }, [plan, restoreShelfFromUrl, shelf]);

  useEffect(() => {
    if (plan !== null || calculationError !== "") onReady?.();
  }, [calculationError, onReady, plan]);

  useLayoutEffect(() => {
    if (isComputing || !restoreUpdateFocus.current) return;
    restoreUpdateFocus.current = false;
    if (
      document.activeElement !== document.body &&
      document.activeElement !== updateButtonRef.current
    ) {
      return;
    }
    (updateButtonRef.current ?? document.getElementById("recommendation-page-heading"))?.focus({
      preventScroll: true,
    });
  }, [calculationError, displayedHash, isComputing]);

  useEffect(() => {
    if (
      plan !== null &&
      previewWorkId !== undefined &&
      (!plan.some((entry) => entry.workId === previewWorkId) || excludedWorkIds.has(previewWorkId))
    ) {
      onPreviewClose?.();
    }
  }, [excludedWorkIds, onPreviewClose, plan, previewWorkId]);

  useEffect(() => {
    if (recommendationInput === null) return;
    const sequence = hashSequence.current + 1;
    hashSequence.current = sequence;
    void recommendationInputHash(recommendationInput).then(
      (hash) => {
        if (hashSequence.current === sequence) {
          setCurrentHashResult({ input: recommendationInput, hash });
        }
      },
      () => {
        if (hashSequence.current === sequence) {
          setCalculationError(recommendationStrings.errors.calculation);
        }
      },
    );
  }, [recommendationInput]);
  const currentHash =
    currentHashResult?.input === recommendationInput ? currentHashResult.hash : null;

  const loadPlan = useCallback(
    async (
      input: RecommendationInput,
      inputHash: string,
      options: Readonly<{ allowCache: boolean; announcement?: string }>,
    ) => {
      const isInitialCalculation = plan === null;
      const sequence = calculationSequence.current + 1;
      const startedAt = performance.now();
      calculationSequence.current = sequence;
      calculationInFlight.current = true;
      setCalculationError("");
      setActionError("");
      setIsComputing(true);
      setShowSkeleton(false);
      const skeletonTimer = window.setTimeout(() => {
        if (isInitialCalculation && calculationSequence.current === sequence) {
          setShowSkeleton(true);
        }
      }, 200);

      let unsavedPlan: RecommendationPlanEntry[] | null = null;
      try {
        const cached = !options.allowCache
          ? null
          : (recallSessionPlan(inputHash) ?? (await getRecommendationCache(inputHash)));
        if (calculationSequence.current !== sequence) return false;
        const cachedPlanIsUsable =
          cached !== null && planReferencesCurrentInput(cached.plan, input);
        const nextPlan = cachedPlanIsUsable
          ? cached.plan
          : await recommendationPlanWorker.build(input);
        if (!planReferencesCurrentInput(nextPlan, input)) {
          throw new Error("Recommendation plan does not match the current catalog context");
        }
        const nextVisible = selectRecommendationPlanEntries(nextPlan, input.policies);
        if (!cachedPlanIsUsable) unsavedPlan = nextPlan;
        rememberSessionPlan({ inputHash, plan: nextPlan });
        if (
          isInitialCalculation &&
          performance.now() - startedAt >= 200 &&
          calculationSequence.current === sequence
        ) {
          setShowSkeleton(true);
          await new Promise<void>((resolve) => {
            window.requestAnimationFrame(() => resolve());
          });
        }
        if (calculationSequence.current !== sequence) return false;
        deactivateMotionList();
        setExcludedWorkIds(new Set());
        setPlan(nextPlan);
        setPlanPolicies(input.policies);
        setVisibleEntries(nextVisible);
        setBackfillIds(new Set());
        setDisplayedHash(inputHash);
        if (options.announcement !== undefined) {
          const unchanged =
            !isInitialCalculation &&
            nextVisible.map((entry) => entry.workId).join() ===
              visibleEntries.map((entry) => entry.workId).join();
          announce(
            unchanged ? recommendationStrings.announcements.updatedUnchanged : options.announcement,
          );
        }
        return true;
      } catch {
        if (calculationSequence.current === sequence) {
          setCalculationError(recommendationStrings.errors.calculation);
        }
        return false;
      } finally {
        window.clearTimeout(skeletonTimer);
        if (unsavedPlan !== null) {
          const record = {
            schemaVersion: RECOMMENDATION_CACHE_SCHEMA_VERSION,
            engineVersion: RECOMMENDATION_ENGINE_VERSION,
            inputHash,
            plan: unsavedPlan,
            computedAt: new Date().toISOString(),
          };
          // Saving validates and copies the whole plan; let the list paint first.
          window.setTimeout(() => void saveRecommendationCache(record).catch(() => undefined), 0);
        }
        if (calculationSequence.current === sequence) {
          calculationInFlight.current = false;
          setShowSkeleton(false);
          setIsComputing(false);
        }
      }
    },
    [
      announce,
      deactivateMotionList,
      getRecommendationCache,
      plan,
      recommendationPlanWorker,
      saveRecommendationCache,
      visibleEntries,
    ],
  );

  useEffect(() => {
    if (
      recommendationInput === null ||
      currentHash === null ||
      displayedHash !== null ||
      initialLoadHash.current === currentHash
    ) {
      return;
    }
    initialLoadHash.current = currentHash;
    void loadPlan(recommendationInput, currentHash, { allowCache: true });
  }, [currentHash, displayedHash, loadPlan, recommendationInput]);

  const setWorkBusy = (workId: string, busy: boolean) => {
    setBusyWorkIds((current) => {
      const next = new Set(current);
      if (busy) next.add(workId);
      else next.delete(workId);
      return next;
    });
  };

  const focusAfterDialog = (workId: string | null, shelf?: "ranking") => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const target =
          workId === null
            ? null
            : shelf === "ranking"
              ? document
                  .getElementById(rankingShelfCardId(workId))
                  ?.querySelector<HTMLAnchorElement>("a")
              : (articleRefs.current.get(workId) ??
                document
                  .getElementById(`recommendation-shelf-work-${workId}`)
                  ?.querySelector<HTMLAnchorElement>("a"));
        if (target?.isConnected) {
          target.focus();
        } else {
          if (updateButtonRef.current !== null) updateButtonRef.current.focus();
          else document.getElementById("recommendation-page-heading")?.focus();
        }
      });
    });
  };

  const undoRemoval = async (removal: RecommendationRemoval) => {
    if (calculationInFlight.current || policySaveInFlight.current || feedbackBaseInFlight.current) {
      return;
    }
    feedbackBaseInFlight.current = true;
    setFeedbackBaseBusy(true);
    // An undone removal keeps the 「更新」 notice back until the restored input is hashed, so a
    // list that is current again never flashes it.
    setStaleNoticeHold({ kind: "undoing", workId: removal.workId, updatedAt: removal.updatedAt });
    setUndoNotice(undefined);
    setActionError("");
    try {
      // A newer write from another screen is never overwritten or deleted.
      if (removal.previousRecord !== undefined) {
        await saveUserWork(
          { ...removal.previousRecord, updatedAt: new Date().toISOString() },
          removal.updatedAt,
        );
      } else {
        const result = await removeUserWorkIfUnchanged(removal.workId, removal.updatedAt);
        if (result !== "removed") {
          setStaleNoticeHold(null);
          announce(recommendationStrings.announcements.undoConflict);
          return;
        }
      }
      if (lastRemoval.current === removal) lastRemoval.current = null;
      setExcludedWorkIds((current) => {
        const next = new Set(current);
        next.delete(removal.workId);
        return next;
      });
      // Restore the exact previous list only when nothing else has changed it since.
      setVisibleEntries((current) =>
        current === removal.removedVisibleEntries ? removal.previousVisibleEntries : current,
      );
      setBackfillIds(new Set([removal.workId]));
      announce(recommendationStrings.announcements.undone(removal.title));
    } catch (error) {
      setStaleNoticeHold(null);
      setActionError(
        error instanceof UserWorkConflictError
          ? recommendationStrings.announcements.undoConflict
          : recommendationStrings.announcements.undoFailed,
      );
    } finally {
      feedbackBaseInFlight.current = false;
      setFeedbackBaseBusy(false);
    }
  };

  // The removal line is replaced by the undoable confirmation in the same corner, so only one
  // notice is ever on screen.
  const showUndoNotice = (removal: RecommendationRemoval, text: string) => {
    const id = (undoNoticeSequence.current += 1);
    announce("");
    // The undoable notice has the corner to itself; 「更新」 waits until it is gone (03 §5).
    setStaleNoticeHold({ kind: "undoNotice", noticeId: id });
    setUndoNotice({
      id,
      text,
      tone: "status",
      action: {
        label: recommendationStrings.announcements.undo,
        onAction: () => void undoRemoval(removal),
      },
    });
  };

  const closeFeedback = () => {
    const focusWorkId = feedback?.focusWorkId ?? null;
    const removal = lastRemoval.current;
    setFeedback(null);
    setFeedbackError("");
    focusAfterDialog(focusWorkId, feedback?.focusShelf);
    if (removal !== null && removal.workId === feedback?.workId) {
      showUndoNotice(
        removal,
        recommendationStrings.announcements.recorded[removal.kind](removal.title),
      );
    } else {
      // Nothing to undo, so nothing keeps 「更新」 back.
      setStaleNoticeHold(null);
    }
  };

  const savePlanned = async (entry: RecommendationPlanEntry) => {
    if (
      plannedIds.has(entry.workId) ||
      calculationInFlight.current ||
      policySaveInFlight.current ||
      feedbackBaseInFlight.current
    ) {
      return;
    }
    const work = worksById.get(entry.workId);
    if (work === undefined) return;
    setWorkBusy(entry.workId, true);
    setActionError("");
    try {
      const result = await addUserWorkIfAbsent(
        createRecommendationFeedbackRecord({
          action: "planned",
          workId: entry.workId,
          updatedAt: new Date().toISOString(),
        }),
      );
      if (result.kind === "preserved-unknown") throw new Error("Saved record unavailable");
      if (result.record.readingState === "planned") {
        setOptimisticPlannedIds((current) => new Set(current).add(entry.workId));
      } else {
        setExcludedWorkIds((current) => new Set(current).add(entry.workId));
        onPreviewClose?.();
      }
      announce(
        result.kind === "added"
          ? recommendationStrings.announcements.planned(work.title)
          : recommendationStrings.announcements.alreadyRecorded(work.title),
      );
    } catch {
      setActionError(recommendationStrings.errors.feedback);
    } finally {
      setWorkBusy(entry.workId, false);
    }
  };

  const dismissForToday = (entry: RecommendationPlanEntry, origin?: "ranking") => {
    const work = worksById.get(entry.workId);
    if (
      mood === null ||
      work === undefined ||
      calculationInFlight.current ||
      policySaveInFlight.current ||
      feedbackBaseInFlight.current
    ) {
      return;
    }
    // A ranks 11-20 card keeps focus in its own shelf, even when a lens shelf has the work too.
    const rankingShelf = rankingEntries.map(({ entry: item }) => item);
    const shelf = [
      ...(origin === "ranking" ? [rankingShelf] : []),
      ...lensShelves.map(({ items }) => items.map(({ entry: item }) => item)),
      discoveryEntries.map(({ entry: item }) => item),
      displayedEntries,
    ].find((entries) => entries.some((candidate) => candidate.workId === entry.workId));
    const index = shelf?.findIndex((candidate) => candidate.workId === entry.workId) ?? -1;
    const neighbor = index < 0 ? undefined : (shelf?.[index + 1] ?? shelf?.[index - 1]);
    if (displayedEntries.some((candidate) => candidate.workId === entry.workId)) {
      activateLoadedMotionList();
    }
    if (previewWorkId === entry.workId) onPreviewClose?.();
    expandShelf.close();
    setBackfillIds(new Set());
    dismissForMood(mood, entry.workId, catalog.catalogVersion);
    announce(recommendationStrings.mood.dismissed(work.title));
    focusAfterDialog(neighbor?.workId ?? null, shelf === rankingShelf ? "ranking" : undefined);
  };

  const changeMood = (nextMood: RecommendationMood | null) => {
    if (calculationInFlight.current || policySaveInFlight.current || feedbackBaseInFlight.current) {
      return;
    }
    deactivateMotionList();
    expandShelf.close();
    setBackfillIds(new Set());
    selectMood(nextMood, catalog.catalogVersion);
    onMoodChange?.(nextMood);
  };

  const removeForFeedback = async (
    entry: RecommendationPlanEntry,
    kind: RecommendationRemovalKind,
    origin?: "ranking",
  ) => {
    const work = worksById.get(entry.workId);
    if (
      work === undefined ||
      plan === null ||
      calculationInFlight.current ||
      policySaveInFlight.current ||
      feedbackBaseInFlight.current
    ) {
      return;
    }
    feedbackBaseInFlight.current = true;
    setFeedbackBaseBusy(true);
    setWorkBusy(entry.workId, true);
    setActionError("");
    // Held through the save and, for 「読んだ」, its follow-up sheet until the undoable notice.
    setStaleNoticeHold({ kind: "pending" });
    setUndoNotice(undefined);
    const previousRecord = records.find((record) => record.workId === entry.workId);
    const previousVisibleEntries = visibleEntries;
    const updatedAt = new Date().toISOString();
    const requestedMotionList = motionListRequest.current;
    try {
      await saveUserWork(
        mergeFeedbackRecord(
          previousRecord,
          kind === "completed"
            ? createRecommendationFeedbackRecord({
                action: "completed",
                workId: entry.workId,
                updatedAt,
                reaction: "skip",
              })
            : createRecommendationFeedbackRecord({
                action: "hidden",
                workId: entry.workId,
                updatedAt,
                reasons: [],
              }),
        ),
        previousRecord?.updatedAt ?? null,
      );
      await requestedMotionList;
      const nextExcludedWorkIds = new Set(excludedWorkIds).add(entry.workId);
      const survivors = visibleEntries.filter((candidate) => candidate.workId !== entry.workId);
      const nextEntries = backfillRecommendationPlanEntries({
        plan,
        survivors,
        excludedWorkIds: [...nextExcludedWorkIds],
        policies: planPolicies ?? policies,
      });
      const displayedIndex = displayedEntries.findIndex(
        (candidate) => candidate.workId === entry.workId,
      );
      // Under a mood the featured list is re-selected from the mood's own candidates only.
      const nextDisplayed =
        mood === null
          ? nextEntries
          : selectRecommendationPlanEntries(
              filterPlanForMood({
                plan,
                worksById,
                mood,
                dismissedWorkIds: moodDismissedWorkIds,
                excludedWorkIds: nextExcludedWorkIds,
              }),
              planPolicies ?? policies,
            );
      const displayedSurvivorIds = new Set(
        displayedEntries
          .filter((candidate) => candidate.workId !== entry.workId)
          .map((candidate) => candidate.workId),
      );
      const addedIds = new Set(
        nextDisplayed
          .filter((candidate) => !displayedSurvivorIds.has(candidate.workId))
          .map((candidate) => candidate.workId),
      );
      // A ranks 11-20 card keeps focus in its own shelf, even when a lens shelf has the work too.
      const shelf = [
        ...(origin === "ranking" ? [rankingEntries] : []),
        ...lensShelves.map(({ items }) => items),
        discoveryEntries,
      ].find((entries) => entries.some((candidate) => candidate.entry.workId === entry.workId));
      const shelfIndex = shelf?.findIndex((candidate) => candidate.entry.workId === entry.workId);
      const shelfNeighbor =
        shelfIndex === undefined ? undefined : (shelf?.[shelfIndex + 1] ?? shelf?.[shelfIndex - 1]);
      const focusEntry =
        shelfNeighbor?.entry ??
        nextDisplayed[Math.min(Math.max(displayedIndex, 0), nextDisplayed.length - 1)];
      if (displayedIndex >= 0) activateLoadedMotionList();
      expandShelf.close();
      setExcludedWorkIds(nextExcludedWorkIds);
      setBackfillIds(addedIds);
      setVisibleEntries(nextEntries);
      const removal: RecommendationRemoval = {
        kind,
        workId: entry.workId,
        title: work.title,
        updatedAt,
        previousRecord,
        previousVisibleEntries,
        removedVisibleEntries: nextEntries,
      };
      lastRemoval.current = removal;
      const backfilled = addedIds.size > 0;
      const shortage = !backfilled && displayedIndex >= 0 && nextDisplayed.length < 10;
      const focusWorkId = focusEntry?.workId ?? null;
      const focusShelf =
        shelfNeighbor !== undefined && shelf === rankingEntries ? ("ranking" as const) : undefined;
      if (kind === "hidden") {
        // One click is the whole action: the saved record is final, so there is no follow-up
        // sheet, and one undoable notice also says what happened to the list.
        showUndoNotice(
          removal,
          backfilled
            ? recommendationStrings.announcements.hiddenAndBackfilled(work.title)
            : shortage
              ? recommendationStrings.announcements.hiddenWithoutBackfill(work.title)
              : recommendationStrings.announcements.recorded.hidden(work.title),
        );
        focusAfterDialog(focusWorkId, focusShelf);
        return;
      }
      announce(
        backfilled
          ? recommendationStrings.announcements.removedAndBackfilled
          : shortage
            ? recommendationStrings.announcements.removedWithoutBackfill
            : recommendationStrings.announcements.removed,
      );
      setFeedback({
        kind,
        workId: entry.workId,
        title: work.title,
        updatedAt,
        focusWorkId,
        focusShelf,
      });
    } catch (error) {
      setStaleNoticeHold(null);
      setActionError(
        error instanceof UserWorkConflictError
          ? libraryStrings.editor.conflict
          : recommendationStrings.errors.feedback,
      );
    } finally {
      setWorkBusy(entry.workId, false);
      feedbackBaseInFlight.current = false;
      setFeedbackBaseBusy(false);
    }
  };

  const saveCompletedFeedback = async (
    reaction: Exclude<CompletedRecommendationReaction, "skip">,
  ) => {
    if (feedback?.kind !== "completed") return;
    setFeedbackBusy(true);
    setFeedbackError("");
    try {
      const saved = await saveUserWork(
        mergeFeedbackRecord(
          lastRemoval.current?.previousRecord,
          createRecommendationFeedbackRecord({
            action: "completed",
            workId: feedback.workId,
            updatedAt: new Date().toISOString(),
            reaction,
          }),
        ),
        feedback.updatedAt,
      );
      if (lastRemoval.current?.workId === feedback.workId) {
        lastRemoval.current = { ...lastRemoval.current, updatedAt: saved.updatedAt };
      }
      closeFeedback();
    } catch (error) {
      setFeedbackError(
        error instanceof UserWorkConflictError
          ? libraryStrings.editor.conflict
          : recommendationStrings.errors.followUp,
      );
    } finally {
      setFeedbackBusy(false);
    }
  };

  const togglePolicy = async (key: VisiblePolicyKey) => {
    if (
      recommendationInput === null ||
      calculationInFlight.current ||
      policySaveInFlight.current ||
      feedbackBaseInFlight.current
    ) {
      return;
    }
    policySaveInFlight.current = true;
    setIsPolicySaving(true);
    const previous = policies;
    const next = { ...previous, [key]: !previous[key] };
    setLocalPolicies(next);
    setActionError("");
    try {
      await savePolicies(next);
    } catch {
      setLocalPolicies(previous);
      setActionError(recommendationStrings.errors.policies);
      policySaveInFlight.current = false;
      setIsPolicySaving(false);
      return;
    }
    const nextInput = { ...recommendationInput, policies: next };
    try {
      const nextHash = await recommendationInputHash(nextInput);
      await loadPlan(nextInput, nextHash, {
        allowCache: true,
        announcement: recommendationStrings.announcements.policiesUpdated,
      });
    } catch {
      setCalculationError(recommendationStrings.errors.calculation);
    } finally {
      policySaveInFlight.current = false;
      setIsPolicySaving(false);
    }
  };

  const updateRecommendations = async () => {
    if (
      recommendationInput === null ||
      currentHash === null ||
      calculationInFlight.current ||
      policySaveInFlight.current ||
      feedbackBaseInFlight.current
    ) {
      return;
    }
    restoreUpdateFocus.current = document.activeElement === updateButtonRef.current;
    await loadPlan(recommendationInput, currentHash, {
      allowCache: true,
      announcement: recommendationStrings.announcements.updated,
    });
  };

  const openPreview = (workId: string, shelf?: "ranking") => {
    setPreviewOpener(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setPreviewShelf(shelf);
    onPreviewOpen?.(workId);
  };

  if (
    status.state === "initializing" ||
    userWorks === undefined ||
    storedAdjustments === undefined ||
    storedPolicies === undefined
  ) {
    return <RecommendationsLoadingPage status={recommendationStrings.loading} />;
  }

  const previewExplanation =
    previewEntry === null
      ? null
      : (explanations.get(previewEntry.entry.workId) ??
        generateTasteExplanation({
          contributions: previewEntry.entry.contributions,
          confidenceLevel: previewEntry.entry.confidenceLevel,
          lexicon: explanationLexicon,
          resolveTitle: (workId) => worksById.get(workId)?.title,
        }));
  const hasInvalidEntry = renderedEntries.length !== displayedEntries.length;
  const moodLabel = mood === null ? null : recommendationStrings.mood.labels[mood];
  const moodDismissHandler = (entry: RecommendationPlanEntry, origin?: "ranking") =>
    mood === null ? undefined : () => dismissForToday(entry, origin);
  const previewMatchesMood =
    mood !== null && previewEntry !== null && workMatchesMood(previewEntry.work, mood);
  const showInitialError =
    (context === null || calculationError !== "" || hasInvalidEntry) && plan === null;
  const staleNoticeHeld =
    staleNoticeHold?.kind === "pending" ||
    (staleNoticeHold?.kind === "undoNotice" && undoNotice?.id === staleNoticeHold.noticeId) ||
    (staleNoticeHold?.kind === "undoing" &&
      (currentHash === null ||
        currentHashResult?.input.records.some(
          (record) =>
            record.workId === staleNoticeHold.workId &&
            record.updatedAt === staleNoticeHold.updatedAt,
        ) === true));
  const showStaleNotice =
    !isPolicySaving &&
    !staleNoticeHeld &&
    displayedHash !== null &&
    currentHash !== null &&
    displayedHash !== currentHash;
  const updateDisabled =
    isComputing ||
    isPolicySaving ||
    feedbackBaseBusy ||
    currentHash === null ||
    displayedHash === null ||
    currentHash === displayedHash;
  const activeAdjustments = [
    ...Object.entries(adjustments.axes),
    ...Object.entries(adjustments.themes),
  ].filter(([, value]) => value !== "auto");
  const reducedFactors = new Set(
    activeAdjustments
      .filter(([, value]) => value === "less" || value === "exclude")
      .map(([factorId]) => factorId),
  );
  const preferenceLabels = dnaSummary.topPreferences
    .filter((preference) => preference.kind === "genre" || !reducedFactors.has(preference.factorId))
    .map(
      (preference) =>
        explanationLexicon.factorLabels[preference.factorId as ExplanationFactorId] ??
        preference.factorId,
    );
  const adjustmentLabels = activeAdjustments.map(
    ([factorId, value]) =>
      `${explanationLexicon.factorLabels[factorId as ExplanationFactorId] ?? factorId}：${tasteStrings.adjustmentLabels[value]}`,
  );

  const recommendationItems: RecommendationMotionItem[] = featuredEntries.map(
    ({ entry, work }, index) => ({
      workId: entry.workId,
      animateIn: backfillIds.has(entry.workId),
      content: (
        <RecommendationCard
          articleRef={(element) => {
            if (element === null) articleRefs.current.delete(entry.workId);
            else articleRefs.current.set(entry.workId, element);
          }}
          busy={isComputing || isPolicySaving || feedbackBaseBusy || busyWorkIds.has(entry.workId)}
          coverUrl={recommendationCoverUrls.get(entry.workId)}
          entry={entry}
          explanation={explanations.get(entry.workId)}
          onCompleted={() => void removeForFeedback(entry, "completed")}
          onCoverVisible={() => requestCover(entry.workId)}
          onDismissForToday={moodDismissHandler(entry)}
          onHidden={() => void removeForFeedback(entry, "hidden")}
          onPlanned={() => void savePlanned(entry)}
          onPreview={() => openPreview(entry.workId)}
          onRemovalIntent={requestRemovalMotion}
          planned={plannedIds.has(entry.workId)}
          priority={index === 0}
          resolveTitle={(workId) => worksById.get(workId)?.title}
          volumeCount={seriesVolumeCounts.get(entry.workId) ?? 0}
          work={work}
        />
      ),
    }),
  );
  const showShortageBanner =
    mood === null &&
    plan !== null &&
    !showInitialError &&
    calculationError === "" &&
    renderedEntries.length >= 1 &&
    renderedEntries.length <= 9 &&
    recommendationItems.length > 0;
  // Lens and ranking cards share one open panel; a ranking card has its own key and origin.
  const shelfCardProps = (
    { entry, work }: (typeof discoveryEntries)[number],
    origin?: "ranking",
  ) => {
    const cardKey = origin === "ranking" ? `ranking:${entry.workId}` : entry.workId;
    return {
      busy: isComputing || isPolicySaving || feedbackBaseBusy || busyWorkIds.has(entry.workId),
      coverUrl: recommendationCoverUrls.get(entry.workId),
      entry,
      explanation: explanations.get(entry.workId),
      ...expandShelf.cardProps(cardKey),
      itemCaption: itemCaptions.get(entry.workId),
      onCompleted: () => void removeForFeedback(entry, "completed", origin),
      onCoverVisible: () => requestCover(entry.workId),
      onDismissForToday: moodDismissHandler(entry, origin),
      onHidden: () => void removeForFeedback(entry, "hidden", origin),
      onPlanned: () => void savePlanned(entry),
      onPreview: () => openPreview(entry.workId, origin),
      planned: plannedIds.has(entry.workId),
      resolveTitle: (workId: string) => worksById.get(workId)?.title,
      work,
    };
  };
  const renderShelfCard = (
    item: (typeof discoveryEntries)[number],
    variant: "anchor" | "factor" | "discovery",
  ) => (
    <RecommendationShelfCard {...shelfCardProps(item)} key={item.entry.workId} variant={variant} />
  );

  return (
    <>
      <main
        className="mx-auto w-full max-w-[var(--layout-width-media)] bg-canvas px-[var(--layout-page-padding)] pt-[var(--layout-page-block-start)] [--recommendation-cover-width:104px]"
        data-recommendation-input-hash={displayedHash ?? undefined}
      >
        <div className="block w-full min-w-0">
          <div className="block w-full min-w-0">
            <RecommendationShelfNavigation
              destinations={shelfDestinations}
              disabled={isComputing || isPolicySaving || feedbackBaseBusy}
              introRef={introRef}
              onSelect={(nextShelf) => {
                restoredShelf.current = nextShelf;
                onShelfChange?.(nextShelf);
                scrollToRecommendationShelf(nextShelf, true);
              }}
            />
            <div className="mb-[var(--space-6)]" id="recommendation-intro" ref={introRef}>
              <PageHeader
                description={recommendationStrings.description}
                headingFocusable
                headingId="recommendation-page-heading"
                title={recommendationStrings.title}
              >
                <RecommendationCriteriaSummary
                  adjustmentLabels={adjustmentLabels}
                  preferenceLabels={preferenceLabels}
                  recordCount={dnaSummary.analyzedWorkIds.length}
                  totalRecordCount={records.length + (externalWorks?.length ?? 0)}
                  input={recommendationInput}
                />
              </PageHeader>

              {status.state === "degraded" ? (
                <p
                  className="mb-[var(--space-4)] rounded-[var(--radius-card)] border border-warn bg-surface-1 px-[var(--space-4)] py-[var(--space-3)]"
                  role="status"
                >
                  {recommendationStrings.storageWarning}
                </p>
              ) : null}

              <RecommendationFilterBar
                disabled={isComputing || isPolicySaving || feedbackBaseBusy}
                genre={genre}
                onGenreChange={onGenreChange}
                onPolicyToggle={(key) => void togglePolicy(key)}
                policies={policies}
                policyUpdating={isPolicySaving}
              />

              <RecommendationMoodBar
                candidateCount={moodPlan?.length ?? 0}
                unchanged={
                  mood !== null &&
                  displayedEntries.map((entry) => entry.workId).join() ===
                    visibleEntries.map((entry) => entry.workId).join()
                }
                disabled={isComputing || isPolicySaving || feedbackBaseBusy || plan === null}
                dismissedCount={moodDismissedWorkIds.size}
                mood={mood}
                onMoodChange={changeMood}
              />

              {actionError ? (
                <p
                  className="mt-[var(--space-4)] rounded-[var(--radius-card)] border border-warn bg-surface-1 px-[var(--space-4)] py-[var(--space-3)]"
                  role="alert"
                >
                  {actionError}
                </p>
              ) : null}
              {calculationError && plan !== null ? (
                <p
                  className="mt-[var(--space-4)] rounded-[var(--radius-card)] border border-warn bg-surface-1 px-[var(--space-4)] py-[var(--space-3)]"
                  role="alert"
                >
                  {calculationError}
                </p>
              ) : null}
            </div>

            {showSkeleton ? (
              <FeaturedRecommendationState>
                <RecommendationsSkeleton status={recommendationStrings.calculating} />
              </FeaturedRecommendationState>
            ) : showInitialError ? (
              <FeaturedRecommendationState>
                <section
                  className="grid gap-[var(--space-3)] rounded-[var(--radius-card)] bg-surface-1 p-[var(--space-6)]"
                  role="alert"
                >
                  <h2>{recommendationStrings.errors.calculation}</h2>
                  <Button
                    className="min-w-[calc(var(--control-min-size)*2)] min-h-[var(--control-min-size)] border-line bg-surface-1 px-[var(--space-4)] py-[var(--space-content)] font-bold"
                    onClick={() => {
                      if (recommendationInput === null) window.location.reload();
                      else void updateRecommendations();
                    }}
                    type="button"
                    variant="outline"
                  >
                    {recommendationStrings.errors.retry}
                  </Button>
                </section>
              </FeaturedRecommendationState>
            ) : plan === null ? (
              <FeaturedRecommendationState>{null}</FeaturedRecommendationState>
            ) : renderedEntries.length === 0 && mood !== null ? (
              <FeaturedRecommendationState>
                <section
                  className="grid justify-items-start gap-[var(--space-3)] rounded-[var(--radius-card)] bg-surface-1 p-[var(--space-6)]"
                  data-recommendation-mood-empty
                >
                  <h2>{recommendationStrings.mood.empty.title}</h2>
                  <p className="text-text-muted">{recommendationStrings.mood.empty.description}</p>
                  <Button onClick={() => changeMood(null)} type="button" variant="outline">
                    {recommendationStrings.mood.clear}
                  </Button>
                </section>
              </FeaturedRecommendationState>
            ) : renderedEntries.length === 0 ? (
              <FeaturedRecommendationState>
                <section className="grid justify-items-start gap-[var(--space-3)] rounded-[var(--radius-card)] bg-surface-1 p-[var(--space-6)]">
                  <h2>{recommendationStrings.empty.title}</h2>
                  <p>{recommendationStrings.empty.description}</p>
                  <Link
                    className="inline-flex min-h-[var(--control-min-size)] items-center font-bold text-accent-ink underline underline-offset-[var(--space-content-tight)] transition-transform duration-[var(--motion-duration-press)] active:scale-[0.97] motion-reduce:transform-none motion-reduce:transition-none"
                    preload={false}
                    to="/taste"
                  >
                    {recommendationStrings.empty.link}
                  </Link>
                </section>
              </FeaturedRecommendationState>
            ) : recommendationItems.length === 0 ? (
              <FeaturedRecommendationState>
                <p className="rounded-[var(--radius-card)] p-[var(--space-5)] text-text-muted">
                  {lensShelves.length > 0 || discoveryEntries.length > 0
                    ? recommendationStrings.filters.featuredEmpty
                    : recommendationStrings.filters.empty}
                </p>
              </FeaturedRecommendationState>
            ) : (
              <div>
                <span
                  aria-hidden="true"
                  className="scroll-mt-[var(--space-4)] md:scroll-mt-[calc(var(--control-min-size)+var(--space-2))]"
                  id="recommendation-shelf-featured"
                />
                <MediaShelf
                  className="scroll-mt-[var(--space-4)] md:scroll-mt-[calc(var(--control-min-size)+var(--space-2))]"
                  controlsPlacement="overlay"
                  listType="unordered"
                  compactHeading
                  title={recommendationStrings.shelves.featured.title(featuredEntries.length)}
                  trackClassName={RECOMMENDATION_CAROUSEL_TRACK_CLASSNAME}
                  trackData={{
                    "data-recommendation-motion": MotionList === null ? "static" : "enabled",
                  }}
                >
                  {MotionList === null ? (
                    <StaticRecommendationItems
                      items={recommendationItems}
                      entryConsumed={featuredEntryConsumed}
                    />
                  ) : (
                    <MotionList items={recommendationItems} reducedMotion={false} shortage={null} />
                  )}
                </MediaShelf>
                {showShortageBanner ? (
                  <section
                    aria-labelledby="recommendation-shortage-heading"
                    className="relative mt-[var(--space-4)] h-[150px] overflow-hidden rounded-[var(--radius-card)] md:h-[176px]"
                  >
                    <img
                      alt=""
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 size-full object-cover object-[78%_50%]"
                      src="/media/recommendations-shortage-books.png"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-r from-canvas from-35% to-transparent to-70%"
                    />
                    <div className="relative z-10 grid h-full content-center justify-items-start gap-[var(--space-2)] p-[var(--space-3)] md:max-w-[55%] md:p-[var(--space-5)]">
                      <h2
                        className="text-[length:var(--font-size-14)] leading-snug font-bold text-text-strong md:text-[length:var(--text-subheading-size)]"
                        id="recommendation-shortage-heading"
                      >
                        {recommendationStrings.shortage.title}
                      </h2>
                      <p className="hidden text-text-muted md:block">
                        {recommendationStrings.shortage.description}
                      </p>
                      <div className="flex flex-nowrap items-center gap-x-[var(--space-4)]">
                        <Link
                          className="inline-flex min-h-[var(--control-min-size)] shrink-0 items-center font-bold text-accent-ink underline underline-offset-[var(--space-content-tight)] transition-transform duration-[var(--motion-duration-press)] active:scale-[0.97] motion-reduce:transform-none motion-reduce:transition-none"
                          preload={false}
                          to="/onboarding"
                        >
                          {recommendationStrings.shortage.addWorks}
                        </Link>
                        <Link
                          className="inline-flex min-h-[var(--control-min-size)] shrink-0 items-center font-bold text-accent-ink underline underline-offset-[var(--space-content-tight)] transition-transform duration-[var(--motion-duration-press)] active:scale-[0.97] motion-reduce:transform-none motion-reduce:transition-none"
                          preload={false}
                          to="/taste"
                        >
                          {recommendationStrings.shortage.reviewTaste}
                        </Link>
                      </div>
                    </div>
                  </section>
                ) : null}
                {moodLabel !== null && renderedEntries.length < 10 ? (
                  <div
                    className="mt-[var(--space-4)] flex flex-wrap items-center justify-between gap-x-[var(--space-4)] gap-y-[var(--space-2)] rounded-[var(--radius-card)] bg-surface-1 px-[var(--space-4)] py-[var(--space-3)]"
                    data-recommendation-mood-shortage
                  >
                    <p className="text-[length:var(--font-size-14)] text-text">
                      {recommendationStrings.mood.shortage(moodLabel, moodPlan?.length ?? 0)}
                    </p>
                    <Button onClick={() => changeMood(null)} type="button" variant="outline">
                      {recommendationStrings.mood.clear}
                    </Button>
                  </div>
                ) : null}
              </div>
            )}

            {lensShelves.map((lens, index) => (
              <div key={lens.key}>
                <span
                  aria-hidden="true"
                  className="scroll-mt-[var(--space-4)] md:scroll-mt-[calc(var(--control-min-size)+var(--space-2))]"
                  id={`recommendation-shelf-${lens.key}`}
                />
                <div {...expandShelf.boundaryProps}>
                  <MediaShelf
                    className={cn(
                      "scroll-mt-[var(--space-4)] md:scroll-mt-[calc(var(--control-min-size)+var(--space-2))]",
                      index === 0 ? "mt-[var(--space-shelf-group)]" : "mt-[var(--space-shelf)]",
                    )}
                    compactHeading
                    controlsPlacement="overlay"
                    onPageChange={expandShelf.close}
                    title={lens.title}
                    trackClassName={cn("!pb-[var(--space-1)]", EXPAND_SHELF_TRACK_CLASSNAME)}
                  >
                    {lens.items.map((item) => renderShelfCard(item, lens.variant))}
                  </MediaShelf>
                </div>
              </div>
            ))}

            <PopularWorkDiscovery />

            <span
              aria-hidden="true"
              className="scroll-mt-[var(--space-4)] md:scroll-mt-[calc(var(--control-min-size)+var(--space-2))]"
              id="recommendation-shelf-discovery"
            />
            <MediaShelf
              className="mt-[var(--space-shelf-group)] scroll-mt-[var(--space-4)] md:scroll-mt-[calc(var(--control-min-size)+var(--space-2))] [.popular-work-discovery+span+&]:mt-[var(--space-shelf)]"
              compactHeading
              controlsPlacement="overlay"
              description={recommendationStrings.shelves.discovery.description}
              title={recommendationStrings.shelves.discovery.title}
              trackClassName="!pb-[var(--space-1)]"
            >
              {discoveryEntries.map((item) => renderShelfCard(item, "discovery"))}
            </MediaShelf>

            {rankingEntries.length > 0 ? (
              <>
                <span
                  aria-hidden="true"
                  className="scroll-mt-[var(--space-4)] md:scroll-mt-[calc(var(--control-min-size)+var(--space-2))]"
                  id="recommendation-shelf-ranking"
                />
                <div {...expandShelf.boundaryProps}>
                  <RankingShelf
                    className="mt-[var(--space-shelf)] scroll-mt-[var(--space-4)] md:scroll-mt-[calc(var(--control-min-size)+var(--space-2))]"
                    compactHeading
                    controlsPlacement="overlay"
                    description={
                      mood === null
                        ? recommendationStrings.shelves.ranking.description
                        : recommendationStrings.mood.rankingDescription
                    }
                    onPageChange={expandShelf.close}
                    rankingKind="personalized-ranking"
                    title={recommendationStrings.shelves.ranking.title}
                    trackClassName={cn("!pb-[var(--space-1)]", EXPAND_SHELF_TRACK_CLASSNAME)}
                  >
                    {rankingEntries.map((item, index) => {
                      const genres = item.work.genres
                        .slice(0, 3)
                        .map((genre) => onboardingStrings.step1.genreLabels[genre]);

                      return (
                        <RecommendationShelfCard
                          {...shelfCardProps(item, "ranking")}
                          key={item.entry.workId}
                          metadata={<GenreChips inline labels={genres} max={2} />}
                          metadataAccessibleLabel={genres.join(" · ")}
                          rank={FEATURED_RECOMMENDATION_LIMIT + index + 1}
                          variant="ranking"
                        />
                      );
                    })}
                  </RankingShelf>
                </div>
              </>
            ) : null}
            <FeedbackImpactSummary
              readingCount={
                libraryRecords.filter((record) => record.readingState === "reading").length
              }
              completedCount={
                libraryRecords.filter((record) => record.readingState === "completed").length
              }
              hiddenCount={
                libraryRecords.filter((record) => record.readingState === "hidden").length
              }
              droppedCount={
                libraryRecords.filter((record) => record.readingState === "dropped").length
              }
            />
          </div>
        </div>

        {feedback !== null || previewEntry !== null ? (
          <Suspense fallback={null}>
            {feedback !== null ? (
              <FeedbackDialog
                busy={feedbackBusy}
                errorMessage={feedbackError}
                feedback={feedback}
                onSaveCompleted={(reaction) => void saveCompletedFeedback(reaction)}
                onSkip={closeFeedback}
              />
            ) : null}
            {previewEntry !== null ? (
              <QuickPreviewDialog
                busy={
                  isComputing ||
                  isPolicySaving ||
                  feedbackBaseBusy ||
                  busyWorkIds.has(previewEntry.entry.workId)
                }
                coverUrl={recommendationCoverUrls.get(previewEntry.entry.workId)}
                explanation={previewExplanation}
                opener={previewOpener}
                onCompleted={() => {
                  onPreviewClose?.();
                  void removeForFeedback(previewEntry.entry, "completed", previewShelf);
                }}
                onHidden={() => {
                  onPreviewClose?.();
                  void removeForFeedback(previewEntry.entry, "hidden", previewShelf);
                }}
                onCoverVisible={() => requestCover(previewEntry.entry.workId)}
                onDismissForToday={
                  previewMatchesMood
                    ? () => dismissForToday(previewEntry.entry, previewShelf)
                    : undefined
                }
                {...(previewMatchesMood && mood !== null
                  ? { moodLine: recommendationStrings.mood.matchLine[mood] }
                  : {})}
                onOpenChange={(open) => {
                  if (!open) onPreviewClose?.();
                }}
                onPlanned={() => void savePlanned(previewEntry.entry)}
                onRemovalIntent={requestRemovalMotion}
                open
                planned={plannedIds.has(previewEntry.entry.workId)}
                volumeCount={seriesVolumeCounts.get(previewEntry.entry.workId) ?? 0}
                work={previewEntry.work}
              />
            ) : null}
          </Suspense>
        ) : null}
        <div
          className="fixed right-[var(--layout-page-padding)] bottom-[calc(var(--layout-mobile-navigation-clearance)+var(--space-4))] z-40 flex w-[min(var(--layout-width-form),calc(100vw-(var(--layout-page-padding)*2)))] flex-col items-end gap-[var(--space-2)] md:bottom-[var(--space-6)]"
          data-recommendation-notifications
        >
          {showStaleNotice ? (
            <div
              className={cn(
                snackbarClassName,
                "static flex max-w-full flex-wrap items-center gap-x-[var(--space-4)] gap-y-[var(--space-2)]",
              )}
              role="status"
            >
              <p className="text-[length:var(--font-size-14)] text-text-muted">
                {recommendationStrings.pendingChanges}
              </p>
              <Button
                busy={isComputing}
                disabled={updateDisabled}
                onClick={() => void updateRecommendations()}
                ref={updateButtonRef}
                type="button"
              >
                {isComputing ? recommendationStrings.updating : recommendationStrings.update}
              </Button>
            </div>
          ) : null}
          <p
            aria-atomic="true"
            aria-live="polite"
            className={cn(snackbarClassName, "static max-w-full")}
          >
            {liveAnnouncement.text === "" ? null : (
              <span key={liveAnnouncement.sequence}>{liveAnnouncement.text}</span>
            )}
          </p>
          <Snackbar
            className="static max-w-full"
            notice={undoNotice}
            onDismiss={(id) =>
              setUndoNotice((current) => (current?.id === id ? undefined : current))
            }
          />
        </div>
      </main>
    </>
  );
}
