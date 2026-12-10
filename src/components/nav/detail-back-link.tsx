import { Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";

import { navigationStrings } from "@/lib/strings";

/** Preserve the router's scroll and preview restoration, with a useful direct-entry destination. */
export function DetailBackLink({
  fallback = "/recommendations",
}: Readonly<{ fallback?: "/recommendations" | "/library" }>) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  // The row keeps the page's media width; the link itself is only as wide as its words, so a
  // click in the empty row does not navigate (2026-12-10 audit [57]).
  return (
    <div className="mx-auto w-full max-w-[var(--layout-width-media)] px-[var(--layout-page-padding)]">
      <Link
        className="inline-flex min-h-[var(--control-min-size)] items-center gap-[var(--space-2)] text-text-muted"
        onClick={(event) => {
          if (
            !canGoBack ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          router.history.back();
        }}
        preload={false}
        to={fallback}
      >
        <ArrowLeftIcon aria-hidden="true" className="size-4" />
        {canGoBack
          ? navigationStrings.detailBack
          : navigationStrings.items[fallback === "/library" ? "library" : "recommendations"]}
      </Link>
    </div>
  );
}
