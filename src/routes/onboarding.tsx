import { createFileRoute, useLocation, useRouter } from "@tanstack/react-router";

import { BundledCatalogProvider } from "@/features/catalog/bundled-catalog-provider";
import { exclusiveOnboardingSearch } from "@/features/onboarding/onboarding-collections";
import { OnboardingFlow } from "@/features/onboarding/onboarding-flow";
import { onboardingSearchSchema } from "@/lib/route-search";
import { onboardingStrings } from "@/lib/strings";

export const Route = createFileRoute("/onboarding")({
  ssr: false,
  validateSearch: (search) => exclusiveOnboardingSearch(onboardingSearchSchema.parse(search)),
  head: () => ({ meta: [{ title: onboardingStrings.metadataTitle }] }),
  component: OnboardingPage,
});

function OnboardingPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const profileRequired = useLocation({ select: (location) => location.state.profileRequired });
  const stepTwoInHistory = useLocation({
    select: (location) => location.state.onboardingStep === 2,
  });
  const router = useRouter();

  return (
    <BundledCatalogProvider>
      <OnboardingFlow
        genre={search.genre}
        onGenreChange={(genre) => {
          void navigate({
            resetScroll: false,
            search: exclusiveOnboardingSearch({ genre }),
          });
        }}
        onQueryChange={(query) => {
          void navigate({
            // A query replaces its own entry while typing, but the first keystroke after a genre
            // or shelf keeps that view as a step Back returns to (2026-12-10 audit [51]).
            replace: search.genre === undefined && search.shelf === undefined,
            resetScroll: false,
            search: exclusiveOnboardingSearch({
              q: query.trim().length > 0 ? query : undefined,
            }),
            // Keep the entry's state: STEP 2's search must not drop the step it belongs to.
            state: true,
          });
        }}
        onShelfChange={(shelf) => {
          void navigate({
            resetScroll: false,
            search: exclusiveOnboardingSearch({ shelf }),
          });
        }}
        onStepTwoEntered={() => {
          // STEP 2 gets its own history entry: Back (or Android's back gesture) returns to
          // STEP 1 instead of leaving onboarding (2026-12-10 audit [51]).
          void navigate({
            resetScroll: false,
            search: exclusiveOnboardingSearch({}),
            state: { onboardingStep: 2 },
          });
        }}
        onStepTwoLeft={() => router.history.back()}
        profileRequired={profileRequired === true}
        stepTwoInHistory={stepTwoInHistory}
        query={search.q ?? ""}
        shelf={search.shelf}
      />
    </BundledCatalogProvider>
  );
}
