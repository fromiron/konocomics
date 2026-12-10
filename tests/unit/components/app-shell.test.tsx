// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UserWorkRecord } from "@/domain/profile/types";
import { AppShell } from "@/components/nav/app-shell";
import { catalogIdentityFromCatalog } from "@/features/catalog/catalog-identity";
import { CatalogIdentityProvider } from "@/features/catalog/catalog-provider";
import { navigationStrings } from "@/lib/strings";
import { createTestCatalog, createTestWork } from "../../helpers/catalog";

const testState = vi.hoisted(() => ({
  pathname: "/recommendations",
  navigate: vi.fn(),
  userWorks: undefined as readonly UserWorkRecord[] | undefined,
}));

vi.mock("@/features/catalog/personal-catalog-provider", async () => {
  const { hasCatalogBackedProfile } = await import("@/domain/profile/catalog-profile");
  return {
    usePersonalProfile: () => ({
      error: false,
      hasProfile: hasCatalogBackedProfile(
        testState.userWorks === undefined ? undefined : [...testState.userWorks],
        catalog.works,
      ),
    }),
  };
});

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, className, to }: { children: ReactNode; className?: string; to: string }) => (
    <a className={className} href={to}>
      {children}
    </a>
  ),
  useNavigate: () => testState.navigate,
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => unknown;
  }) => select({ location: { pathname: testState.pathname } }),
}));

vi.mock("@/infrastructure/db", () => ({
  usePersistence: () => ({ userWorks: testState.userWorks }),
}));

const works = Array.from({ length: 5 }, (_, index) =>
  createTestWork({ id: `shell-work-${String(index + 1)}` }),
);
const isbns = [
  "9784091855312",
  "9784091380135",
  "9784047260764",
  "9784065114698",
  "9784065180624",
] as const;
const catalog = {
  ...createTestCatalog(works[0]),
  works,
  volumes: works.map((work, index) => {
    const isbn = isbns[index];
    if (isbn === undefined) throw new Error("Missing AppShell test ISBN");
    return {
      id: `${work.id}-v1`,
      workId: work.id,
      volumeNumber: 1,
      isbn,
      releaseDate: "2020-01-01",
      editionKind: "standard" as const,
    };
  }),
  representativeVolumeByWorkId: Object.fromEntries(works.map((work) => [work.id, `${work.id}-v1`])),
};
const identity = catalogIdentityFromCatalog(catalog);
const profile = works.map((work): UserWorkRecord => ({
  workId: work.id,
  readingState: "completed",
  reaction: "liked",
  updatedAt: "2026-08-15T00:00:00.000Z",
}));

function renderShell() {
  return render(
    <CatalogIdentityProvider identity={identity}>
      <AppShell>
        <p>recommendations-flow</p>
      </AppShell>
    </CatalogIdentityProvider>,
  );
}

function expectFatalOnlyDom() {
  expect(screen.queryByText(navigationStrings.skipLink)).toBeNull();
  expect(
    screen.queryByText(
      navigationStrings.routeAnnouncement(navigationStrings.items.recommendations),
    ),
  ).toBeNull();
  expect(screen.queryByRole("navigation", { name: navigationStrings.desktopLabel })).toBeNull();
  expect(screen.queryByRole("navigation", { name: navigationStrings.mobileLabel })).toBeNull();
  expect(screen.queryByText("recommendations-flow")).toBeNull();
}

beforeEach(() => {
  testState.pathname = "/recommendations";
  testState.navigate.mockReset();
  testState.userWorks = undefined;
});

afterEach(() => {
  cleanup();
});

describe("AppShell recommendation guard", () => {
  it("keeps recommendations hidden while the profile guard is still reading storage", () => {
    renderShell();

    expect(screen.getByText(navigationStrings.profileLoading)).toBeTruthy();
    expectFatalOnlyDom();
  });

  it("redirects first-run state without rendering the protected shell", async () => {
    testState.userWorks = [];

    renderShell();

    expect(screen.getByText(navigationStrings.profileLoading)).toBeTruthy();
    expectFatalOnlyDom();
    await waitFor(() =>
      expect(testState.navigate).toHaveBeenCalledWith({
        to: "/onboarding",
        replace: true,
        state: { profileRequired: true },
      }),
    );
  });

  it("renders the protected shell when the profile is usable", async () => {
    testState.userWorks = profile;

    const view = renderShell();

    expect(await screen.findByText("recommendations-flow")).toBeTruthy();
    expect(screen.getByText(navigationStrings.skipLink)).toBeTruthy();
    // The first load is not announced as a move; a later client navigation is.
    expect(
      screen.queryByText(
        navigationStrings.routeAnnouncement(navigationStrings.items.recommendations),
      ),
    ).toBeNull();
    testState.pathname = "/taste";
    view.rerender(
      <CatalogIdentityProvider identity={identity}>
        <AppShell>
          <p>recommendations-flow</p>
        </AppShell>
      </CatalogIdentityProvider>,
    );
    expect(
      await screen.findByText(navigationStrings.routeAnnouncement(navigationStrings.items.taste)),
    ).toBeTruthy();
    testState.pathname = "/recommendations";
    view.rerender(
      <CatalogIdentityProvider identity={identity}>
        <AppShell>
          <p>recommendations-flow</p>
        </AppShell>
      </CatalogIdentityProvider>,
    );
    expect(screen.getByRole("navigation", { name: navigationStrings.desktopLabel })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: navigationStrings.mobileLabel })).toBeTruthy();
    const footer = document.querySelector("footer");
    expect(footer).not.toBeNull();
    expect(
      Array.from(footer?.querySelectorAll("a[href='/settings']") ?? []).some((link) =>
        link.className.includes("md:hidden"),
      ),
    ).toBe(false);
    for (const nav of footer?.querySelectorAll("nav") ?? []) {
      expect(nav.className).toContain("hidden");
      expect(nav.className).toContain("md:block");
    }
  });

  it("adds the compact settings link only on immersive paths", async () => {
    testState.pathname = "/";

    renderShell();

    expect(await screen.findByText("recommendations-flow")).toBeTruthy();
    const footer = document.querySelector("footer");
    expect(
      Array.from(footer?.querySelectorAll("a[href='/settings']") ?? []).some((link) =>
        link.className.includes("md:hidden"),
      ),
    ).toBe(true);
  });
});
