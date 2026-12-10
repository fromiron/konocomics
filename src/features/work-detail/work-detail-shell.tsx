import type { CoverSource } from "@/components/cover/cover-source";
import type { ReactNode } from "react";

import { CoverImage } from "@/components/cover/CoverImage";
import { HeroBackdrop } from "@/components/media/hero-backdrop";

type WorkDetailShellProps = Readonly<{
  children: ReactNode;
  coverUrl: CoverSource;
  creators: readonly string[];
  kind: "catalog" | "external";
  title: string;
}>;

/**
 * The detail h1 size. A title past 30 characters (27 Catalog works, up to 75) drops to 20px on
 * phones, so the compatibility section is not pushed below the fold (2026-12-10 audit [57]).
 */
export function detailTitleSizeClassName(title: string) {
  return title.length > 30
    ? "text-[length:var(--font-size-20)] md:text-[length:var(--font-size-28)]"
    : "text-[length:var(--font-size-28)]";
}

export function WorkDetailShell({
  children,
  coverUrl,
  creators,
  kind,
  title,
}: WorkDetailShellProps) {
  return (
    <HeroBackdrop coverUrl={coverUrl} priority>
      <div
        className={`mx-auto grid w-full gap-[var(--space-5)] px-[var(--layout-page-padding)] md:gap-[var(--space-8)] ${kind === "catalog" ? "max-w-[var(--layout-width-media)] py-[var(--space-section)] md:grid-cols-[var(--layout-detail-cover)_minmax(0,var(--layout-width-library))]" : "max-w-[var(--layout-width-media)] pt-[var(--space-5)] pb-[var(--space-section)] md:grid-cols-[minmax(12rem,15rem)_minmax(0,1fr)] md:py-[var(--space-5)]"}`}
        data-slot="work-detail-hero"
      >
        {/* Both kinds use the same phone cover width (2026-12-10 audit [58]). */}
        <div
          className={`mx-auto max-h-[40svh] md:w-full md:max-h-none ${kind === "catalog" ? "w-[calc(var(--space-8)*4)]" : "w-[calc(var(--space-8)*4)] md:sticky md:top-[calc(var(--desktop-navigation-height)+var(--space-6))]"}`}
          data-external-detail-cover={kind === "external" ? true : undefined}
          data-work-detail-cover={kind === "catalog" ? true : undefined}
        >
          <CoverImage
            className="max-h-[40svh] shadow-[var(--shadow-raised)] [&_.cover-image__image]:max-h-[40svh] [&_.cover-image__image]:object-contain md:max-h-[calc(100dvh-var(--desktop-navigation-height)-var(--space-section-large))] md:[&_.cover-image__image]:max-h-[calc(100dvh-var(--desktop-navigation-height)-var(--space-section-large))]"
            coverUrl={coverUrl}
            creators={creators}
            priority
            requestedSize={600}
            title={title}
          />
        </div>

        <div className="grid min-w-0 content-start gap-[var(--space-5)] md:gap-[var(--space-4)]">
          {children}
        </div>
      </div>
    </HeroBackdrop>
  );
}
