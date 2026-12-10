import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useState } from "react";

import { Snackbar } from "@/components/layout/snackbar";

import { BundledCatalogProvider } from "@/features/catalog/bundled-catalog-provider";
import { LibraryFlow } from "@/features/library/library-flow";
import { librarySearchSchema } from "@/lib/route-search";
import { externalDetailStrings, libraryStrings } from "@/lib/strings";

export const Route = createFileRoute("/library")({
  ssr: false,
  validateSearch: (search) => librarySearchSchema.parse(search),
  head: () => ({ meta: [{ title: libraryStrings.metadataTitle }] }),
  component: LibraryPage,
});

function LibraryPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // An external detail page that removed its work says so here, where the reader lands
  // (2026-12-10 audit [58]).
  const removedTitle = useLocation({ select: (location) => location.state.removedTitle });
  const [removedNoticeClosed, setRemovedNoticeClosed] = useState(false);

  return (
    <BundledCatalogProvider>
      <Snackbar
        notice={
          removedTitle === undefined || removedNoticeClosed
            ? undefined
            : { id: 1, text: externalDetailStrings.remove.done(removedTitle), tone: "status" }
        }
        onDismiss={() => setRemovedNoticeClosed(true)}
      />
      <LibraryFlow
        activeState={search.state ?? null}
        favoriteOnly={search.favorite === "1"}
        page={search.page ?? 1}
        query={search.q}
        sort={search.sort ?? "updated"}
        view={search.view ?? "grid"}
        onActiveStateChange={(state) => {
          void navigate({
            resetScroll: false,
            search: (current) => ({ ...current, state: state ?? undefined, page: undefined }),
          });
        }}
        onFavoriteOnlyChange={(favoriteOnly) => {
          void navigate({
            resetScroll: false,
            search: (current) => ({
              ...current,
              favorite: favoriteOnly ? "1" : undefined,
              page: undefined,
            }),
          });
        }}
        onClearFilters={() => {
          void navigate({
            resetScroll: false,
            search: (current) => ({
              ...current,
              state: undefined,
              favorite: undefined,
              page: undefined,
            }),
          });
        }}
        onQueryChange={(query) => {
          void navigate({
            replace: true,
            resetScroll: false,
            search: (current) => ({
              ...current,
              q: query.trim() === "" ? undefined : query,
              page: undefined,
            }),
          });
        }}
        onSortChange={(sort) => {
          void navigate({
            resetScroll: false,
            search: (current) => ({ ...current, sort, page: undefined }),
          });
        }}
        onPageChange={(page, replace = false) => {
          void navigate({
            replace,
            resetScroll: false,
            search: (current) => ({ ...current, page: page === 1 ? undefined : page }),
          });
        }}
        onViewChange={(view) => {
          void navigate({ resetScroll: false, search: (current) => ({ ...current, view }) });
        }}
      />
    </BundledCatalogProvider>
  );
}
