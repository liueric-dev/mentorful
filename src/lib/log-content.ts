/**
 * What a conversation log's form may write, checked the same way for a new log (createLog) and an edited
 * draft (updateDraft), and who may act on a draft. Requirements V3, V4, V11, V13.
 *
 * Pure helpers only (the two imports are pure too), so `npm test` can load it directly.
 */

import { CONCERN_DOMAINS, type ConcernDomain } from "./domains.ts";
import { tagFromForm } from "./strategic-tag.ts";

export const DOMAIN_REQUIRED = "Choose a domain for this conversation.";
export const CONTENT_REQUIRED = "Add at least what you're working toward or what you noticed.";

function isConcernDomain(value: unknown): value is ConcernDomain {
  return typeof value === "string" && (CONCERN_DOMAINS as readonly string[]).includes(value);
}

/**
 * The domain a log stores (V11). An empty form value falls back to the pairing's domain; a value that is
 * not one of CONCERN_DOMAINS is refused rather than replaced. Never an empty domain.
 */
export function domainFromForm(
  value: unknown,
  pairingDomain: unknown
): { ok: true; domain: ConcernDomain } | { ok: false; error: string } {
  const given = typeof value === "string" ? value.trim() : "";
  const domain = given || pairingDomain;
  return isConcernDomain(domain) ? { ok: true, domain } : { ok: false, error: DOMAIN_REQUIRED };
}

/**
 * Strength tags on a log (V3). The same limits as conversation_logs_strength_tags_check in
 * scripts/034_log_strength_tags.sql: keep the numbers in step. Length is counted in characters (code
 * points), as Postgres counts them, not UTF-16 units.
 */
export const MAX_STRENGTH_TAGS = 12;
export const MAX_STRENGTH_TAG_LENGTH = 40;
export const TOO_MANY_TAGS = `Choose at most ${MAX_STRENGTH_TAGS} strength tags.`;
export const TAGS_UNREADABLE = "Couldn't read the strength tags. Try choosing them again.";

export function tagTooLong(tag: string): string {
  return `Keep each strength tag to ${MAX_STRENGTH_TAG_LENGTH} characters or fewer ("${tag}" is longer).`;
}

/**
 * The strength tags a log stores, from the form's one field (a JSON array of strings). Trimmed, empties
 * and case-insensitive duplicates dropped (the first spelling is kept), then checked against the limits.
 * Nothing left is null, never an empty array.
 */
export function parseStrengthTags(raw: unknown): { ok: true; tags: string[] | null } | { ok: false; error: string } {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { ok: true, tags: null };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: TAGS_UNREADABLE };
  }
  if (!Array.isArray(parsed) || parsed.some((t) => typeof t !== "string")) {
    return { ok: false, error: TAGS_UNREADABLE };
  }

  const seen = new Set<string>();
  const tags: string[] = [];
  for (const t of parsed as string[]) {
    const tag = t.trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }

  if (tags.length > MAX_STRENGTH_TAGS) return { ok: false, error: TOO_MANY_TAGS };
  const long = tags.find((t) => [...t].length > MAX_STRENGTH_TAG_LENGTH);
  if (long) return { ok: false, error: tagTooLong(long) };
  return { ok: true, tags: tags.length ? tags : null };
}

/** A stored strength_tags value as a list to show: its strings, or nothing. */
export function tagsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((t): t is string => typeof t === "string" && t.trim() !== "") : [];
}

export type LogContent = {
  domain: ConcernDomain;
  strategic_tag: string;
  vision: string | null;
  strength_noted: string | null;
  more_frequently: string | null;
  less_frequently: string | null;
  resources: string | null;
  strength_tags: string[] | null;
};

/**
 * The columns a log form writes, validated: at least the vision or what was noticed, a domain (V11), and
 * a strategic tag (V2), and optional strength tags (V3). Text fields are trimmed and stored as null when
 * empty.
 */
export function logContentFromForm(
  form: { get(name: string): unknown },
  pairingDomain: unknown
): { ok: true; values: LogContent } | { ok: false; error: string } {
  const text = (k: string) => {
    const v = form.get(k);
    const s = typeof v === "string" ? v.trim() : "";
    return s.length ? s : null;
  };

  const vision = text("vision");
  const strength = text("strength_noted");
  if (!vision && !strength) return { ok: false, error: CONTENT_REQUIRED };

  const domain = domainFromForm(form.get("domain"), pairingDomain);
  if (!domain.ok) return domain;

  const tag = tagFromForm(form.get("strategic_tag"));
  if (!tag.ok) return tag;

  const strengthTags = parseStrengthTags(form.get("strength_tags"));
  if (!strengthTags.ok) return strengthTags;

  return {
    ok: true,
    values: {
      domain: domain.domain,
      strategic_tag: tag.tag,
      vision,
      strength_noted: strength,
      more_frequently: text("more_frequently"),
      less_frequently: text("less_frequently"),
      resources: text("resources"),
      strength_tags: strengthTags.tags,
    },
  };
}

/**
 * What the reader may do with a log (V4, V13): edit and submit their own draft; only read a draft their
 * partner wrote; only read a submitted log.
 */
export function draftRole(
  log: { status?: unknown; logged_by?: unknown },
  meId: string
): "editable" | "partner-draft" | "submitted" {
  if (log.status !== "draft") return "submitted";
  return log.logged_by === meId ? "editable" : "partner-draft";
}
