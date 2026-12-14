/**
 * What a conversation log's form may write, checked the same way for a new log (createLog) and an edited
 * draft (updateDraft), and who may act on a draft. Requirements V4, V11, V13.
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

export type LogContent = {
  domain: ConcernDomain;
  strategic_tag: string;
  vision: string | null;
  strength_noted: string | null;
  more_frequently: string | null;
  less_frequently: string | null;
  resources: string | null;
};

/**
 * The columns a log form writes, validated: at least the vision or what was noticed, a domain (V11), and
 * a strategic tag (V2). Text fields are trimmed and stored as null when empty.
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
