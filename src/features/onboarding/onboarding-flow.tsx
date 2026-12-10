"use client";

import { Link, useNavigate } from "@tanstack/react-router";
import {
  type AnimationEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";

import { ChevronLeftIcon } from "lucide-react";

import { Button } from "@/components/design-system/button";
import { Notice } from "@/components/design-system/notice";
import { SegmentedControl } from "@/components/design-system/segmented-control";
import { SectionHeading } from "@/components/layout/section-heading";
import { pageEntryFadeProps, usePageEntryMotion } from "@/components/motion/use-page-entry-motion";
import type { GenreTag, Work } from "@/domain/catalog/types";
import {
  hasCatalogBackedProfile,
  recommendationProfileRecords,
} from "@/domain/profile/catalog-profile";
import { type ConfidenceLevel, projectProfileClarity } from "@/domain/profile/confidence";
import {
  createEmptyOnboardingDraft,
  OnboardingInsufficientPositiveWorksError,
  reconcileOnboardingDraftMode,
  ONBOARDING_MAX_NEGATIVE_WORKS,
  ONBOARDING_MAX_POSITIVE_WORKS,
  ONBOARDING_MIN_POSITIVE_WORKS,
  type NegativeDisposition,
  type OnboardingDraft,
} from "@/domain/profile/onboarding";
import {
  FACTOR_BACKED_NEGATIVE_REASON_IDS,
  isFactorBackedNegativeReason,
} from "@/domain/profile/constants";
import type { NegativeReasonId } from "@/domain/profile/types";
import { useCatalog } from "@/features/catalog/catalog-provider";
import {
  createRecommendationCoverTargets,
  useRecommendationCovers,
} from "@/features/recommendations/recommendation-cover-resolver";
import { usePersistence } from "@/infrastructure/db";
import {
  OnboardingAlreadyCompletedError,
  OnboardingWorkConflictError,
} from "@/infrastructure/db/backend";
import { refocusIfLost } from "@/lib/focus";
import { onboardingStrings } from "@/lib/strings";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

import { AnchorCoverCard } from "./anchor-cover-card";
import {
  COLLECTION_DESKTOP_QUERY,
  COLLECTION_EXPANDED_LIMIT,
  COLLECTION_TRIGGER_COVER_COUNT,
  exclusiveOnboardingSearch,
  isOnboardingCollectionId,
  onboardingCollections,
  worksForOnboardingCollection,
} from "./onboarding-collections";
import {
  OnboardingCollectionGrid,
  OnboardingGenreChips,
  OnboardingIntro,
  OnboardingSelectionGuidance,
  OnboardingSteps,
  OnboardingWelcome,
} from "./onboarding-step-one-sections";
import {
  NegativeEntryEditor,
  type NegativeReasonOption,
  NegativeWorkCard,
} from "./negative-work-card";
import { ExcludedMatchNotice } from "./excluded-match-notice";
import { NegativeSkipButton, NegativeSummaryPanel } from "./negative-summary-panel";
import { WORK_SEARCH_RESULT_LIMIT, createWorkSearch, findExcludedSearchMatches } from "./search";
import { CLARITY_STAGE_MAX, SelectedTray } from "./selected-tray";
import { WorkSearchInput, type WorkSearchState } from "./work-search-input";
import { WorkShelf } from "./work-shelf";

const STEP_ONE_SEARCH_EMPTY: WorkSearchState = { query: "", results: [] };
const STEP_TWO_SEARCH_EMPTY: WorkSearchState = { query: "", results: [] };
const NEGATIVE_CANDIDATE_PREVIEW_LIMIT = 6;
const READING_CONFIRMATION_STATES = ["reading", "completed"] as const;
// Assistive tech reads the clarity meter as a stage, never as the raw confidence value.
const clarityStageByLevel: Readonly<Record<ConfidenceLevel, number>> = {
  low: 1,
  normal: 2,
  high: CLARITY_STAGE_MAX,
};
const NEGATIVE_CANDIDATE_EXPANDED_LIMIT = 18;

const ANCHOR_CARD_LABELS = {
  select: onboardingStrings.step1.select,
  remove: onboardingStrings.step1.remove,
  selected: onboardingStrings.step1.selected,
  favorite: onboardingStrings.step1.favorite,
  markFavorite: onboardingStrings.step1.markFavorite,
  markLiked: onboardingStrings.step1.markLiked,
} as const;

const negativeCardLabels = {
  selectedPositive: onboardingStrings.step2.selectedPositive,
  selectedNegative: onboardingStrings.step2.selectedNegative,
  disposition: onboardingStrings.step2.disposition,
  disliked: onboardingStrings.step2.disliked,
  dropped: onboardingStrings.step2.dropped,
} as const;

const NEGATIVE_REASON_OPTIONS: readonly NegativeReasonOption[] = [
  ...FACTOR_BACKED_NEGATIVE_REASON_IDS.map((id): NegativeReasonOption => ({
    id,
    label: onboardingStrings.step2.reasonLabels[id],
    group: "content",
  })),
  {
    id: "external:hiatus",
    label: onboardingStrings.step2.reasonLabels.externalHiatus,
    group: "circumstance",
  },
  {
    id: "external:no-time",
    label: onboardingStrings.step2.reasonLabels.externalNoTime,
    group: "circumstance",
  },
  {
    id: "vagueDislike",
    label: onboardingStrings.step2.reasonLabels.vague,
    group: "vague",
  },
];

function nowIso(): string {
  return new Date().toISOString();
}

function withUpdatedAt(draft: OnboardingDraft): OnboardingDraft {
  return { ...draft, updatedAt: nowIso() };
}

function ResolvedOnboardingPage({
  children,
  currentStep,
  onPageEntryEnd,
  pageEntryConsumed,
}: Readonly<{
  children: ReactNode;
  currentStep: OnboardingDraft["step"];
  onPageEntryEnd: (event: AnimationEvent<HTMLElement>) => void;
  pageEntryConsumed: boolean;
}>) {
  const [pageEntryAllowed] = useState(currentStep === 1);
  const pageEntryMotion = usePageEntryMotion({
    enabled: pageEntryAllowed && currentStep === 1 && !pageEntryConsumed,
    identity: "onboarding",
  });

  return (
    <main
      className={cn(
        "onboarding-page mx-auto min-h-dvh w-[min(100%,var(--layout-width-onboarding))] px-[var(--layout-page-padding)] pt-[var(--layout-page-block-start)] pb-0 text-text md:min-h-[calc(100dvh-var(--desktop-navigation-height))] md:pt-[var(--space-4)] md:pb-0",
        pageEntryMotion.active &&
          "onboarding-page--entry-b motion-safe:[&>.onboarding-step-one]:animate-[page-entry-b-enter_var(--motion-duration-page)_var(--motion-ease-direct)_both]",
      )}
      data-page-entry-b={pageEntryMotion.active ? "active" : undefined}
      {...pageEntryFadeProps(pageEntryMotion.variant)}
      onAnimationEnd={(event) => {
        pageEntryMotion.onAnimationEnd(event);
        onPageEntryEnd(event);
      }}
    >
      {children}
    </main>
  );
}

export function OnboardingFlow({
  genre,
  onGenreChange,
  onQueryChange,
  onShelfChange,
  onStepTwoEntered,
  onStepTwoLeft,
  profileRequired = false,
  query,
  shelf,
  stepTwoInHistory = false,
}: Readonly<{
  genre?: GenreTag;
  onGenreChange?: (genre: GenreTag | undefined) => void;
  onQueryChange?: (query: string) => void;
  onShelfChange?: (shelf: string | undefined) => void;
  /** STEP 2 opened: the route records it as a history entry. */
  onStepTwoEntered?: () => void;
  /** The in-page way back while STEP 2 is a history entry: the route goes back in history. */
  onStepTwoLeft?: () => void;
  /** A page that needs a profile sent the visitor here. */
  profileRequired?: boolean;
  query?: string;
  shelf?: string;
  /** The current history entry is the STEP 2 one this flow pushed. */
  stepTwoInHistory?: boolean;
}> = {}) {
  const navigate = useNavigate();
  const catalog = useCatalog();
  const {
    status,
    onboardingDraft: storedDraft,
    onboardingCompletedAt,
    userWorks,
    externalWorks,
    getProviderCache,
    refresh,
    saveProviderCache,
    saveOnboardingDraft,
    finalizeOnboarding,
  } = usePersistence();
  const [localDraft, setLocalDraft] = useState<OnboardingDraft | null>(null);
  const [stepOneSearch, setStepOneSearch] = useState<WorkSearchState>(STEP_ONE_SEARCH_EMPTY);
  const [stepTwoSearch, setStepTwoSearch] = useState<WorkSearchState>(STEP_TWO_SEARCH_EMPTY);
  // STEP 2 puts the skip action and the effects line in the panel from `md`, in the body below it.
  const stepTwoDesktop = useMediaQuery(COLLECTION_DESKTOP_QUERY);
  const [negativeFocus, setNegativeFocus] = useState<Readonly<{
    workId: string;
    disposition: NegativeDisposition;
  }> | null>(null);
  const [limitMessage, setLimitMessage] = useState("");
  const [selectionMessage, setSelectionMessage] = useState("");
  const [shakeKey, setShakeKey] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [pageEntryConsumed, setPageEntryConsumed] = useState(false);
  const [candidatesExpanded, setCandidatesExpanded] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const readingConfirmationRef = useRef<HTMLFieldSetElement>(null);
  const limitTimerRef = useRef<number | null>(null);
  const submittingRef = useRef(false);

  const allCatalogWorks = catalog.works;
  const recommendationEligibleCatalogWorks = useMemo(
    () => allCatalogWorks.filter((work) => work.eligibility.recommendationEligible),
    [allCatalogWorks],
  );
  const recommendationEligibleWorkIds = useMemo(
    () => new Set(recommendationEligibleCatalogWorks.map((work) => work.id)),
    [recommendationEligibleCatalogWorks],
  );
  const onboardingEligibleCatalogWorks = useMemo(
    () => [
      ...recommendationEligibleCatalogWorks.filter((work) => work.eligibility.onboardingEligible),
      ...recommendationEligibleCatalogWorks.filter((work) => !work.eligibility.onboardingEligible),
    ],
    [recommendationEligibleCatalogWorks],
  );
  const onboardingEligibleWorkIds = useMemo(
    () => new Set(onboardingEligibleCatalogWorks.map((work) => work.id)),
    [onboardingEligibleCatalogWorks],
  );
  const persistedWorkIds = useMemo(
    () => new Set((userWorks ?? []).map((record) => record.workId)),
    [userWorks],
  );
  const selectableCatalogWorks = useMemo(
    () => recommendationEligibleCatalogWorks.filter((work) => !persistedWorkIds.has(work.id)),
    [persistedWorkIds, recommendationEligibleCatalogWorks],
  );
  const onboardingEligibleWorks = useMemo(
    () => onboardingEligibleCatalogWorks.filter((work) => !persistedWorkIds.has(work.id)),
    [onboardingEligibleCatalogWorks, persistedWorkIds],
  );
  const discoverySearch = exclusiveOnboardingSearch({ genre, q: query, shelf });
  const selectedCollection = isOnboardingCollectionId(discoverySearch.shelf)
    ? onboardingCollections.find((collection) => collection.id === discoverySearch.shelf)
    : undefined;
  const activeGenre = discoverySearch.genre;
  const featuredWorks = useMemo(
    () =>
      [
        ...new Map(
          onboardingEligibleWorks
            .filter((work) => activeGenre === undefined || work.genres.includes(activeGenre))
            .map((work) => [work.id, work] as const),
        ).values(),
      ].slice(0, 18),
    [activeGenre, onboardingEligibleWorks],
  );
  const collectionPanelWorks = useMemo(
    () =>
      selectedCollection === undefined
        ? []
        : worksForOnboardingCollection(onboardingEligibleWorks, selectedCollection),
    [onboardingEligibleWorks, selectedCollection],
  );
  const collectionPreviewWorks = useMemo(
    () =>
      new Map(
        onboardingCollections.map(
          (collection) =>
            [
              collection.id,
              worksForOnboardingCollection(onboardingEligibleWorks, collection).slice(
                0,
                COLLECTION_TRIGGER_COVER_COUNT,
              ),
            ] as const,
        ),
      ),
    [onboardingEligibleWorks],
  );
  const profileRecords = useMemo(
    () => recommendationProfileRecords(userWorks ?? [], allCatalogWorks),
    [allCatalogWorks, userWorks],
  );
  const existingPositiveCount = new Set(
    profileRecords
      .filter((record) => record.reaction === "liked" || record.reaction === "favorite")
      .map((record) => record.workId),
  ).size;
  const hadCatalogBackedProfile = useMemo(
    () => hasCatalogBackedProfile(userWorks, allCatalogWorks),
    [allCatalogWorks, userWorks],
  );
  const shouldUseAddMode =
    onboardingCompletedAt !== undefined &&
    (onboardingCompletedAt !== null || hadCatalogBackedProfile === true);

  const worksById = useMemo(
    () => new Map(allCatalogWorks.map((work) => [work.id, work] as const)),
    [allCatalogWorks],
  );
  const initialDraft = useMemo(
    () =>
      storedDraft === undefined || onboardingCompletedAt === undefined || userWorks === undefined
        ? null
        : storedDraft === null
          ? createEmptyOnboardingDraft(nowIso(), shouldUseAddMode ? "add" : "firstRun")
          : reconcileOnboardingDraftMode(
              storedDraft,
              shouldUseAddMode,
              persistedWorkIds,
              onboardingEligibleWorkIds,
              recommendationEligibleWorkIds,
              existingPositiveCount,
            ),
    [
      existingPositiveCount,
      onboardingEligibleWorkIds,
      onboardingCompletedAt,
      persistedWorkIds,
      recommendationEligibleWorkIds,
      shouldUseAddMode,
      storedDraft,
      userWorks,
    ],
  );
  const draft = localDraft ?? initialDraft;
  const currentStep = draft?.step;
  const negativeCandidates = useMemo(() => {
    if (draft?.step !== 2) {
      return [];
    }
    const chosenWorkIds = new Set([
      ...draft.positiveEntries.map((entry) => entry.workId),
      ...draft.negativeEntries.map((entry) => entry.workId),
    ]);
    const available = selectableCatalogWorks.filter((work) => !chosenWorkIds.has(work.id));
    // Familiar onboarding works first: recalling a disliked title is easier from known covers.
    return [
      ...available.filter((work) => work.eligibility.onboardingEligible),
      ...available.filter((work) => !work.eligibility.onboardingEligible),
    ].slice(0, NEGATIVE_CANDIDATE_EXPANDED_LIMIT);
  }, [draft, selectableCatalogWorks]);
  const visibleNegativeCandidates = useMemo(
    () =>
      negativeCandidates.slice(
        0,
        candidatesExpanded ? NEGATIVE_CANDIDATE_EXPANDED_LIMIT : NEGATIVE_CANDIDATE_PREVIEW_LIMIT,
      ),
    [candidatesExpanded, negativeCandidates],
  );
  const coverWorkIds = useMemo(() => {
    const ordered = [
      ...(draft?.positiveEntries.map((entry) => entry.workId) ?? []),
      ...(draft?.negativeEntries.map((entry) => entry.workId) ?? []),
      ...stepOneSearch.results.map((work) => work.id),
      ...stepTwoSearch.results.map((work) => work.id),
      ...visibleNegativeCandidates.map((work) => work.id),
      ...featuredWorks.map((work) => work.id),
      ...collectionPanelWorks.slice(0, COLLECTION_EXPANDED_LIMIT).map((work) => work.id),
      ...onboardingCollections.flatMap((collection) =>
        (collectionPreviewWorks.get(collection.id) ?? []).map((work) => work.id),
      ),
    ];
    return [...new Set(ordered)];
  }, [
    collectionPanelWorks,
    collectionPreviewWorks,
    featuredWorks,
    draft?.negativeEntries,
    draft?.positiveEntries,
    stepOneSearch.results,
    stepTwoSearch.results,
    visibleNegativeCandidates,
  ]);
  const catalogSearch = useMemo(() => createWorkSearch(allCatalogWorks), [allCatalogWorks]);
  const stepOneExcludedMatches = useMemo(
    () =>
      stepOneSearch.query.trim().length === 0
        ? []
        : findExcludedSearchMatches({
            catalogSearch,
            query: stepOneSearch.query,
            registeredWorkIds: persistedWorkIds,
            selectableWorkIds: new Set(onboardingEligibleWorks.map((work) => work.id)),
          }),
    [catalogSearch, onboardingEligibleWorks, persistedWorkIds, stepOneSearch.query],
  );
  const stepTwoExcludedMatches = useMemo(
    () =>
      stepTwoSearch.query.trim().length === 0
        ? []
        : findExcludedSearchMatches({
            catalogSearch,
            query: stepTwoSearch.query,
            registeredWorkIds: persistedWorkIds,
            selectableWorkIds: new Set(selectableCatalogWorks.map((work) => work.id)),
          }),
    [catalogSearch, persistedWorkIds, selectableCatalogWorks, stepTwoSearch.query],
  );
  const coverTargets = useMemo(
    () =>
      typeof getProviderCache === "function" && typeof saveProviderCache === "function"
        ? createRecommendationCoverTargets(catalog, coverWorkIds)
        : [],
    [catalog, coverWorkIds, getProviderCache, saveProviderCache],
  );
  const { coverUrls, requestCover } = useRecommendationCovers({
    targets: coverTargets,
    getProviderCache,
    saveProviderCache,
  });
  useEffect(() => {
    if (currentStep !== undefined) {
      headingRef.current?.focus();
    }
  }, [currentStep]);

  useEffect(
    () => () => {
      if (limitTimerRef.current !== null) {
        window.clearTimeout(limitTimerRef.current);
      }
    },
    [],
  );

  const persist = useCallback(
    (nextDraft: OnboardingDraft) => {
      if (submittingRef.current) {
        return;
      }
      setLocalDraft(nextDraft);
      setErrorMessage("");
      void saveOnboardingDraft(nextDraft).catch(() => {
        setErrorMessage(onboardingStrings.saveError);
      });
    },
    [saveOnboardingDraft],
  );

  const showLimit = useCallback((message: string) => {
    if (limitTimerRef.current !== null) {
      window.clearTimeout(limitTimerRef.current);
    }
    setLimitMessage(message);
    setShakeKey((value) => value + 1);
    limitTimerRef.current = window.setTimeout(() => {
      setLimitMessage("");
      limitTimerRef.current = null;
    }, 2400);
  }, []);

  // Leaving the STEP 2 history entry (Back, the back gesture, or the in-page way back that goes
  // through history) returns to STEP 1 with the same resets as the in-page button
  // (2026-12-10 audit [51]).
  const returnToStepOneFromHistory = useEffectEvent(() => {
    if (draft === null || draft.step !== 2 || draft.mode !== "firstRun" || submittingRef.current) {
      return;
    }
    if (limitTimerRef.current !== null) {
      window.clearTimeout(limitTimerRef.current);
      limitTimerRef.current = null;
    }
    setLimitMessage("");
    setSelectionMessage("");
    setStepOneSearch(STEP_ONE_SEARCH_EMPTY);
    setStepTwoSearch(STEP_TWO_SEARCH_EMPTY);
    setCandidatesExpanded(false);
    persist(withUpdatedAt({ ...draft, step: 1 }));
  });
  const stepTwoInHistoryRef = useRef(stepTwoInHistory);
  useEffect(() => {
    const wasStepTwo = stepTwoInHistoryRef.current;
    stepTwoInHistoryRef.current = stepTwoInHistory;
    if (wasStepTwo && !stepTwoInHistory) returnToStepOneFromHistory();
  }, [stepTwoInHistory]);

  if (draft === null || status.state === "initializing" || userWorks === undefined) {
    return (
      <main className="onboarding-page mx-auto grid min-h-dvh w-[min(100%,var(--layout-width-onboarding))] place-items-center px-[var(--layout-page-padding)] py-[var(--layout-page-block-start)] text-text-muted">
        <p aria-live="polite">{onboardingStrings.loading}</p>
      </main>
    );
  }

  const positiveByWorkId = new Map(
    draft.positiveEntries.map((entry) => [entry.workId, entry] as const),
  );
  const positiveWorkIds = new Set(positiveByWorkId.keys());
  const negativeByWorkId = new Map(
    draft.negativeEntries.map((entry) => [entry.workId, entry] as const),
  );

  const updateDraft = (nextDraft: OnboardingDraft) => persist(withUpdatedAt(nextDraft));
  const isAddMode = draft.mode === "add";
  const minimumPositiveWorks = Math.max(
    isAddMode && hadCatalogBackedProfile ? 1 : 0,
    ONBOARDING_MIN_POSITIVE_WORKS - existingPositiveCount,
  );
  const selectedPositiveCount = draft.positiveEntries.length;
  const confirmReadingState = (readingState: "reading" | "completed", workId?: string) => {
    if (submittingRef.current) return;
    updateDraft({
      ...draft,
      positiveEntries: draft.positiveEntries.map((entry) =>
        workId === undefined || entry.workId === workId ? { ...entry, readingState } : entry,
      ),
    });
  };

  const togglePositiveSelection = (workId: string) => {
    const existing = positiveByWorkId.get(workId);
    const workTitle = worksById.get(workId)?.title ?? workId;
    if (existing !== undefined) {
      setSelectionMessage(onboardingStrings.step1.removedAnnouncement(workTitle));
      updateDraft({
        ...draft,
        positiveEntries: draft.positiveEntries.filter((entry) => entry.workId !== workId),
      });
      return;
    }
    if (persistedWorkIds.has(workId)) {
      return;
    }
    if (draft.positiveEntries.length >= ONBOARDING_MAX_POSITIVE_WORKS) {
      showLimit(onboardingStrings.step1.maximum);
      return;
    }
    setSelectionMessage(onboardingStrings.step1.selectedAnnouncement(workTitle));
    // A chosen favourite starts as 「読んだ」: the same entry the per-work control writes when the
    // reader picks it explicitly, so the stored draft and the finalized record do not change.
    const positiveEntries = [
      ...draft.positiveEntries,
      { workId, reaction: "liked" as const, readingState: "completed" as const },
    ];
    updateDraft(
      draft.mode === "add"
        ? { ...draft, positiveEntries }
        : {
            ...draft,
            positiveEntries,
            // A work can only be on one side; liking it after returning from STEP 2 wins.
            negativeEntries: draft.negativeEntries.filter((entry) => entry.workId !== workId),
          },
    );
  };

  const toggleFavorite = (workId: string) => {
    if (persistedWorkIds.has(workId)) {
      return;
    }
    updateDraft({
      ...draft,
      positiveEntries: draft.positiveEntries.map((entry) =>
        entry.workId === workId
          ? { ...entry, reaction: entry.reaction === "favorite" ? "liked" : "favorite" }
          : entry,
      ),
    });
  };

  const prepareToContinue = () => {
    if (limitTimerRef.current !== null) {
      window.clearTimeout(limitTimerRef.current);
      limitTimerRef.current = null;
    }
    setLimitMessage("");
    // A step change starts with an empty live region, so the last step's 「…は選択済みです。」
    // is not read again on the new step (2026-12-10 audit [50]).
    setSelectionMessage("");
  };

  const addNegative = (workId: string, disposition: NegativeDisposition) => {
    if (draft.mode === "add") {
      return;
    }
    if (
      persistedWorkIds.has(workId) ||
      positiveWorkIds.has(workId) ||
      negativeByWorkId.has(workId)
    ) {
      return;
    }
    if (draft.negativeEntries.length >= ONBOARDING_MAX_NEGATIVE_WORKS) {
      showLimit(onboardingStrings.step2.maximum);
      return;
    }
    setNegativeFocus({ workId, disposition });
    updateDraft({
      ...draft,
      negativeEntries: [...draft.negativeEntries, { workId, disposition, reasons: [] }],
    });
  };

  const changeNegativeDisposition = (workId: string, disposition: NegativeDisposition) => {
    if (draft.mode === "add") {
      return;
    }
    updateDraft({
      ...draft,
      negativeEntries: draft.negativeEntries.map((entry) =>
        entry.workId === workId ? { ...entry, disposition } : entry,
      ),
    });
  };

  const toggleNegativeReason = (workId: string, reason: NegativeReasonId) => {
    if (draft.mode === "add") {
      return;
    }
    updateDraft({
      ...draft,
      negativeEntries: draft.negativeEntries.map((entry) => {
        if (entry.workId !== workId) {
          return entry;
        }
        if (reason === "vagueDislike") {
          return {
            ...entry,
            reasons: entry.reasons.includes(reason) ? [] : [reason],
          };
        }
        const withoutVague = entry.reasons.filter((entryReason) => entryReason !== "vagueDislike");
        return {
          ...entry,
          reasons: withoutVague.includes(reason)
            ? withoutVague.filter((entryReason) => entryReason !== reason)
            : [...withoutVague, reason],
        };
      }),
    });
  };

  const removeNegative = (workId: string) => {
    if (draft.mode === "add") {
      return;
    }
    const index = draft.negativeEntries.findIndex((entry) => entry.workId === workId);
    const neighbour =
      draft.negativeEntries[index + 1]?.workId ?? draft.negativeEntries[index - 1]?.workId;
    // The removed card takes its button with it: land on a neighbour's remove button, else search.
    refocusIfLost(
      () =>
        (neighbour === undefined
          ? null
          : document.querySelector<HTMLElement>(
              `[data-negative-entry="${CSS.escape(neighbour)}"] .negative-entry__remove`,
            )) ?? document.querySelector<HTMLElement>(".onboarding-discovery input"),
    );
    const removedTitle = worksById.get(workId)?.title;
    if (removedTitle !== undefined) {
      setSelectionMessage(onboardingStrings.step2.removedAnnouncement(removedTitle));
    }
    updateDraft({
      ...draft,
      negativeEntries: draft.negativeEntries.filter((entry) => entry.workId !== workId),
    });
  };

  const complete = async (includeNegativeEntries: boolean) => {
    if (submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setErrorMessage("");
    const completedDraft: OnboardingDraft =
      draft.mode === "add"
        ? { ...draft, negativeEntries: [], updatedAt: nowIso() }
        : {
            ...draft,
            negativeEntries: includeNegativeEntries ? draft.negativeEntries : [],
            updatedAt: nowIso(),
          };
    try {
      await finalizeOnboarding(completedDraft, nowIso(), [...recommendationEligibleWorkIds]);
      if (completedDraft.mode === "add") {
        await navigate({ to: "/taste", replace: true });
      } else {
        await navigate({ to: "/taste", search: { reveal: "1" } });
      }
    } catch (error) {
      if (error instanceof OnboardingAlreadyCompletedError) {
        await refresh().catch(() => undefined);
        setLocalDraft(null);
        await navigate({ to: "/taste", replace: true });
        return;
      }
      if (error instanceof OnboardingInsufficientPositiveWorksError) {
        await refresh().catch(() => undefined);
        setLocalDraft(null);
        submittingRef.current = false;
        setSubmitting(false);
        setErrorMessage(onboardingStrings.completeError);
        return;
      }
      if (error instanceof OnboardingWorkConflictError) {
        await refresh().catch(() => undefined);
        setLocalDraft(null);
        submittingRef.current = false;
        setSubmitting(false);
        setErrorMessage(
          onboardingStrings.workConflict(worksById.get(error.workId)?.title ?? error.workId),
        );
        return;
      }
      submittingRef.current = false;
      setErrorMessage(onboardingStrings.completeError);
      setSubmitting(false);
    }
  };

  const continueFromStepOne = () => {
    if (submittingRef.current) return;
    if (selectedPositiveCount < minimumPositiveWorks) {
      showLimit(onboardingStrings.step1.needMore(minimumPositiveWorks - selectedPositiveCount));
      return;
    }
    if (draft.positiveEntries.some((entry) => entry.readingState === undefined)) {
      showLimit(onboardingStrings.readingConfirmation.required);
      readingConfirmationRef.current?.focus();
      return;
    }
    setPageEntryConsumed(true);
    prepareToContinue();
    if (draft.mode === "add") {
      void complete(false);
      return;
    }
    setStepOneSearch(STEP_ONE_SEARCH_EMPTY);
    setStepTwoSearch(STEP_TWO_SEARCH_EMPTY);
    updateDraft({ ...draft, step: 2 });
    // The STEP 2 entry carries a clean search, so the STEP 1 entry keeps the genre or query the
    // reader left and Back restores it. After Back then Forward the current entry already is
    // STEP 2's; a second one would leave the in-page way back landing on it.
    if (onStepTwoEntered !== undefined && !stepTwoInHistory) onStepTwoEntered();
    else onQueryChange?.("");
  };

  const returnToStepOne = () => {
    if (submittingRef.current || draft.mode !== "firstRun") return;
    if (stepTwoInHistory && onStepTwoLeft !== undefined) {
      // Back through history, so the STEP 2 entry does not stay ahead of STEP 1.
      onStepTwoLeft();
      return;
    }
    prepareToContinue();
    onQueryChange?.("");
    setStepOneSearch(STEP_ONE_SEARCH_EMPTY);
    setStepTwoSearch(STEP_TWO_SEARCH_EMPTY);
    setCandidatesExpanded(false);
    updateDraft({ ...draft, step: 1 });
  };

  const closeAddMode = async () => {
    if (draft.mode !== "add" || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setErrorMessage("");
    try {
      await saveOnboardingDraft(draft);
      await navigate({ to: hadCatalogBackedProfile ? "/taste" : "/library", replace: true });
    } catch {
      submittingRef.current = false;
      setSubmitting(false);
      setErrorMessage(onboardingStrings.saveError);
    }
  };

  const clearSelection = () => {
    if (submittingRef.current || draft.positiveEntries.length === 0) {
      return;
    }
    setSelectionMessage(onboardingStrings.selectionPanel.clearedAnnouncement);
    updateDraft({ ...draft, positiveEntries: [] });
  };

  const clarity = projectProfileClarity(profileRecords, {
    addedPositiveWorkIds: draft.positiveEntries.map((entry) => entry.workId),
    addedReasonedNegativeWorkIds: draft.negativeEntries
      .filter((entry) => entry.reasons.some(isFactorBackedNegativeReason))
      .map((entry) => entry.workId),
    additionalPositiveCapacity:
      draft.step === 1 ? ONBOARDING_MAX_POSITIVE_WORKS - draft.positiveEntries.length : 0,
  });
  const clarityStage = clarity.positiveAnchorCount === 0 ? 0 : clarityStageByLevel[clarity.level];
  const belowMinimum = selectedPositiveCount < minimumPositiveWorks;
  const clarityLevelLabel =
    clarity.positiveAnchorCount === 0
      ? onboardingStrings.clarity.levels.empty
      : onboardingStrings.clarity.levels[clarity.level];
  // Below the first-run minimum the tray already says how many works remain; repeating the same
  // count as a clarity hint would only add noise.
  const stepOneClarityHint =
    clarity.anchorsToNextLevel === null || belowMinimum
      ? undefined
      : clarity.level === "low"
        ? onboardingStrings.clarity.toNormal(clarity.anchorsToNextLevel)
        : onboardingStrings.clarity.toHigh(clarity.anchorsToNextLevel);
  // Reasoned negative works add to profile confidence until two of them are counted.
  const stepTwoClarityHint =
    clarity.reasonedNegativeCount < 2 ? onboardingStrings.clarity.withReasons : undefined;
  const panelMode = isAddMode ? "add" : "firstRun";

  const storageWarning = status.state === "degraded";

  return (
    <ResolvedOnboardingPage
      currentStep={draft.step}
      onPageEntryEnd={(event) => {
        if (event.animationName === "page-entry-b-enter") setPageEntryConsumed(true);
      }}
      pageEntryConsumed={pageEntryConsumed}
    >
      {storageWarning ? (
        <Notice
          className="onboarding-alert mb-[var(--space-4)] max-w-[var(--layout-width-reading)]"
          tone="warn"
        >
          {onboardingStrings.storageWarning}
        </Notice>
      ) : null}
      {errorMessage ? (
        <Notice
          className="onboarding-alert mb-[var(--space-4)] max-w-[var(--layout-width-reading)]"
          tone="danger"
        >
          {errorMessage}
        </Notice>
      ) : null}
      {limitMessage ? (
        <div
          aria-atomic="true"
          aria-live="polite"
          className="onboarding-limit-message fixed right-[var(--layout-page-padding)] bottom-[var(--layout-onboarding-tray-clearance)] z-50 max-w-[min(360px,calc(100vw-(var(--layout-page-padding)*2)))] rounded-[var(--radius-card)] border border-l-[length:var(--space-1)] border-transparent border-l-warn bg-surface-1 px-[var(--space-4)] py-[var(--space-3)] font-bold text-text-strong shadow-[var(--shadow-raised)] motion-reduce:border-2 motion-reduce:border-l-[length:var(--space-1)] motion-reduce:border-warn"
          key={shakeKey}
          role="status"
        >
          {limitMessage}
        </div>
      ) : null}
      <p aria-atomic="true" aria-live="polite" className="visually-hidden sr-only">
        {selectionMessage}
      </p>

      {draft.step === 1 ? (
        <div className="onboarding-step-one min-w-0">
          {isAddMode ? null : (
            <OnboardingWelcome headingRef={headingRef} profileRequired={profileRequired} />
          )}

          <div className="onboarding-layout grid gap-[var(--space-6)] md:grid-cols-[minmax(0,1fr)_minmax(0,var(--layout-width-onboarding-panel))] md:items-start lg:gap-[var(--space-8)]">
            <div className="onboarding-main min-w-0">
              {/* First registration names the step in the strip above; add mode has no strip. */}
              {isAddMode ? (
                <OnboardingIntro
                  action={
                    <Button
                      className="onboarding-add-mode-actions__close"
                      disabled={submitting}
                      onClick={() => void closeAddMode()}
                      type="button"
                      variant="outline"
                    >
                      {hadCatalogBackedProfile
                        ? onboardingStrings.addMode.close
                        : onboardingStrings.recovery.library}
                    </Button>
                  }
                  headingRef={headingRef}
                />
              ) : null}

              {!hadCatalogBackedProfile && userWorks.length + (externalWorks?.length ?? 0) > 0 ? (
                <section
                  className="mb-[var(--space-5)] grid gap-[var(--space-2)] text-text-muted"
                  aria-label={onboardingStrings.recovery.library}
                >
                  <p>
                    {onboardingStrings.recovery.summary(
                      userWorks.length + (externalWorks?.length ?? 0),
                      existingPositiveCount,
                      Math.max(0, ONBOARDING_MIN_POSITIVE_WORKS - existingPositiveCount),
                    )}
                  </p>
                  <p>{onboardingStrings.recovery.help}</p>
                  <Link className="text-accent-ink underline" to="/library">
                    {onboardingStrings.recovery.library}
                  </Link>
                </section>
              ) : null}
              <div className="onboarding-discovery grid gap-[var(--space-6)] [&>.work-search]:m-0 [&>.work-search]:max-w-none [&_.work-search__label]:text-[length:var(--text-caption-size)] [&_.work-search__input]:min-h-[var(--control-min-size)] [&_.work-search__input]:bg-surface-1 motion-reduce:[&_.work-search__input]:transition-none">
                <WorkSearchInput
                  key="positive-search"
                  label={onboardingStrings.step1.searchLabel}
                  onQueryChange={onQueryChange}
                  onSearchStateChange={setStepOneSearch}
                  placeholder={onboardingStrings.step1.searchPlaceholder}
                  query={query}
                  works={onboardingEligibleWorks}
                />
                <p aria-atomic="true" aria-live="polite" className="visually-hidden sr-only">
                  {stepOneSearch.query.trim().length > 0
                    ? onboardingStrings.searchResults(
                        stepOneSearch.query,
                        stepOneSearch.results.length,
                        stepOneExcludedMatches.length,
                        stepOneSearch.results.length >= WORK_SEARCH_RESULT_LIMIT,
                      )
                    : ""}
                </p>

                <OnboardingGenreChips genre={activeGenre} onChange={onGenreChange} />

                {stepOneSearch.query.trim().length > 0 ? (
                  stepOneSearch.results.length > 0 ? (
                    <div className="grid gap-[var(--space-6)]">
                      <section
                        aria-label={onboardingStrings.step1.searchLabel}
                        className="work-search-grid grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-x-[var(--space-3)] gap-y-[var(--space-5)] [&>.anchor-card]:w-full [&>.anchor-card]:min-w-0 md:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] md:gap-x-[var(--space-4)] md:gap-y-[var(--space-6)]"
                      >
                        {stepOneSearch.results.map((work) => (
                          <AnchorCoverCard
                            coverUrl={coverUrls.get(work.id)}
                            key={work.id}
                            labels={ANCHOR_CARD_LABELS}
                            onCoverVisible={() => requestCover(work.id)}
                            onToggleFavorite={toggleFavorite}
                            onToggleSelection={togglePositiveSelection}
                            selection={positiveByWorkId.get(work.id)}
                            work={work}
                          />
                        ))}
                      </section>
                      {stepOneSearch.results.length >= WORK_SEARCH_RESULT_LIMIT ? (
                        <p className="text-[length:var(--text-caption-size)] text-text-muted">
                          {onboardingStrings.searchLimited(stepOneSearch.results.length)}
                        </p>
                      ) : null}
                      <ExcludedMatchNotice matches={stepOneExcludedMatches} />
                    </div>
                  ) : stepOneExcludedMatches.length > 0 ? (
                    <ExcludedMatchNotice matches={stepOneExcludedMatches} />
                  ) : (
                    <div className="onboarding-empty grid gap-[var(--space-content-tight)] rounded-[var(--radius-card)] bg-surface-1 px-[var(--space-5)] py-[var(--space-7)] text-text-muted">
                      <p>{onboardingStrings.step1.noResults}</p>
                      <p>{onboardingStrings.step1.catalogLater}</p>
                    </div>
                  )
                ) : (
                  <div className="onboarding-shelves grid gap-[var(--space-section)]">
                    {featuredWorks.length === 0 ? (
                      <div className="onboarding-empty grid gap-[var(--space-content-tight)] rounded-[var(--radius-card)] bg-surface-1 px-[var(--space-5)] py-[var(--space-7)] text-text-muted">
                        <p>{onboardingStrings.step1.noFilteredWorks}</p>
                      </div>
                    ) : (
                      <WorkShelf
                        coverUrls={coverUrls}
                        labels={ANCHOR_CARD_LABELS}
                        onCoverVisible={requestCover}
                        onToggleFavorite={toggleFavorite}
                        onToggleSelection={togglePositiveSelection}
                        selectionsByWorkId={positiveByWorkId}
                        title={onboardingStrings.step1.featuredHeading}
                        works={featuredWorks}
                      />
                    )}

                    <OnboardingCollectionGrid
                      activeId={selectedCollection?.id}
                      coverUrls={coverUrls}
                      labels={ANCHOR_CARD_LABELS}
                      onCoverVisible={requestCover}
                      onSelect={onShelfChange}
                      onToggleFavorite={toggleFavorite}
                      onToggleSelection={togglePositiveSelection}
                      panelWorks={collectionPanelWorks}
                      previewWorks={collectionPreviewWorks}
                      selectionsByWorkId={positiveByWorkId}
                    />

                    <OnboardingSelectionGuidance addMode={isAddMode} />
                  </div>
                )}
              </div>
              {draft.positiveEntries.length > 0 ? (
                <fieldset
                  ref={readingConfirmationRef}
                  tabIndex={-1}
                  className="mt-[var(--space-5)] grid gap-[var(--space-3)]"
                  disabled={submitting}
                >
                  <legend className="font-bold text-text-strong">
                    {onboardingStrings.readingConfirmation.title}
                  </legend>
                  <p className="text-text-muted">
                    {onboardingStrings.readingConfirmation.description}
                  </p>
                  <div className="flex flex-wrap gap-[var(--space-2)]">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => confirmReadingState("reading")}
                    >
                      {onboardingStrings.readingConfirmation.allReading}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => confirmReadingState("completed")}
                    >
                      {onboardingStrings.readingConfirmation.allCompleted}
                    </Button>
                  </div>
                  {draft.positiveEntries.map((entry) => {
                    const title = worksById.get(entry.workId)?.title ?? entry.workId;
                    return (
                      <div
                        key={entry.workId}
                        className="flex flex-wrap items-center justify-between gap-[var(--space-2)]"
                      >
                        <span className="min-w-0">
                          {title}
                          {/* A legacy draft's row with no state yet says so in words, not only
                              by an empty control (2026-12-10 audit [51]). */}
                          {entry.readingState === undefined ? (
                            <span className="ml-[var(--space-2)] text-[length:var(--text-caption-size)] font-bold text-warn">
                              {onboardingStrings.readingConfirmation.unconfirmed}
                            </span>
                          ) : null}
                        </span>
                        <SegmentedControl
                          className="w-full sm:w-[var(--control-segment-width)]"
                          label={onboardingStrings.readingConfirmation.workLabel(title)}
                          name={`reading-state-${entry.workId}`}
                          onSelect={(value) => confirmReadingState(value, entry.workId)}
                          options={READING_CONFIRMATION_STATES.map((state) => ({
                            value: state,
                            label: onboardingStrings.readingConfirmation[state],
                          }))}
                          semantics="radio"
                          value={entry.readingState ?? null}
                        />
                      </div>
                    );
                  })}
                </fieldset>
              ) : null}
            </div>

            <SelectedTray
              clarity={{
                label: onboardingStrings.clarity.label,
                levelLabel: clarityLevelLabel,
                hint: stepOneClarityHint,
                value: clarity.confidence,
                stage: clarityStage,
              }}
              clearLabel={onboardingStrings.selectionPanel.clear}
              continueHint={onboardingStrings.selectionPanel.continueHint[panelMode]}
              continueLabel={
                submitting && isAddMode
                  ? onboardingStrings.addMode.saving
                  : isAddMode
                    ? onboardingStrings.addMode.submit(draft.positiveEntries.length)
                    : onboardingStrings.step1.next
              }
              countLabel={onboardingStrings.step1.selectedCount(
                draft.positiveEntries.length,
                ONBOARDING_MAX_POSITIVE_WORKS,
              )}
              coverUrls={coverUrls}
              disabled={submitting}
              emptyLabel={
                isAddMode
                  ? onboardingStrings.addMode.emptySelected
                  : onboardingStrings.step1.emptySelected
              }
              guide={{
                title: onboardingStrings.selectionPanel.guideTitle,
                steps: onboardingStrings.selectionPanel.guideSteps[panelMode],
              }}
              label={
                isAddMode
                  ? onboardingStrings.addMode.selectedTray
                  : onboardingStrings.step1.selectedTray
              }
              limitActive={limitMessage !== ""}
              onClear={clearSelection}
              onContinue={continueFromStepOne}
              onCoverVisible={requestCover}
              onRemove={togglePositiveSelection}
              remainingLabel={
                belowMinimum
                  ? onboardingStrings.step1.remaining(minimumPositiveWorks - selectedPositiveCount)
                  : undefined
              }
              removeLabel={onboardingStrings.step1.remove}
              selections={draft.positiveEntries}
              shakeKey={shakeKey}
              worksById={worksById}
            />
          </div>
        </div>
      ) : (
        <fieldset
          aria-busy={submitting}
          aria-label={onboardingStrings.step2.title}
          className="onboarding-step-two m-0 min-w-0 border-0 p-0"
          disabled={submitting}
        >
          <div className="mb-[var(--space-6)]">
            <OnboardingSteps current={1} />
          </div>
          <div className="onboarding-layout grid gap-[var(--space-6)] md:grid-cols-[minmax(0,1fr)_minmax(0,var(--layout-width-onboarding-panel))] md:items-start lg:gap-[var(--space-8)]">
            <div className="onboarding-main grid min-w-0 gap-[var(--space-section)]">
              <header className="onboarding-header grid max-w-[var(--layout-width-reading)] justify-items-start gap-[var(--space-content-tight)]">
                <Button
                  className="onboarding-step-two__back -ms-[var(--space-3)] mb-[var(--space-2)] gap-[var(--space-1)] text-text-muted [&>svg]:size-4"
                  onClick={returnToStepOne}
                  type="button"
                  variant="ghost"
                >
                  <ChevronLeftIcon aria-hidden="true" />
                  {onboardingStrings.step2.back}
                </Button>
                {/* The 「任意」 badge sits after the heading, not inside its name (audit [50]). */}
                <span className="inline-block rounded-[var(--radius-pill)] border border-line px-[var(--space-2)] text-[length:var(--text-caption-size)] font-medium text-text-muted">
                  {onboardingStrings.step2.optional}
                </span>
                <h1
                  className="text-[length:var(--font-size-20)] leading-[1.35] tracking-[-0.02em] text-text-strong md:text-[length:var(--text-page-title-size)]"
                  ref={headingRef}
                  tabIndex={-1}
                >
                  {onboardingStrings.step2.title}
                </h1>
                <Notice className="onboarding-principle mt-[var(--space-2)] text-text">
                  {onboardingStrings.step2.principle}
                </Notice>
                {/* On a phone the bottom panel is one row, so what choosing does is said here
                    (audit [47]); the desktop panel lists it under 「選ぶとどうなる？」. */}
                {stepTwoDesktop ? null : (
                  <p className="text-[length:var(--text-caption-size)] leading-[var(--line-height-body)] text-text-muted">
                    {onboardingStrings.step2.panel.effectsSummary}
                  </p>
                )}
              </header>

              {draft.negativeEntries.length > 0 ? (
                <section
                  aria-labelledby="negative-entries-heading"
                  className="negative-entries grid gap-[var(--space-4)]"
                >
                  <SectionHeading
                    className="mb-0"
                    compact
                    id="negative-entries-heading"
                    title={onboardingStrings.step2.selectedHeading}
                  />
                  {draft.negativeEntries.map((entry) => {
                    const work = worksById.get(entry.workId);
                    return work === undefined ? null : (
                      <NegativeEntryEditor
                        coverUrl={coverUrls.get(work.id)}
                        disabled={submitting}
                        key={entry.workId}
                        entry={entry}
                        focusDisposition={
                          negativeFocus?.workId === entry.workId
                            ? negativeFocus.disposition
                            : undefined
                        }
                        labels={{
                          disposition: onboardingStrings.step2.disposition,
                          disliked: onboardingStrings.step2.disliked,
                          dropped: onboardingStrings.step2.dropped,
                          reasons: onboardingStrings.step2.reasons,
                          reasonsLegend: onboardingStrings.step2.reasonsLegend,
                          reasonGroups: onboardingStrings.step2.reasonGroups,
                          noReason: onboardingStrings.step2.noReason,
                          externalHelper: onboardingStrings.step2.externalHelper,
                          remove: onboardingStrings.step2.remove,
                        }}
                        onCoverVisible={() => requestCover(work.id)}
                        onDispositionChange={changeNegativeDisposition}
                        onReasonToggle={toggleNegativeReason}
                        onRemove={removeNegative}
                        reasonOptions={NEGATIVE_REASON_OPTIONS}
                        work={work}
                      />
                    );
                  })}
                  {stepTwoDesktop ? null : (
                    <NegativeSkipButton
                      className="justify-self-start px-0"
                      onSkip={() => void complete(false)}
                      submitting={submitting}
                    />
                  )}
                </section>
              ) : null}

              <div className="onboarding-discovery grid gap-[var(--space-5)] [&>.work-search]:m-0 [&>.work-search]:max-w-none [&_.work-search__label]:text-[length:var(--text-caption-size)] [&_.work-search__input]:min-h-[var(--control-min-size)] [&_.work-search__input]:bg-surface-1 motion-reduce:[&_.work-search__input]:transition-none">
                <WorkSearchInput
                  key="negative-search"
                  label={onboardingStrings.step2.searchLabel}
                  onQueryChange={onQueryChange}
                  onSearchStateChange={setStepTwoSearch}
                  placeholder={onboardingStrings.step2.searchPlaceholder}
                  query={query}
                  works={selectableCatalogWorks}
                />
                <p aria-atomic="true" aria-live="polite" className="visually-hidden sr-only">
                  {stepTwoSearch.query.trim().length > 0
                    ? onboardingStrings.searchResults(
                        stepTwoSearch.query,
                        stepTwoSearch.results.length,
                        stepTwoExcludedMatches.length,
                        stepTwoSearch.results.length >= WORK_SEARCH_RESULT_LIMIT,
                      )
                    : ""}
                </p>

                {stepTwoSearch.query.trim().length === 0 ? (
                  visibleNegativeCandidates.length === 0 ? null : (
                    <section
                      aria-labelledby="negative-candidates-heading"
                      className="negative-candidates grid"
                    >
                      <SectionHeading
                        compact
                        description={onboardingStrings.step2.candidatesDescription}
                        id="negative-candidates-heading"
                        title={onboardingStrings.step2.candidatesHeading}
                      />
                      <div className="negative-result-grid">
                        {visibleNegativeCandidates.map((work) => (
                          <NegativeWorkCard
                            coverUrl={coverUrls.get(work.id)}
                            disabled={submitting}
                            isPositive={false}
                            isSelected={false}
                            key={work.id}
                            labels={negativeCardLabels}
                            onAdd={addNegative}
                            onCoverVisible={() => requestCover(work.id)}
                            work={work}
                          />
                        ))}
                      </div>
                      {!candidatesExpanded &&
                      negativeCandidates.length > NEGATIVE_CANDIDATE_PREVIEW_LIMIT ? (
                        <Button
                          className="mt-[var(--space-4)] justify-self-start"
                          onClick={() => {
                            // The button leaves; continue on the first card it revealed.
                            refocusIfLost(() =>
                              document
                                .querySelectorAll(".negative-candidates .negative-result-card")
                                [NEGATIVE_CANDIDATE_PREVIEW_LIMIT]?.querySelector<HTMLElement>(
                                  "[role='radio'], button, input:not([type='hidden'])",
                                ),
                            );
                            setCandidatesExpanded(true);
                          }}
                          type="button"
                          variant="outline"
                        >
                          {onboardingStrings.step2.showMoreCandidates}
                        </Button>
                      ) : null}
                    </section>
                  )
                ) : stepTwoSearch.results.length === 0 ? (
                  stepTwoExcludedMatches.length > 0 ? (
                    <ExcludedMatchNotice matches={stepTwoExcludedMatches} />
                  ) : (
                    <div className="onboarding-empty grid gap-[var(--space-content-tight)] rounded-[var(--radius-card)] border border-line bg-surface-1 px-[var(--space-5)] py-[var(--space-7)] text-text-muted">
                      <p>{onboardingStrings.step2.noResults}</p>
                    </div>
                  )
                ) : (
                  <section
                    aria-label={onboardingStrings.step2.searchLabel}
                    className="negative-result-grid"
                  >
                    {stepTwoSearch.results.map((work: Work) => (
                      <NegativeWorkCard
                        coverUrl={coverUrls.get(work.id)}
                        disabled={submitting}
                        key={work.id}
                        isPositive={positiveWorkIds.has(work.id)}
                        isSelected={negativeByWorkId.has(work.id)}
                        labels={negativeCardLabels}
                        onAdd={addNegative}
                        onCoverVisible={() => requestCover(work.id)}
                        work={work}
                      />
                    ))}
                    {stepTwoSearch.results.length >= WORK_SEARCH_RESULT_LIMIT ? (
                      <p className="col-span-full text-[length:var(--text-caption-size)] text-text-muted">
                        {onboardingStrings.searchLimited(stepTwoSearch.results.length)}
                      </p>
                    ) : null}
                  </section>
                )}
              </div>
            </div>

            <NegativeSummaryPanel
              clarity={{
                label: onboardingStrings.clarity.label,
                levelLabel: clarityLevelLabel,
                hint: stepTwoClarityHint,
                value: clarity.confidence,
                stage: clarityStage,
              }}
              coverUrls={coverUrls}
              entries={draft.negativeEntries}
              limitActive={limitMessage !== ""}
              onCoverVisible={requestCover}
              onFinish={() => void complete(true)}
              onSkip={() => void complete(false)}
              shakeKey={shakeKey}
              submitting={submitting}
              worksById={worksById}
            />
          </div>
        </fieldset>
      )}
    </ResolvedOnboardingPage>
  );
}
