import type { CatalogV1 } from "@/domain/catalog/types";
import type { RecommendationContext } from "@/domain/recommendation/types";
import {
  CATALOG_ASSET_CACHE,
  catalogNodeSchema,
  catalogNodeUrl,
  type CatalogManifest,
  type CatalogNode,
} from "./catalog-assets-schema";

const pending = new Map<string, Promise<CatalogNode>>();
const resolved = new Map<string, CatalogNode>();
const MEMORY_NODE_LIMIT = 32;
export async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function assetCache() {
  try {
    return typeof caches === "undefined" ? null : await caches.open(CATALOG_ASSET_CACHE);
  } catch {
    return null;
  }
}
export async function readCatalogNode(hash: string): Promise<CatalogNode> {
  const cached = resolved.get(hash);
  if (cached !== undefined) return cached;
  const existing = pending.get(hash);
  if (existing !== undefined) return existing;
  const request = (async () => {
    const url = catalogNodeUrl(hash);
    const cache = await assetCache();
    let response: Response | undefined;
    try {
      response = await cache?.match(url);
    } catch {
      /* Cache availability is optional. */
    }
    async function parse(value: Response) {
      if (!value.ok) throw new Error("Catalog asset request failed");
      const text = await value.text();
      if ((await sha256(text)) !== hash) throw new Error("Catalog asset digest mismatch");
      return catalogNodeSchema.parse(JSON.parse(text));
    }
    if (response !== undefined) {
      try {
        return await parse(response);
      } catch {
        try {
          await cache?.delete(url);
        } catch {
          /* Retry through the network. */
        }
      }
    }
    const fetched = await fetch(url, { cache: "no-cache" });
    const node = await parse(fetched.clone());
    try {
      await cache?.put(url, fetched);
    } catch {
      /* Quota/privacy settings cannot block loading. */
    }
    return node;
  })();
  pending.set(hash, request);
  try {
    const node = await request;
    resolved.set(hash, node);
    while (resolved.size > MEMORY_NODE_LIMIT) resolved.delete(resolved.keys().next().value!);
    return node;
  } finally {
    pending.delete(hash);
  }
}

export type CatalogSelection = { catalog: CatalogV1; context: RecommendationContext };
/** Resolve at most the five eligible positive records needed by the public and recommendation guards. */
export async function loadProfileWitnesses(
  manifest: CatalogManifest,
  positiveIds: readonly string[],
) {
  const ids = [...new Set(positiveIds)];
  if (ids.length < 5) return [];
  const directory = await readCatalogNode(manifest.eligibilityRoot);
  if (directory.kind !== "directory") throw new Error("Invalid eligibility directory");
  const witnesses: string[] = [];
  for (let offset = 0; offset < ids.length && witnesses.length < 5; offset += 5) {
    const matches = await Promise.all(
      ids.slice(offset, offset + 5).map(async (id) => {
        const prefix = (await sha256(id))[0]!;
        const hash = directory.children[prefix];
        if (hash === undefined) return undefined;
        const node = await readCatalogNode(hash);
        if (node.kind !== "eligibility") throw new Error("Invalid eligibility index");
        return node.workIds.includes(id) ? id : undefined;
      }),
    );
    for (const id of matches) if (id !== undefined && witnesses.length < 5) witnesses.push(id);
  }
  return witnesses;
}

/** A selection is complete only for the requested IDs; never use it for whole-catalog ranking. */
export async function loadCatalogSelection(
  manifest: CatalogManifest,
  workIds: readonly string[],
): Promise<CatalogSelection> {
  const leaves = new Map<string, Extract<CatalogNode, { kind: "leaf" }>>();
  // A large selection can outgrow the shared cache before all of its IDs have been visited.
  const visited = new Map<string, Promise<CatalogNode>>();
  const ids = [...new Set(workIds)];
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, ids.length) }, async () => {
      while (cursor < ids.length) {
        const id = ids[cursor++]!;
        const key = await sha256(id);
        let hash: string | undefined = manifest.root;
        let depth = 0;
        while (hash !== undefined) {
          let request = visited.get(hash);
          if (request === undefined) {
            request = readCatalogNode(hash);
            visited.set(hash, request);
          }
          const node: CatalogNode = await request;
          if (node.kind === "leaf") {
            leaves.set(hash, node);
            break;
          }
          if (node.kind !== "directory") throw new Error("Invalid personal Catalog node");
          if (depth >= 64) throw new Error("Invalid Catalog directory depth");
          hash = node.children[key[depth++]!];
        }
      }
    }),
  );
  return combineCatalogLeaves(manifest, [...leaves.values()], new Set(ids));
}
export function combineCatalogLeaves(
  manifest: CatalogManifest,
  leaves: readonly Extract<CatalogNode, { kind: "leaf" }>[],
  selected?: ReadonlySet<string>,
): CatalogSelection {
  const works = leaves
    .flatMap((leaf) => leaf.catalog.works)
    .filter((work) => selected === undefined || selected.has(work.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ids = new Set(works.map((work) => work.id));
  if (ids.size !== works.length || (selected === undefined && works.length !== manifest.workCount))
    throw new Error("Catalog tree identity mismatch");
  return {
    catalog: {
      schemaVersion: 1,
      catalogVersion: manifest.catalogVersion,
      factorDictionaryVersion: "v1",
      works,
      volumes: leaves
        .flatMap((leaf) => leaf.catalog.volumes)
        .filter((volume) => ids.has(volume.workId))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      representativeVolumeByWorkId: Object.fromEntries(
        leaves
          .flatMap((leaf) => Object.entries(leaf.catalog.representativeVolumeByWorkId))
          .filter(([id]) => ids.has(id)),
      ),
    },
    context: {
      constraintByWorkId: Object.fromEntries(
        leaves
          .flatMap((leaf) => Object.entries(leaf.context.constraintByWorkId))
          .filter(([id]) => ids.has(id)),
      ),
      marketSnapshot: {
        catalogVersion: manifest.catalogVersion,
        catalogAverageRating: manifest.catalogAverageRating,
        byWorkId: Object.fromEntries(
          leaves
            .flatMap((leaf) => Object.entries(leaf.context.marketSnapshot.byWorkId))
            .filter(([id]) => ids.has(id)),
        ),
      },
    },
  };
}
/** Used by the Worker: every leaf must succeed before the full candidate pool is available. */
export async function loadCompleteCatalog(manifest: CatalogManifest): Promise<CatalogSelection> {
  const leaves: Extract<CatalogNode, { kind: "leaf" }>[] = [];
  const queue = [manifest.recommendationRoot];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const batch = queue.splice(0, 4);
    const nodes = await Promise.all(
      batch.map(async (hash) => {
        if (seen.has(hash)) throw new Error("Duplicate Catalog tree node");
        seen.add(hash);
        return readCatalogNode(hash);
      }),
    );
    for (const node of nodes) {
      if (node.kind === "leaf") leaves.push(node);
      else if (node.kind === "directory") queue.push(...Object.values(node.children));
      else throw new Error("Invalid recommendation Catalog node");
    }
  }
  return combineCatalogLeaves(manifest, leaves);
}
