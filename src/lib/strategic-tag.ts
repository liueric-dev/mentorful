/**
 * The strategic tag on a conversation log (requirement V2).
 *
 * Required before a log is saved or submitted. It defaults to the pairing's own
 * tag if it has one, otherwise to the cycle's strategic priority (decided Dec
 * 2026: the cycle's priority, never the school's). A pairing's tag itself
 * defaults to the cycle's priority, so either way the chain ends there. The
 * teacher can edit it.
 *
 * Pure helpers only: no imports, so `npm test` can load it directly.
 */

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The tag the journal shows on a log (V15): trimmed, or null when there is none. */
export function journalTag(value: unknown): string | null {
  return clean(value) || null;
}

/** The tag the log form starts with: the pairing's tag, else the cycle's priority, else empty. */
export function defaultStrategicTag(pairingTag: unknown, cyclePriority: unknown): string {
  return clean(pairingTag) || clean(cyclePriority);
}

export const TAG_REQUIRED =
  "Add a strategic tag. It starts as this cycle's priority; change it if the conversation was about something else.";

/** The tag a new log stores: the form's value, trimmed, or an error when it is empty. */
export function tagFromForm(value: unknown): { ok: true; tag: string } | { ok: false; error: string } {
  const tag = clean(value);
  return tag ? { ok: true, tag } : { ok: false, error: TAG_REQUIRED };
}

/**
 * Why a draft can't be submitted yet, or null if it can. Drafts saved before
 * the tag was required may have none; the author fixes them by editing the
 * draft (V14), so the message says to do that.
 */
export function submitBlocker(log: { domain?: unknown; strategic_tag?: unknown }): string | null {
  const missing = [!clean(log.domain) && "domain", !clean(log.strategic_tag) && "strategic tag"].filter(Boolean);
  if (missing.length === 0) return null;
  return `This draft has no ${missing.join(" or ")}, so it can't be submitted yet. Edit the draft and add ${missing.length > 1 ? "them" : "it"}, then submit.`;
}
