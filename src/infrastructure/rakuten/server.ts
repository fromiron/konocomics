import "@tanstack/react-start/server-only";

import { z } from "zod";

import { rewriteRakutenImageUrl } from "./image";
import { rakutenBookItemSchema, type RakutenBookItem } from "./schema";

export const RAKUTEN_BOOKS_ENDPOINT =
  "https://openapi.rakuten.co.jp/services/api/BooksBook/Search/20170404";
export const RAKUTEN_TIMEOUT_MS = 5_000;
/** Rakuten admits about one request a second per application; a burst past it gets 429. */
export const RAKUTEN_PACED_INTERVAL_MS = 1_050;
const RAKUTEN_PACING_WINDOW_MS = 15_000;
const RAKUTEN_MAX_ATTEMPTS = 3;
const RAKUTEN_MAX_QUEUE_WAIT_MS = 30_000;
export const RAKUTEN_CDN_CACHE_CONTROL = "public, s-maxage=86400, stale-while-revalidate=604800";

export type RakutenCredentials = Readonly<{
  applicationId: string;
  accessKey: string;
  affiliateId?: string;
  allowedOrigin: string;
}>;

type RakutenEnvironment = Readonly<Record<string, string | undefined>>;

const credentialsSchema = z.strictObject({
  applicationId: z.string().trim().min(1),
  accessKey: z.string().trim().min(1),
  affiliateId: z.string().trim().min(1).optional(),
  allowedOrigin: z
    .string()
    .trim()
    .transform((value, context) => {
      try {
        const url = new URL(value);
        if (!/^https?:$/u.test(url.protocol) || url.origin !== value) throw new Error();
        return value;
      } catch {
        context.addIssue({ code: "custom", message: "Expected an HTTP origin without a path" });
        return z.NEVER;
      }
    }),
});

export type RakutenBooksQuery =
  | Readonly<{ kind: "search"; title: string }>
  | Readonly<{ kind: "popular" }>
  | Readonly<{ kind: "item"; isbn: string }>;

const optionalTextSchema = z.string().transform((value) => {
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
});

const optionalHttpsUrlSchema = z.string().transform((value, context) => {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:") {
      throw new Error("URL must use HTTPS");
    }
    return trimmed;
  } catch {
    context.addIssue({ code: "custom", message: "Expected a valid HTTPS URL" });
    return z.NEVER;
  }
});

const reviewAverageSchema = z.union([
  z.number(),
  z
    .string()
    .regex(/^\d+(?:\.\d+)?$/u)
    .transform(Number),
]);

const availabilitySchema = z.union([
  z.number(),
  z.string().regex(/^\d+$/u).transform(Number),
  z.literal("").transform(() => undefined),
]);

const upstreamRakutenBookSchema = z.object({
  title: z.string(),
  author: z.string(),
  publisherName: z.string(),
  isbn: z.string(),
  itemCaption: optionalTextSchema.optional(),
  salesDate: optionalTextSchema.optional(),
  itemPrice: z.number(),
  itemUrl: z.string(),
  affiliateUrl: optionalHttpsUrlSchema.optional(),
  largeImageUrl: optionalHttpsUrlSchema.optional(),
  chirayomiUrl: optionalHttpsUrlSchema.optional(),
  availability: availabilitySchema,
  reviewAverage: reviewAverageSchema,
  reviewCount: z.number(),
});

const upstreamRakutenItemsSchema = z.array(upstreamRakutenBookSchema);
const upstreamRakutenResponseSchema = z.union([
  z.object({ items: upstreamRakutenItemsSchema }),
  z.object({ Items: upstreamRakutenItemsSchema }).transform(({ Items }) => ({ items: Items })),
]);

const RAKUTEN_RESPONSE_ELEMENTS = [
  "title",
  "author",
  "publisherName",
  "isbn",
  "itemCaption",
  "salesDate",
  "itemPrice",
  "itemUrl",
  "affiliateUrl",
  "largeImageUrl",
  "chirayomiUrl",
  "availability",
  "reviewAverage",
  "reviewCount",
].join(",");

export function readRakutenCredentials(
  environment: RakutenEnvironment = process.env,
): RakutenCredentials | null {
  const affiliateId = environment.RAKUTEN_AFFILIATE_ID?.trim();
  const parsed = credentialsSchema.safeParse({
    applicationId: environment.RAKUTEN_APPLICATION_ID,
    accessKey: environment.RAKUTEN_ACCESS_KEY,
    affiliateId: affiliateId === "" ? undefined : affiliateId,
    allowedOrigin: environment.RAKUTEN_ALLOWED_ORIGIN,
  });
  return parsed.success ? parsed.data : null;
}

function buildRakutenUrl(query: RakutenBooksQuery, credentials: RakutenCredentials): URL {
  const url = new URL(RAKUTEN_BOOKS_ENDPOINT);
  url.searchParams.set("applicationId", credentials.applicationId);
  url.searchParams.set("format", "json");
  url.searchParams.set("formatVersion", "2");
  url.searchParams.set("elements", RAKUTEN_RESPONSE_ELEMENTS);
  url.searchParams.set("outOfStockFlag", "1");
  if (credentials.affiliateId !== undefined) {
    url.searchParams.set("affiliateId", credentials.affiliateId);
  }
  if (query.kind === "search") {
    url.searchParams.set("title", query.title);
  } else if (query.kind === "popular") {
    url.searchParams.set("size", "9");
    url.searchParams.set("sort", "sales");
    url.searchParams.set("hits", "30");
    url.searchParams.set("outOfStockFlag", "0");
  } else {
    url.searchParams.set("isbn", query.isbn);
  }
  return url;
}

