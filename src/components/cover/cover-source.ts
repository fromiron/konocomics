/** A provider lookup for a cover that has not produced a URL yet, or could not. */
export type CoverLookup = Readonly<{ lookup: "pending" | "failed" }>;

export const COVER_LOOKUP_PENDING: CoverLookup = Object.freeze({ lookup: "pending" });
export const COVER_LOOKUP_FAILED: CoverLookup = Object.freeze({ lookup: "failed" });

/**
 * What a slot knows about its cover: a URL, `null` when the work has no cover, or a lookup that is
 * still running or failed. Absent (`undefined`) still means the work has no cover source at all.
 */
export type CoverSource = string | null | CoverLookup;

/** The URL a source carries, or `null` while it has none (absent, pending or failed). */
export function coverUrlOf(source: CoverSource | undefined): string | null {
  return typeof source === "string" ? source : null;
}

/** The lookup state a source carries, or `null` when it is a settled URL or no cover. */
export function coverLookupOf(source: CoverSource | undefined): CoverLookup["lookup"] | null {
  return typeof source === "object" && source !== null ? source.lookup : null;
}
