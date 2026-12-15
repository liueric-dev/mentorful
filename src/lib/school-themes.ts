/**
 * Themes on the teacher dashboard (requirement T2, task 41): what `school_themes()` (script 042) returns, checked
 * and turned into what the card shows. Pure, so `npm test` covers it.
 *
 * Fixed labels only, never free text: the 16 preset strength tags (TAG_TO_DOMAIN) and the five concern domains,
 * each with how many of the cycle's submitted records carry it, null under 5 (P1). Anything else in the answer
 * (an unknown tag or domain, a count of 1 to 4) means something is wrong, so nothing is shown rather than it.
 */

import { CONCERN_DOMAINS, DOMAIN_LABEL, TAG_TO_DOMAIN, type ConcernDomain } from "./domains.ts";

export type ThemeCount = { tag: string; count: number | null };
export type DomainCount = { domain: ConcernDomain; count: number | null };

export type SchoolThemes =
  | { submitted: null }
  | { submitted: number; strengths: ThemeCount[]; domains: DomainCount[] };

/** How many strengths with a count the card lists. */
export const THEMES_SHOWN = 6;

/** How many strengths the dashboard card shows before "+N more" (2026-12-15, to keep the sidebar short). */
export const STRENGTHS_FIRST = 3;

/** The strengths shown at once, and the rest behind "+N more" (none when there are no more than `first`). */
export function splitStrengths<T>(strengths: T[], first: number = STRENGTHS_FIRST): { first: T[]; more: T[] } {
  return { first: strengths.slice(0, first), more: strengths.slice(first) };
}

const isShownCount = (v: unknown): v is number | null =>
  v === null || (typeof v === "number" && Number.isInteger(v) && v >= 5);

/** The function's answer, or null for null, an error and anything malformed. */
export function parseSchoolThemes(data: unknown): SchoolThemes | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;

  if (d.submitted === null) {
    return d.strengths === null && d.domains === null ? { submitted: null } : null;
  }
  if (typeof d.submitted !== "number" || !isShownCount(d.submitted)) return null;
  if (!Array.isArray(d.strengths) || !Array.isArray(d.domains)) return null;

  const strengths: ThemeCount[] = [];
  const seenTags = new Set<string>();
  for (const entry of d.strengths) {
    if (!entry || typeof entry !== "object") return null;
    const { tag, count } = entry as { tag?: unknown; count?: unknown };
    if (typeof tag !== "string" || !Object.hasOwn(TAG_TO_DOMAIN, tag) || seenTags.has(tag)) return null;
    if (!isShownCount(count)) return null;
    seenTags.add(tag);
    strengths.push({ tag, count });
  }

  const domains: DomainCount[] = [];
  const seenDomains = new Set<string>();
  for (const entry of d.domains) {
    if (!entry || typeof entry !== "object") return null;
    const { domain, count } = entry as { domain?: unknown; count?: unknown };
    if (!(CONCERN_DOMAINS as readonly unknown[]).includes(domain) || seenDomains.has(domain as string)) return null;
    if (!isShownCount(count)) return null;
    seenDomains.add(domain as string);
    domains.push({ domain: domain as ConcernDomain, count });
  }

  return { submitted: d.submitted, strengths, domains };
}

export type ThemesView =
  | { kind: "few" }
  | {
      kind: "themes";
      submitted: number;
      /** Up to THEMES_SHOWN strengths with a count, in the function's order (count, then name). */
      strengths: { label: string; count: number }[];
      /** The line under them, or null when no other preset is left. */
      otherLine: string | null;
      domains: { label: string; text: string }[];
    };

export const HIDDEN_COUNT = "fewer than 5";

/**
 * What the card shows. The line under the strengths reads "fewer than 5 records each" when every other preset's
 * count is hidden. When the limit cut a preset that has a count, that would be untrue, so it reads "no more than N
 * records each", N being the smallest count listed (true even with a tie, and it says nothing about hidden ones).
 */
export function themesView(themes: SchoolThemes, limit: number = THEMES_SHOWN): ThemesView {
  if (themes.submitted === null) return { kind: "few" };

  const counted = themes.strengths.filter((s): s is { tag: string; count: number } => s.count !== null);
  const listed = counted.slice(0, limit);
  const rest = themes.strengths.length - listed.length;
  const cutCounted = counted.length > listed.length;

  let otherLine: string | null = null;
  if (rest > 0) {
    const prefix = listed.length > 0 ? "Other preset strengths" : "Preset strengths";
    otherLine = cutCounted
      ? `${prefix}: no more than ${Math.min(...listed.map((s) => s.count))} records each`
      : `${prefix}: ${HIDDEN_COUNT} records each`;
  }

  return {
    kind: "themes",
    submitted: themes.submitted,
    strengths: listed.map((s) => ({ label: s.tag, count: s.count })),
    otherLine,
    domains: themes.domains.map((d) => ({
      label: DOMAIN_LABEL[d.domain] ?? d.domain,
      text: d.count === null ? HIDDEN_COUNT : String(d.count),
    })),
  };
}
