import type { Plugin } from "vite";
import type { CatalogV1 } from "../../src/domain/catalog/types";
import type { RecommendationContext } from "../../src/domain/recommendation/types";
import { buildRuntimeAssets } from "./runtime-assets";
import { createWorkDetailBuilder } from "./work-detail-assets";
import { detailAssetPath } from "../../src/features/work-detail/detail-asset";

/** Transport assets belong to the app build, not to Catalog authoring authority. */
export function runtimeCatalogAssets(catalog: CatalogV1, context: RecommendationContext): Plugin {
  const runtime = buildRuntimeAssets(catalog, context);
  const buildDetail = createWorkDetailBuilder(catalog, context);
  const detailPrefix = "/" + detailAssetPath(catalog.catalogVersion, "").replace(/\.json$/, "");
  const virtualId = "virtual:catalog-runtime";
  const resolvedId = "\0" + virtualId;
  return {
    name: "runtime-catalog-assets",
    resolveId(id) {
      if (id === virtualId) return resolvedId;
    },
    load(id) {
      if (id === resolvedId) return "export default " + JSON.stringify(runtime.manifest) + ";";
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split("?")[0] ?? "";
        if (
          path.startsWith(detailPrefix) &&
          (request.method === "GET" || request.method === "HEAD")
        ) {
          const name = /^([a-z0-9-]+)(\.contrast)?\.json$/.exec(path.slice(detailPrefix.length));
          const built = name && buildDetail(name[1]!);
          if (built === null || (name?.[2] && !built.detail.hasMoreContrast)) {
            response.statusCode = 404;
            response.end();
          } else {
            response.setHeader("Content-Type", "application/json; charset=utf-8");
            response.end(
              request.method === "HEAD"
                ? undefined
                : JSON.stringify(name?.[2] ? built.remainingIds : built.detail),
            );
          }
          return;
        }
        const match = /^\/catalog\/nodes\/([a-f0-9]{64})\.json$/.exec(
          request.url?.split("?")[0] ?? "",
        );
        if (match === null || (request.method !== "GET" && request.method !== "HEAD"))
          return next();
        const bytes = runtime.assets.get(match[1]!);
        if (bytes === undefined) {
          response.statusCode = 404;
          response.end();
          return;
        }
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        response.end(request.method === "HEAD" ? undefined : bytes);
      });
    },
    generateBundle() {
      if (this.environment.name === "client") {
        for (const work of catalog.works) {
          const { detail, remainingIds } = buildDetail(work.id)!;
          this.emitFile({
            type: "asset",
            fileName: detailAssetPath(catalog.catalogVersion, work.id),
            source: JSON.stringify(detail),
          });
          if (remainingIds.length > 0)
            this.emitFile({
              type: "asset",
              fileName: detailAssetPath(catalog.catalogVersion, work.id, true),
              source: JSON.stringify(remainingIds),
            });
        }
      }
      for (const [hash, source] of runtime.assets)
        this.emitFile({ type: "asset", fileName: "catalog/nodes/" + hash + ".json", source });
    },
  };
}
