"use client";

import type { ReactNode } from "react";

import catalogJson from "@/data/generated/catalog-v1.json";
import type { CatalogV1 } from "@/domain/catalog/types";

import { catalogMatchesIdentity } from "./catalog-identity";
import { CatalogFailure, CatalogProvider, useCatalogIdentity } from "./catalog-provider";
import { setValidatedSessionCatalog } from "./validated-catalog-cache";

// Part of the build, not an external input: the build parses this file with `catalogV1Schema`
// (vite.config.ts) and a unit test keeps that parse a no-op, so the browser does not validate it
// again.
const bundledCatalog = catalogJson as unknown as CatalogV1;
if (typeof window !== "undefined") {
  setValidatedSessionCatalog(bundledCatalog);
}

type BundledCatalogProviderProps = Readonly<{
  children: ReactNode;
}>;

export function BundledCatalogProvider({ children }: BundledCatalogProviderProps) {
  const identity = useCatalogIdentity();
  if (!catalogMatchesIdentity(bundledCatalog, identity)) {
    return <CatalogFailure />;
  }

  return <CatalogProvider catalog={bundledCatalog}>{children}</CatalogProvider>;
}
