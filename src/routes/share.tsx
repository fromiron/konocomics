import { createFileRoute, useRouterState } from "@tanstack/react-router";

import { DnaSharePage } from "@/features/share/dna-share-page";
import { emptySearchSchema } from "@/lib/route-search";
import { dnaSharePageStrings } from "@/lib/strings";

export const Route = createFileRoute("/share")({
  ssr: false,
  // The share link is read raw by its strict codec; router search parsing would coerce values.
  validateSearch: (search) => emptySearchSchema.parse(search),
  head: () => ({ meta: [{ title: dnaSharePageStrings.metadataTitle }] }),
  component: SharePage,
});

function SharePage() {
  const search = useRouterState({ select: (state) => state.location.searchStr });

  return <DnaSharePage search={search} />;
}
