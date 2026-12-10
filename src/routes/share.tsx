import { createFileRoute, useRouterState } from "@tanstack/react-router";

import { parseDnaShareLink } from "@/domain/profile/dna-share";
import { DnaSharePage } from "@/features/share/dna-share-page";
import { emptySearchSchema } from "@/lib/route-search";
import { dnaSharePageStrings } from "@/lib/strings";

export const Route = createFileRoute("/share")({
  ssr: false,
  // The share link is read raw by its strict codec; router search parsing would coerce values.
  validateSearch: (search) => emptySearchSchema.parse(search),
  // A link that cannot be opened is titled as such, like its heading (WCAG 2.4.2, audit [45]).
  beforeLoad: ({ location }) => ({
    shareLinkValid: parseDnaShareLink(location.searchStr) !== null,
  }),
  head: ({ match }) => ({
    meta: [
      {
        title: match.context.shareLinkValid
          ? dnaSharePageStrings.metadataTitle
          : dnaSharePageStrings.invalid.metadataTitle,
      },
    ],
  }),
  component: SharePage,
});

function SharePage() {
  const search = useRouterState({ select: (state) => state.location.searchStr });

  return <DnaSharePage search={search} />;
}
