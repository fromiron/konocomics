import { createRouter, parseSearchWith, stringifySearchWith } from "@tanstack/react-router";

import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const navigation = { isHistoryTraversal: false };
  const router = createRouter({
    routeTree,
    context: { navigation },
    parseSearch: parseSearchWith((value) => value),
    scrollRestoration: true,
    stringifySearch: stringifySearchWith(JSON.stringify),
  });
  if (typeof window !== "undefined") {
    navigation.isHistoryTraversal = performance
      .getEntriesByType("navigation")
      .some((entry) => "type" in entry && entry.type === "back_forward");
    router.history.subscribe(({ action }) => {
      navigation.isHistoryTraversal =
        action.type === "BACK" || action.type === "FORWARD" || action.type === "GO";
    });
  }
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
  interface HistoryState {
    /** Set when a page that needs a profile sent the visitor to onboarding (audit [42]). */
    profileRequired?: boolean;
    /** The external work an external detail page just removed, said on the library (audit [58]). */
    removedTitle?: string;
    /** Set when the settings page deleted all data and sent the visitor to the landing (audit [59]). */
    dataDeleted?: boolean;
    /** Onboarding pushed its STEP 2 as a history entry, so Back returns to STEP 1 (audit [51]). */
    onboardingStep?: 2;
  }
}
