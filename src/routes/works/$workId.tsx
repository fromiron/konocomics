import { createFileRoute, Link, notFound } from "@tanstack/react-router";

import { usePersonalCatalog } from "@/features/catalog/personal-catalog-provider";
import { WorkDetailFlow } from "@/features/work-detail/work-detail-flow";
import { loadWorkDetail } from "@/features/work-detail/work-metadata";
import { emptySearchSchema } from "@/lib/route-search";
import { coreStrings, workDetailStrings } from "@/lib/strings";
import { siteOrigin } from "@/lib/site-metadata";

export const Route = createFileRoute("/works/$workId")({
  validateSearch: (search) => emptySearchSchema.parse(search),
  loader: async ({ params }) => {
    const detail = await loadWorkDetail(params.workId);
    if (detail === null) {
      throw notFound();
    }
    return detail;
  },
  head: ({ loaderData, match }) => {
    if (match.status === "notFound" || match._notFound) {
      return { meta: [{ title: `${workDetailStrings.notFound.title} | ${coreStrings.appName}` }] };
    }
    if (loaderData === undefined) {
      return { meta: [{ title: workDetailStrings.metadataTitle }] };
    }
    const { work } = loaderData;
    const metadata = {
      title: workDetailStrings.workMetadataTitle(work.title),
      description: workDetailStrings.workMetadataDescription(
        work.title,
        work.creators,
        work.publisher ?? "",
      ),
    };
    const canonicalUrl = new URL("/works/" + encodeURIComponent(work.id), siteOrigin).href;
    return {
      links: [{ rel: "canonical", href: canonicalUrl }],
      meta: [
        { property: "og:url", content: canonicalUrl },
        { title: metadata.title },
        { name: "robots", content: "index,follow" },
        { name: "description", content: metadata.description },
        { property: "og:title", content: metadata.title },
        { property: "og:description", content: metadata.description },
        { name: "twitter:title", content: metadata.title },
        { name: "twitter:description", content: metadata.description },
      ],
    };
  },
  notFoundComponent: WorkDetailNotFound,
  component: WorkDetailPage,
});

function WorkDetailNotFound() {
  return (
    <main className="work-detail-not-found mx-auto grid min-h-[calc(100dvh-var(--layout-mobile-navigation-clearance))] w-full max-w-[var(--layout-width-reading)] content-center justify-items-start gap-[var(--space-4)] p-[var(--layout-page-padding)]">
      <h1>{workDetailStrings.notFound.title}</h1>
      <p>{workDetailStrings.notFound.description}</p>
      <Link
        className="interactive-press inline-flex min-h-[var(--control-min-size)] items-center font-bold text-accent-ink underline underline-offset-[var(--space-content-tight)] transition-transform duration-[var(--motion-duration-press)] active:scale-[0.97] motion-reduce:active:scale-100"
        to="/recommendations"
      >
        {workDetailStrings.notFound.recommendations}
      </Link>
    </main>
  );
}

function WorkDetailPage() {
  const detail = Route.useLoaderData();
  const { selection, error } = usePersonalCatalog();
  return <WorkDetailFlow detail={detail} personal={selection} personalError={error} />;
}
