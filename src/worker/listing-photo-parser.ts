import type { ListingPhotoCandidate } from "../shared/types";
import { assertSafeUrlSync, sanitizeUrlForDisplay } from "./network-guard";

interface CandidateDraft {
  url: string;
  alt: string | null;
  width: number | null;
  height: number | null;
}

export interface ListingPhotoParserResult {
  candidates: ListingPhotoCandidate[];
  warnings: string[];
}

const namedEntities: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  "#39": "'",
  lt: "<",
  gt: ">",
  nbsp: " ",
};

function decodeHtml(value: string): string {
  return value.replace(
    /&(#x[\da-f]+|#\d+|amp|quot|apos|#39|lt|gt|nbsp);/gi,
    (entity, code: string) => {
      const lower = code.toLowerCase();
      if (lower.startsWith("#x") || lower.startsWith("#")) {
        const radix = lower.startsWith("#x") ? 16 : 10;
        const number = Number.parseInt(
          lower.slice(radix === 16 ? 2 : 1),
          radix,
        );
        if (Number.isFinite(number) && number >= 0 && number <= 0x10ffff) {
          return String.fromCodePoint(number);
        }
        return entity;
      }
      return namedEntities[lower] ?? entity;
    },
  );
}

function cleanText(value: string | undefined, maxLength = 500): string {
  return decodeHtml(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function attributes(value: string): Record<string, string> {
  const result: Record<string, string> = {};
  const pattern = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const match of value.matchAll(pattern)) {
    const key = match[1]?.toLowerCase();
    if (!key) continue;
    result[key] = cleanText(match[2] ?? match[3] ?? match[4] ?? "", 2_000);
  }
  return result;
}

function dimension(value: string | undefined): number | null {
  if (!value || !/^\d{1,5}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed > 0 ? parsed : null;
}

function rejectedPath(url: URL, alt: string | null): boolean {
  const path = url.pathname.toLowerCase();
  if (/\.(?:svg|html?|php|asp|aspx|jsp)$/.test(path)) return true;
  if (
    /(?:^|[/_.-])(?:logo|icon|sprite|pixel|tracker|tracking|analytics)(?:[/_.-]|$)/.test(
      path,
    )
  ) {
    return true;
  }
  return /^(?:logo|icon|icône|tracker|pixel)\b/i.test(alt ?? "");
}

function srcset(value: string | undefined): Array<{
  url: string;
  width: number | null;
}> {
  if (!value) return [];
  return value.split(",").flatMap((part) => {
    const [url, descriptor] = part.trim().split(/\s+/);
    if (!url) return [];
    const width = descriptor?.endsWith("w")
      ? dimension(descriptor.slice(0, -1))
      : null;
    return [{ url, width }];
  });
}

export function parseListingPhotos(
  html: string,
  pageUrl: string,
  blockedDomains: ReadonlySet<string> = new Set(),
  maxUrls = 20,
): ListingPhotoParserResult {
  const drafts: CandidateDraft[] = [];
  const warnings: string[] = [];
  let rejected = 0;
  let invalidJson = 0;
  const add = (
    raw: string | undefined,
    alt: string | null = null,
    width: number | null = null,
    height: number | null = null,
  ) => {
    if (!raw) return;
    try {
      const url = assertSafeUrlSync(raw, pageUrl, blockedDomains);
      url.hash = "";
      for (const key of [...url.searchParams.keys()]) {
        if (/^(?:utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
      }
      const normalizedAlt = cleanText(alt ?? "") || null;
      if (rejectedPath(url, normalizedAlt)) {
        rejected += 1;
        return;
      }
      if (
        (width !== null && width <= 32) ||
        (height !== null && height <= 32)
      ) {
        rejected += 1;
        return;
      }
      drafts.push({
        url: url.toString(),
        alt: normalizedAlt,
        width,
        height,
      });
    } catch {
      rejected += 1;
    }
  };

  const tags = [...html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)];
  const meta = tags
    .filter((tag) => tag[1]?.toLowerCase() === "meta")
    .map((tag) => attributes(tag[2] ?? ""));
  const metaWidth = dimension(
    meta.find((item) => item.property === "og:image:width")?.content,
  );
  const metaHeight = dimension(
    meta.find((item) => item.property === "og:image:height")?.content,
  );
  for (const item of meta) {
    const key = (item.property ?? item.name ?? "").toLowerCase();
    if (
      [
        "og:image",
        "og:image:url",
        "og:image:secure_url",
        "twitter:image",
      ].includes(key)
    ) {
      const alt =
        meta.find((candidate) => candidate.property === "og:image:alt")
          ?.content ?? null;
      add(item.content, alt, metaWidth, metaHeight);
    }
  }

  for (const match of html.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,
  )) {
    const type = attributes(match[1] ?? "").type?.toLowerCase();
    if (type !== "application/ld+json") continue;
    try {
      const data = JSON.parse(match[2] ?? "") as unknown;
      const walk = (
        value: unknown,
        imageContext: boolean,
        alt: string | null,
        width: number | null,
        height: number | null,
      ) => {
        if (typeof value === "string") {
          if (imageContext) add(value, alt, width, height);
          return;
        }
        if (Array.isArray(value)) {
          for (const item of value)
            walk(item, imageContext, alt, width, height);
          return;
        }
        if (!value || typeof value !== "object") return;
        const record = value as Record<string, unknown>;
        const typeValue = record["@type"];
        const types = Array.isArray(typeValue) ? typeValue : [typeValue];
        const isImage =
          imageContext ||
          types.some(
            (item) =>
              typeof item === "string" &&
              ["ImageObject", "Photograph"].includes(item),
          );
        const nextAlt =
          typeof record.caption === "string"
            ? record.caption
            : typeof record.name === "string"
              ? record.name
              : alt;
        const nextWidth =
          typeof record.width === "number"
            ? record.width
            : typeof record.width === "string"
              ? dimension(record.width)
              : width;
        const nextHeight =
          typeof record.height === "number"
            ? record.height
            : typeof record.height === "string"
              ? dimension(record.height)
              : height;
        for (const [key, child] of Object.entries(record)) {
          if (["image", "thumbnailUrl", "contentUrl"].includes(key)) {
            walk(child, true, nextAlt, nextWidth, nextHeight);
          } else if (isImage && key === "url") {
            walk(child, true, nextAlt, nextWidth, nextHeight);
          } else if (
            [
              "@graph",
              "mainEntity",
              "itemListElement",
              "subjectOf",
              "associatedMedia",
            ].includes(key)
          ) {
            walk(child, false, nextAlt, nextWidth, nextHeight);
          }
        }
      };
      walk(data, false, null, null, null);
    } catch {
      invalidJson += 1;
    }
  }

  for (const tag of tags) {
    const name = tag[1]?.toLowerCase();
    const attrs = attributes(tag[2] ?? "");
    const alt = cleanText(attrs.alt ?? attrs.title ?? "") || null;
    const width = dimension(attrs.width);
    const height = dimension(attrs.height);
    if (name === "img") {
      for (const key of [
        "src",
        "data-src",
        "data-lazy-src",
        "data-original",
        "data-url",
      ]) {
        add(attrs[key], alt, width, height);
      }
      for (const key of ["srcset", "data-srcset"]) {
        for (const candidate of srcset(attrs[key])) {
          add(candidate.url, alt, candidate.width ?? width, height);
        }
      }
    }
    for (const key of ["data-image", "data-full", "data-large"]) {
      add(attrs[key], alt, width, height);
    }
    if (name === "a") {
      const gallery =
        attrs["data-lightbox"] !== undefined ||
        attrs["data-gallery"] !== undefined ||
        /gallery|lightbox/i.test(attrs.rel ?? "") ||
        /\.(?:jpe?g|png|webp|avif)(?:$|\?)/i.test(attrs.href ?? "");
      if (gallery) add(attrs.href, alt, width, height);
    }
  }

  const unique = new Map<string, CandidateDraft>();
  for (const draft of drafts) {
    const current = unique.get(draft.url);
    if (!current) {
      unique.set(draft.url, draft);
      continue;
    }
    unique.set(draft.url, {
      url: draft.url,
      alt: current.alt ?? draft.alt,
      width: Math.max(current.width ?? 0, draft.width ?? 0) || null,
      height: Math.max(current.height ?? 0, draft.height ?? 0) || null,
    });
  }
  if (rejected > 0) {
    warnings.push(
      `${rejected} URL(s) candidate(s) ignorée(s) par les filtres de sécurité ou de pertinence.`,
    );
  }
  if (invalidJson > 0) {
    warnings.push(`${invalidJson} bloc(s) JSON-LD invalide(s) ignoré(s).`);
  }
  const page = sanitizeUrlForDisplay(pageUrl);
  return {
    candidates: [...unique.values()]
      .slice(0, maxUrls)
      .map((draft, position) => ({
        url: draft.url,
        page_url: page,
        alt: draft.alt,
        position,
        width: draft.width,
        height: draft.height,
      })),
    warnings,
  };
}
