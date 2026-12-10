"use client";

import { useNavigate, useRouterState } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";

import { SiteFooter } from "@/components/layout/site-footer";
import { CatalogFailure } from "@/features/catalog/catalog-provider";
import { usePersonalProfile } from "@/features/catalog/personal-catalog-provider";
import { navigationStrings } from "@/lib/strings";
import { cn } from "@/lib/utils";

import { BrandWordmark } from "./brand-wordmark";
import { PostOnboardingNavigation } from "./post-onboarding-navigation";

type AppShellProps = Readonly<{
  children: ReactNode;
}>;

type AppShellContentProps = Readonly<{
  children: ReactNode;
  pathname: string;
  showDesktopNavigation: boolean;
  showMobileNavigation: boolean;
}>;

function isImmersivePath(pathname: string) {
  return (
    pathname === "/" ||
    pathname === "/share" ||
    pathname === "/onboarding" ||
    pathname.startsWith("/onboarding/")
  );
}

function requiresProfile(pathname: string) {
  return (
    pathname === "/recommendations" ||
    pathname.startsWith("/recommendations/") ||
    pathname === "/taste" ||
    pathname.startsWith("/taste/")
  );
}

function getRouteLabel(pathname: string) {
  if (pathname === "/recommendations" || pathname.startsWith("/recommendations/")) {
    return navigationStrings.items.recommendations;
  }

  if (pathname === "/taste" || pathname.startsWith("/taste/")) {
    return navigationStrings.items.taste;
  }

  if (pathname === "/library" || pathname.startsWith("/library/")) {
    return navigationStrings.items.library;
  }

  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return navigationStrings.items.settings;
  }

  // A work detail announces its own title; the shell stays quiet there instead of saying both.
  if (pathname.startsWith("/works/")) {
    return null;
  }

  if (pathname === "/about") {
    return navigationStrings.routeNames.about;
  }

  if (pathname === "/share") {
    return navigationStrings.routeNames.sharedDna;
  }

  if (pathname.startsWith("/onboarding")) {
    return navigationStrings.routeNames.onboarding;
  }

  return pathname === "/"
    ? navigationStrings.routeNames.home
    : navigationStrings.routeNames.notFound;
}

function AppShellContent({
  children,
  pathname,
  showDesktopNavigation,
  showMobileNavigation,
}: AppShellContentProps) {
  const hasNavigation = showDesktopNavigation || showMobileNavigation;
  // The first load is not a move: a screen reader reads the new document itself. Only later
  // client-side navigations are announced (2026-12-10 audit [15]).
  const [visited, setVisited] = useState({ pathname, moved: false });
  if (visited.pathname !== pathname) setVisited({ pathname, moved: true });
  const routeLabel = visited.moved ? getRouteLabel(pathname) : null;

  return (
    <div className={cn("app-shell min-h-dvh", hasNavigation && "app-shell--post-onboarding")}>
      <a
        className="skip-link fixed top-[var(--space-2)] left-[var(--space-2)] z-[100] min-h-[var(--control-min-size)] -translate-y-[calc(100%+var(--space-8)+var(--space-2))] rounded-[var(--radius-control)] bg-surface-1 px-[14px] py-[10px] font-bold text-text-strong shadow-[var(--shadow-raised)] transition-transform duration-[var(--motion-duration-feedback)] ease-[var(--motion-ease-direct)] focus-visible:translate-y-0"
        href="#app-content"
      >
        {navigationStrings.skipLink}
      </a>
      <p aria-atomic="true" aria-live="polite" className="visually-hidden sr-only">
        {routeLabel === null ? null : navigationStrings.routeAnnouncement(routeLabel)}
      </p>
      {showDesktopNavigation ? (
        <PostOnboardingNavigation activePathname={pathname} variant="desktop" />
      ) : null}
      <div
        className={cn(
          "app-shell__content flex min-h-dvh flex-col",
          showMobileNavigation && "pb-[var(--layout-mobile-navigation-clearance)]",
          showDesktopNavigation &&
            "md:min-h-[calc(100dvh-var(--desktop-navigation-height))] md:pb-0",
        )}
        id="app-content"
        tabIndex={-1}
      >
        {/* The page fills the first viewport, so the footer starts below the fold and a page that
            loads its data late never drags the footer through view (CLS, 2026-12-10 audit [7]). */}
        <div
          className={cn(
            "app-shell__page flex min-h-dvh flex-1 flex-col pb-[var(--space-section-large)]",
            showDesktopNavigation && "md:min-h-[calc(100dvh-var(--desktop-navigation-height))]",
          )}
        >
          {children}
        </div>
        <SiteFooter immersive={!showMobileNavigation} />
      </div>
      {showMobileNavigation ? (
        <PostOnboardingNavigation activePathname={pathname} variant="mobile" />
      ) : null}
    </div>
  );
}

export function AppShell({ children }: AppShellProps) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();
  const { hasProfile, error: profileError } = usePersonalProfile();
  const guarded = requiresProfile(pathname);
  // The root shell outlives client navigations; once this visit has seen a usable profile, a
  // guarded route re-reading storage keeps the header, tabs and footer instead of swapping the
  // whole page for the wordmark (2026-12-10 audit [16]). A profile found missing clears it.
  const [profileSeen, setProfileSeen] = useState(false);
  if (hasProfile === true && !profileSeen) setProfileSeen(true);
  if (hasProfile === false && profileSeen) setProfileSeen(false);
  // Home is only for first-time visitors (a usable profile is redirected to recommendations), so
  // it carries no product navigation; the hero's own brand line stands in for the header.
  const showDesktopNavigation = pathname !== "/";
  const showMobileNavigation = !isImmersivePath(pathname);

  useEffect(() => {
    if (guarded && hasProfile === false) {
      // The onboarding says in one line why the visitor landed there (audit [42]).
      void navigate({ to: "/onboarding", replace: true, state: { profileRequired: true } });
    }
  }, [guarded, hasProfile, navigate]);

  if (guarded && profileError) return <CatalogFailure />;

  if (guarded && hasProfile === undefined && profileSeen) {
    return (
      <AppShellContent
        pathname={pathname}
        showDesktopNavigation={showDesktopNavigation}
        showMobileNavigation={showMobileNavigation}
      >
        <div aria-busy="true" className="flex-1">
          <p aria-live="polite" className="sr-only">
            {navigationStrings.profileLoading}
          </p>
        </div>
      </AppShellContent>
    );
  }

  if (guarded && hasProfile !== true) {
    return (
      <div className="app-shell app-shell--guarding grid min-h-dvh place-items-center px-[var(--layout-page-padding)] text-text-muted">
        <BrandWordmark className="app-shell__guard-wordmark text-[length:var(--font-size-28)]" />
        <p aria-live="polite" className="visually-hidden sr-only">
          {navigationStrings.profileLoading}
        </p>
      </div>
    );
  }

  const shell = (
    <AppShellContent
      pathname={pathname}
      showDesktopNavigation={showDesktopNavigation}
      showMobileNavigation={showMobileNavigation}
    >
      {children}
    </AppShellContent>
  );

  return shell;
}
