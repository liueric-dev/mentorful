import { DOMAIN_LABEL } from "@/lib/domains";
import { draftRole, tagsOf } from "@/lib/log-content";
import { journalTag } from "@/lib/strategic-tag";
import { formatClock, hasTimes, timesOf, type ActivityTimes } from "@/lib/activity-time";
import { showCycleDate } from "@/lib/cycles";
import { createClient } from "@/lib/supabase/server";
import EditableDraft from "./EditableDraft";

export type JournalLog = {
  id: string;
  pairing_id: string | null;
  domain: string | null;
  strategic_tag: string | null;
  vision: string | null;
  strength_noted: string | null;
  more_frequently: string | null;
  less_frequently: string | null;
  resources: string | null;
  status: string;
  submitted_at: string | null;
  created_at: string;
  host_id: string | null;
  visitor_id: string | null;
  logged_by: string | null;
  strength_tags: unknown;
};

/** "Oct 16, 2025, 9:35 AM – 10:15 AM" for one part of a record's times. */
function timesLine(date: string | null, start: string | null, end: string | null): string | null {
  if (!date) return null;
  return `${showCycleDate(date) ?? date}, ${formatClock(start)} – ${formatClock(end)}`;
}

/**
 * The conversation journal's entries (a server component). Both people in a
 * conversation read it; only the author of a draft gets Edit and Submit (V4,
 * V13). The partner sees who it is waiting on, read-only.
 *
 * It reads the entries' visit and debrief times itself (H1, script 043), on
 * the session client: 043's policy lets the reader see the times of exactly
 * the records they can read. A failed read shows no times.
 */
export default async function ConversationJournal({
  logs,
  meId,
  names,
  pairDomains,
}: {
  logs: JournalLog[];
  meId: string;
  /** Display names of the reader's co-mentors, by profile id. */
  names: Map<string, string>;
  /** The domain of each of the reader's pairings, the fallback for a draft with none. */
  pairDomains: Map<string, string | null>;
}) {
  if (logs.length === 0) return <p className="tch-empty">Nothing logged yet.</p>;

  const supabase = await createClient();
  const { data: timeRows } = await supabase
    .from("activity_times")
    .select("log_id, visit_date, visit_start, visit_end, debrief_date, debrief_start, debrief_end")
    .in(
      "log_id",
      logs.map((l) => l.id)
    );
  const timesByLog = new Map<string, ActivityTimes>();
  for (const row of timeRows ?? []) {
    const t = timesOf(row);
    if (t && hasTimes(t)) timesByLog.set(String((row as { log_id: unknown }).log_id), t);
  }

  return (
    <ol className="tch-logs">
      {logs.map((l) => {
        const otherId = l.host_id === meId ? l.visitor_id : l.host_id;
        const other = otherId ? names.get(otherId) : undefined;
        const iHost = l.host_id === meId;
        const when = l.submitted_at ?? l.created_at;
        const role = draftRole(l, meId);
        const strengthTags = tagsOf(l.strength_tags);
        const strategicTag = journalTag(l.strategic_tag);
        const times = timesByLog.get(l.id) ?? null;
        const visitLine = times ? timesLine(times.visit_date, times.visit_start, times.visit_end) : null;
        const debriefLine = times ? timesLine(times.debrief_date, times.debrief_start, times.debrief_end) : null;

        const fields = (
          <dl className="tch-fields">
            {l.vision ? (
              <>
                <dt>Working toward</dt>
                <dd>{l.vision}</dd>
              </>
            ) : null}
            {l.strength_noted ? (
              <>
                <dt>Noticed working</dt>
                <dd>{l.strength_noted}</dd>
              </>
            ) : null}
            {l.more_frequently ? (
              <>
                <dt>More of</dt>
                <dd>{l.more_frequently}</dd>
              </>
            ) : null}
            {l.less_frequently ? (
              <>
                <dt>Less of</dt>
                <dd>{l.less_frequently}</dd>
              </>
            ) : null}
            {l.resources ? (
              <>
                <dt>Swapping</dt>
                <dd>{l.resources}</dd>
              </>
            ) : null}
            {visitLine ? (
              <>
                <dt>Visit</dt>
                <dd>{visitLine}</dd>
              </>
            ) : null}
            {debriefLine ? (
              <>
                <dt>Debrief</dt>
                <dd>{debriefLine}</dd>
              </>
            ) : null}
            {strengthTags.length > 0 ? (
              <>
                <dt>Strengths</dt>
                <dd>
                  <ul className="tch-chips">
                    {strengthTags.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </dd>
              </>
            ) : null}
          </dl>
        );

        return (
          <li key={l.id} className="tch-entry">
            <div className="tch-entry-head">
              {l.domain ? <span className="tch-chip">{DOMAIN_LABEL[l.domain] ?? l.domain}</span> : null}
              {strategicTag ? (
                <span className="tch-chip tch-chip-tag">
                  <span className="tch-chip-key">Strategic tag</span> {strategicTag}
                </span>
              ) : null}
              <span className="tch-entry-who">
                {iHost ? "They observed you" : "You observed them"}
                {other ? ` · ${other}` : ""}
              </span>
              <span className="mono tch-entry-when">
                {l.status === "draft"
                  ? "Draft"
                  : new Date(when).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
              </span>
            </div>

            {role === "editable" ? (
              <EditableDraft
                logId={l.id}
                domain={l.domain ?? (l.pairing_id ? pairDomains.get(l.pairing_id) : null) ?? ""}
                strategicTag={l.strategic_tag ?? ""}
                text={{
                  vision: l.vision,
                  strength_noted: l.strength_noted,
                  more_frequently: l.more_frequently,
                  less_frequently: l.less_frequently,
                  resources: l.resources,
                }}
                strengthTags={strengthTags}
                times={times}
              >
                {fields}
              </EditableDraft>
            ) : (
              fields
            )}

            {role === "partner-draft" ? (
              <p className="tch-draft-note">
                Draft by {(l.logged_by && names.get(l.logged_by)) || "your co-mentor"}, not submitted yet.
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
