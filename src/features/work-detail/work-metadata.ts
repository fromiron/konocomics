import { catalogIdSchema } from "@/domain/catalog/schema";
import { runtimeManifest } from "@/features/catalog/runtime-manifest";
import { detailAssetPath, workDetailSchema, type WorkDetailAsset } from "./detail-asset";

export async function loadWorkDetail(workId: string): Promise<WorkDetailAsset | null> {
  if (!catalogIdSchema.safeParse(workId).success) return null;
  if (import.meta.env.SSR && import.meta.env.DEV) {
    const { buildWorkDetail } = await import("./work-detail-builder.server");
    return buildWorkDetail(workId)?.detail ?? null;
  }
  const version = runtimeManifest.catalogVersion;
  const path = detailAssetPath(version, workId);
  const response = import.meta.env.SSR
    ? await (await import("./read-detail.server")).readBuiltDetail(path)
    : await fetch("/" + path);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Work detail request failed");
  const detail = workDetailSchema.parse(await response.json());
  if (detail.catalogVersion !== version || detail.work.id !== workId)
    throw new Error("Work detail identity mismatch");
  return detail;
}
