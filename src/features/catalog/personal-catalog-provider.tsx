import { useRouterState } from "@tanstack/react-router";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { hasCatalogBackedProfile } from "@/domain/profile/catalog-profile";
import type { UserWorkRecord } from "@/domain/profile/types";
import type { CatalogV1 } from "@/domain/catalog/types";
import { usePersistence } from "@/infrastructure/db";
import { catalogStrings } from "@/lib/strings";
import {
  loadCatalogSelection,
  loadProfileWitnesses,
  type CatalogSelection,
} from "./catalog-assets";
import { CatalogFailure, CatalogProvider } from "./catalog-provider";
import { runtimeManifest } from "./runtime-manifest";

type PersonalCatalogState = {
  selection: CatalogSelection | null;
  pending: boolean;
  error: boolean;
  profile: { hasProfile: boolean | undefined; error: boolean };
};
const Context = createContext<PersonalCatalogState | null>(null);
const idle: PersonalCatalogState = {
  selection: null,
  pending: false,
  error: false,
  profile: { hasProfile: undefined, error: false },
};

function isPositive(record: UserWorkRecord) {
  return record.reaction === "liked" || record.reaction === "favorite";
}

/** Keep the five confirmed IDs so a new rating does not unmount an already usable screen. */
function ProfileGuardProvider({ children }: { children: ReactNode }) {
  const { userWorks } = usePersistence();
  const positives = useMemo(
    () => new Set(userWorks?.filter(isPositive).map(({ workId }) => workId)),
    [userWorks],
  );
  const key = useMemo(() => JSON.stringify([...positives].sort()), [positives]);
  const [result, setResult] = useState({ key: "", ids: [] as string[], error: false });
  const confirmed = result.ids.length === 5 && result.ids.every((id) => positives.has(id));
  const needsLookup = positives.size >= 5 && !confirmed;
  useEffect(() => {
    if (!needsLookup) return;
    let active = true;
    const ids: string[] = JSON.parse(key);
    void loadProfileWitnesses(runtimeManifest, ids).then(
      (found) => {
        if (active) setResult({ key, ids: found, error: false });
      },
      () => {
        if (active) setResult({ key, ids: [], error: true });
      },
    );
    return () => {
      active = false;
    };
  }, [key, needsLookup]);
  const error = needsLookup && result.key === key && result.error;
  const pending = userWorks === undefined || (needsLookup && result.key !== key);
  const hasProfile = confirmed || (!pending && !error ? false : undefined);
  return (
    <Context value={{ selection: null, pending, error, profile: { hasProfile, error } }}>
      {children}
    </Context>
  );
}

type SelectionState = {
  key: string;
  selection: CatalogSelection | null;
  lastCatalog: CatalogV1 | null;
  error: boolean;
};

function PersonalWorkProvider({ children, detail }: { children: ReactNode; detail: boolean }) {
  const { userWorks } = usePersistence();
  const key = useMemo(() => {
    if (userWorks === undefined) return null;
    let records = userWorks;
    if (detail) {
      const positives = records.filter(isPositive);
      // The detail page computes only compatibility and DNA. Unrated records remain in
      // persistence for shelf exclusions and reading-state controls.
      records =
        positives.length < 5
          ? []
          : records.filter(
              (record) =>
                isPositive(record) ||
                record.negativeReasons?.length ||
                record.droppedReasons?.length,
            );
    }
    return JSON.stringify([...new Set(records.map((record) => record.workId))].sort());
  }, [detail, userWorks]);
  const [state, setState] = useState<SelectionState>({
    key: "",
    selection: null,
    lastCatalog: null,
    error: false,
  });
  useEffect(() => {
    if (key === null) return;
    let active = true;
    const ids: string[] = JSON.parse(key);
    void loadCatalogSelection(runtimeManifest, ids).then(
      (selection) => {
        if (active) setState({ key, selection, lastCatalog: selection.catalog, error: false });
      },
      () => {
        if (active) setState((current) => ({ ...current, key, selection: null, error: true }));
      },
    );
    return () => {
      active = false;
    };
  }, [key]);
  const pending = state.key !== key;
  const error = !pending && state.error;
  const confirmed =
    state.lastCatalog && hasCatalogBackedProfile(userWorks, state.lastCatalog.works);
  const hasProfile =
    confirmed === true ? true : error || pending ? undefined : (confirmed ?? undefined);
  return (
    <Context
      value={{
        selection: pending ? null : state.selection,
        pending,
        error,
        profile: { hasProfile, error: error && !confirmed },
      }}
    >
      {children}
    </Context>
  );
}

export function PersonalCatalogProvider({
  children,
  pathname,
}: {
  children: ReactNode;
  pathname: string;
}) {
  if (pathname === "/taste" || (pathname.startsWith("/works/") && pathname !== "/works/external")) {
    return <PersonalWorkProvider detail={pathname !== "/taste"}>{children}</PersonalWorkProvider>;
  }
  if (pathname === "/" || pathname === "/share" || pathname === "/recommendations") {
    return <ProfileGuardProvider>{children}</ProfileGuardProvider>;
  }
  return <Context value={idle}>{children}</Context>;
}

export function RoutedPersonalCatalogProvider({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <PersonalCatalogProvider pathname={pathname.replace(/\/+$/u, "") || "/"}>
      {children}
    </PersonalCatalogProvider>
  );
}

export function usePersonalCatalog() {
  const state = useContext(Context);
  if (state === null) throw new Error("Personal Catalog provider is required");
  return state;
}
export function usePersonalProfile() {
  return usePersonalCatalog().profile;
}
export function PersonalTasteCatalogProvider({ children }: { children: ReactNode }) {
  const { selection, error } = usePersonalCatalog();
  if (error) return <CatalogFailure />;
  if (selection === null)
    return (
      <main className="taste-page taste-page--loading">
        <p aria-live="polite">{catalogStrings.loading}</p>
      </main>
    );
  return <CatalogProvider catalog={selection.catalog}>{children}</CatalogProvider>;
}