function minimizeRakutenBook(value: z.infer<typeof upstreamRakutenBookSchema>): RakutenBookItem {
  return rakutenBookItemSchema.parse({
    title: value.title,
    author: value.author,
    publisherName: value.publisherName,
    isbn: value.isbn,
    itemCaption: value.itemCaption,
    salesDate: value.salesDate,
    itemPrice: value.itemPrice,
    itemUrl: value.itemUrl,
    affiliateUrl: value.affiliateUrl,
    imageUrl:
      value.largeImageUrl === undefined || isRakutenNoImage(value.largeImageUrl)
        ? undefined
        : rewriteRakutenImageUrl(value.largeImageUrl, 600),
    chirayomiUrl: value.chirayomiUrl,
    availability: value.availability,
    reviewAverage: value.reviewAverage,
    reviewCount: value.reviewCount,
  });
}

/**
 * Rakuten answers a book without a cover with its 「NO IMAGE」 picture. That is the absence of a
 * cover, not a cover: drop it so the client shows its own no-cover placeholder (audit [20]).
 */
function isRakutenNoImage(url: string) {
  try {
    return /\/noimage[^/]*$/iu.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

type UpstreamTurn = Readonly<{ priority: number; start(): void; cancel(): void }>;

const upstreamQueue: UpstreamTurn[] = [];
let upstreamTimer: ReturnType<typeof setTimeout> | undefined;
let nextUpstreamAt = 0;
let pacedUntil = 0;

function pumpUpstreamQueue() {
  if (upstreamTimer !== undefined || upstreamQueue.length === 0) return;
  upstreamTimer = setTimeout(
    () => {
      upstreamTimer = undefined;
      const turn = upstreamQueue.shift();
      if (turn !== undefined) {
        if (Date.now() < pacedUntil) nextUpstreamAt = Date.now() + RAKUTEN_PACED_INTERVAL_MS;
        turn.start();
      }
      pumpUpstreamQueue();
    },
    Math.max(0, nextUpstreamAt - Date.now()),
  );
}

/**
 * Waits for this instance's turn at the provider. Requests go straight through until the provider
 * answers 429; from then until the pacing window closes they leave one at a time, a little over a
 * second apart, user searches (lower priority number) ahead of cover lookups.
 */
function waitForUpstreamTurn(priority: number, signal: AbortSignal | undefined): Promise<void> {
  if (Date.now() >= pacedUntil && upstreamQueue.length === 0 && upstreamTimer === undefined) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(() => turn.cancel(), RAKUTEN_MAX_QUEUE_WAIT_MS);
    const abort = () => turn.cancel();
    const settle = () => {
      clearTimeout(deadline);
      signal?.removeEventListener("abort", abort);
    };
    const turn: UpstreamTurn = {
      priority,
      start: () => {
        settle();
        resolve();
      },
      cancel: () => {
        settle();
        const index = upstreamQueue.indexOf(turn);
        if (index !== -1) upstreamQueue.splice(index, 1);
        reject(new Error("Rakuten request left the queue"));
      },
    };
    const index = upstreamQueue.findIndex((queued) => queued.priority > priority);
    if (index === -1) upstreamQueue.push(turn);
    else upstreamQueue.splice(index, 0, turn);
    signal?.addEventListener("abort", abort, { once: true });
    pumpUpstreamQueue();
  });
}

function retryAfterMs(response: Response) {
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 5) * 1_000 : 1_000;
}

export async function fetchRakutenBooks(
  query: RakutenBooksQuery,
  credentials: RakutenCredentials,
  sourceRequest: Request,
): Promise<RakutenBookItem[]> {
  const userAgent = sourceRequest.headers.get("user-agent");
  // A user's search goes ahead of cover lookups; a retry goes ahead of first attempts.
  const basePriority = query.kind === "item" ? 2 : 0;
  for (let attempt = 1; ; attempt += 1) {
    await waitForUpstreamTurn(
      attempt === 1 ? basePriority : basePriority - 1,
      sourceRequest.signal,
    );
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), RAKUTEN_TIMEOUT_MS);
    try {
      const response = await fetch(buildRakutenUrl(query, credentials), {
        cache: "no-store",
        headers: {
          Accept: "application/json",
          accessKey: credentials.accessKey,
          Origin: credentials.allowedOrigin,
          Referer: `${credentials.allowedOrigin}/`,
          ...(userAgent === null ? {} : { "User-Agent": userAgent }),
        },
        signal: controller.signal,
      });
      if (response.status === 429 && attempt < RAKUTEN_MAX_ATTEMPTS) {
        const now = Date.now();
        pacedUntil = now + RAKUTEN_PACING_WINDOW_MS;
        nextUpstreamAt = Math.max(nextUpstreamAt, now + retryAfterMs(response));
        continue;
      }
      if (!response.ok) {
        throw new Error(`Rakuten responded with ${String(response.status)}`);
      }
      const payload: unknown = await response.json();
      return upstreamRakutenResponseSchema.parse(payload).items.map(minimizeRakutenBook);
    } finally {
      clearTimeout(timeout);
    }
  }
}
