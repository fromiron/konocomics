import { createFileRoute, useElementScrollRestoration, useRouter } from "@tanstack/react-router";
import { Suspense, useCallback, useRef, useState } from "react";

import { RecommendationsFlow } from "@/features/recommendations/recommendations-flow";
import { RecommendationsLoadingPage } from "@/features/recommendations/recommendations-skeleton";
import { recommendationsSearchSchema } from "@/lib/route-search";
import { recommendationStrings } from "@/lib/strings";

export const Route = createFileRoute("/recommendations")({
  ssr: false,
  validateSearch: (search) => recommendationsSearchSchema.parse(search),
  head: () => ({ meta: [{ title: recommendationStrings.metadataTitle }] }),
  component: RecommendationsPage,
});

function RecommendationsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const isHistoryTraversal = router.options.context?.navigation.isHistoryTraversal ?? false;
  // The preview this page pushed onto history. Closing it steps back over that entry, so opening
  // and closing previews never leaves Back with entries that change nothing (audit [28]). A
  // preview that arrived in the URL has no entry of ours under it and closes by replacing.
  const pushedPreview = useRef<string | null>(null);
  const scrollEntry = useElementScrollRestoration({ getElement: () => window });
  const [initialScroll] = useState(scrollEntry);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);

  return (
    <div
      style={
        !ready && initialScroll !== undefined
          ? { minHeight: `calc(100dvh + ${String(initialScroll.scrollY)}px)` }
          : undefined
      }
    >
      <Suspense fallback={<RecommendationsLoadingPage status={recommendationStrings.loading} />}>
        <RecommendationsFlow
          onReady={onReady}
          restoreShelfFromUrl={!isHistoryTraversal}
          genre={search.genre}
          mood={search.mood ?? null}
          onMoodChange={(mood) => {
            void navigate({
              resetScroll: false,
              search: (current) => ({ ...current, mood: mood ?? undefined }),
            });
          }}
          onGenreChange={(genre) => {
            void navigate({
              resetScroll: false,
              search: (current) => ({ ...current, genre }),
            });
          }}
          onPreviewClose={() => {
            const pushed =
              pushedPreview.current !== null && pushedPreview.current === search.preview;
            pushedPreview.current = null;
            if (pushed) {
              router.history.back();
              return;
            }
            void navigate({
              replace: true,
              resetScroll: false,
              search: (current) => ({ ...current, preview: undefined }),
            });
          }}
          onPreviewOpen={(preview) => {
            // Moving from one open preview to another replaces it, keeping one entry to step over.
            const replacing = search.preview !== undefined;
            pushedPreview.current = !replacing
              ? preview
              : pushedPreview.current === search.preview
                ? preview
                : null;
            void navigate({
              replace: replacing,
              resetScroll: false,
              search: (current) => ({ ...current, preview }),
            });
          }}
          onShelfChange={(shelf) => {
            void navigate({
              resetScroll: false,
              search: (current) => ({ ...current, shelf }),
            });
          }}
          previewWorkId={search.preview}
          shelf={search.shelf}
        />
      </Suspense>
    </div>
  );
}
