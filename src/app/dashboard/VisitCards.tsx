import Link from "next/link";
import { DOMAIN_LABEL, ARCHETYPE_LABEL, domainsForTags, type ConcernDomain } from "@/lib/domains";
import { NO_ACTIVE_CYCLE, cycleEndedMessage } from "@/lib/pairings";
import {
  EITHER_CAN_LOG,
  NO_TIMES_NOTE,
  REJECTED_LINE,
  addTimesNote,
  askLabel,
  dateSpan,
  emptyRoleLine,
  partnerAddsTimesNote,
  pendingLine,
  shortDate,
  shortDateOfTimestamp,
  visitsHeading,
  type EmptyRole,
  type VcCycle,
  type VisitCard,
  type VisitSection,
} from "@/lib/visit-cards";
import EmailButton from "./EmailButton";
import PairingRequestForm from "./PairingRequestForm";

/** A colleague as faculty_directory (031, 040) shows them. */
export type Colleague = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  department: string | null;
  archetype_id: string | null;
  strength_tags: unknown;
  role: string | null;
};

export function fullName(p: { first_name: string | null; last_name: string | null } | null | undefined): string {
  if (!p) return "A colleague";
  return [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || "A colleague";
}

export function firstName(p: { first_name: string | null; last_name: string | null } | null | undefined): string {
  return p?.first_name?.trim() || fullName(p);
}

type Props = {
  cycle: VcCycle | null;
  section: VisitSection | null;
  /** Leads aren't paired (C11): they see a line, not cards. */
  isTeacher: boolean;
  people: Map<string, Colleague>;
  myDomains: ConcernDomain[];
  myArchetype: string | null;
  /** Partners' addresses from my_partner_emails() (047), by profile id; empty before 047 or on an error. */
  emails: Map<string, string>;
  /** The demo school: the Email button shows a note instead of opening mail. */
  demo: boolean;
  /** For the request form on an empty card. */
  colleagues: { id: string; name: string; department: string | null }[];
  defaultTag: string;
};

/**
 * "Your visits" (requirement T7, task 46): the current cycle's heading with how many visits are done, then one card
 * per visit, "You visit" first, then "You host", each with its visit and debrief steps, the times note and what to
 * do next. An empty role carries the pairing request waiting there and, while the cycle runs and is the active one,
 * the request form (C3). The model is `visitSection` (src/lib/visit-cards.ts); this only draws it.
 */
export default function VisitCards(props: Props) {
  const { cycle, section, isTeacher } = props;

  if (!cycle || !section) {
    return (
      <section className="vc" aria-label="Your visits">
        <div className="vc-head">
          <h2>Your visits</h2>
        </div>
        <p className="tch-empty">Your school has no cycle yet.</p>
        {!isTeacher ? <p className="tch-empty">School leads aren&apos;t paired.</p> : null}
      </section>
    );
  }

  const span = dateSpan(cycle.starts_at, cycle.ends_at, false);

  return (
    <section className="vc" aria-labelledby="vc-heading">
      <div className="vc-head">
        <h2 id="vc-heading">{isTeacher ? visitsHeading(cycle, section) : cycle.name}</h2>
        {span ? <span className="mono">{span}</span> : null}
      </div>

      {!isTeacher ? (
        <p className="tch-empty">School leads aren&apos;t paired.</p>
      ) : (
        <div className="vc-grid">
          {section.cards.map((c) => (
            <Card key={c.pairingId} {...props} card={c} />
          ))}
          {section.empty.map((e) => (
            <Empty key={e.role} {...props} empty={e} cycle={cycle} />
          ))}
        </div>
      )}
    </section>
  );
}

function roleLabel(role: "visit" | "host") {
  return role === "visit" ? "You visit" : "You host";
}

/** Shared strengths and the archetype contrast, as the co-mentor cards said before task 46. */
function Insight({
  partner,
  myDomains,
  myArchetype,
}: {
  partner: Colleague | undefined;
  myDomains: ConcernDomain[];
  myArchetype: string | null;
}) {
  const theirDomains = domainsForTags(partner?.strength_tags);
  const shared = myDomains.filter((d) => theirDomains.includes(d));
  const theirArchetype = partner?.archetype_id ? ARCHETYPE_LABEL[partner.archetype_id] : null;
  const contrast = myArchetype && theirArchetype && myArchetype !== theirArchetype;

  // Shared focus, not complementary strengths: the pairs in this data are strong in the same domains. The
  // contrast that makes the pairing useful is the archetype.
  if (shared.length > 0) {
    return (
      <p className="vc-insight">
        You’re both strong in <b>{shared.map((d) => DOMAIN_LABEL[d]).join(" and ")}</b>, so this is peer coaching
        rather than teaching.
        {contrast ? (
          <>
            {" "}
            You come at it as a <b>{myArchetype}</b>, they come at it as a <b>{theirArchetype}</b>.
          </>
        ) : null}
      </p>
    );
  }
  if (contrast) {
    return (
      <p className="vc-insight">
        You come at it as a <b>{myArchetype}</b>, they come at it as a <b>{theirArchetype}</b>.
      </p>
    );
  }
  return null;
}

function Step({ done, half, label, date }: { done: boolean; half?: boolean; label: string; date: string | null }) {
  return (
    <li className={done ? "vc-step is-done" : half ? "vc-step is-half" : "vc-step"}>
      <span className="vc-mark" aria-hidden="true" />
      <span className="vc-step-label">
        {label}
        <span className="sr-only">{done ? ", done" : half ? ", started" : ", not yet"}</span>
      </span>
      <span className="vc-date">{date ?? ""}</span>
    </li>
  );
}

function Card({ card, people, myDomains, myArchetype, emails, demo }: Props & { card: VisitCard }) {
  const partner = people.get(card.partnerId);
  const first = firstName(partner);
  const meta = [partner?.department, card.domain ? DOMAIN_LABEL[card.domain] ?? card.domain : null].filter(Boolean);
  const d = card.debrief;
  const email = emails.get(card.partnerId);

  let debriefLabel = "Debrief";
  let debriefDate: string | null = null;
  let under: string | null = null;
  if (d.kind === "draft") {
    debriefLabel = `Debrief: draft by ${d.author === "me" ? "you" : first}`;
    debriefDate = shortDate(d.date);
  } else if (d.kind === "submitted") {
    const by = d.author === "me" ? "you" : first;
    const submitted = shortDateOfTimestamp(d.submittedAt);
    if (d.date) {
      debriefDate = shortDate(d.date);
      under = submitted ? `Submitted ${submitted} by ${by}` : `Submitted by ${by}`;
    } else {
      debriefLabel = "Debrief submitted";
      debriefDate = submitted;
      under = `By ${by}`;
    }
  }

  const note =
    card.timesNote === "add-times"
      ? { text: addTimesNote(first), warn: true }
      : card.timesNote === "partner-adds-times"
      ? { text: partnerAddsTimesNote(first), warn: false }
      : card.timesNote === "no-times"
      ? { text: NO_TIMES_NOTE, warn: false }
      : null;

  return (
    <article className="vc-card">
      <span className="mono vc-role">{roleLabel(card.role)}</span>
      <div className="vc-who">
        <b>{fullName(partner)}</b> {meta.length > 0 ? <span className="vc-meta">{meta.join(" · ")}</span> : null}
      </div>
      <Insight partner={partner} myDomains={myDomains} myArchetype={myArchetype} />

      <ul className="vc-steps">
        <Step done={card.visit.done} label="Visit" date={shortDate(card.visit.date)} />
        <Step done={d.kind === "submitted"} half={d.kind === "draft"} label={debriefLabel} date={debriefDate} />
        {under ? <li className="vc-under">{under}</li> : null}
        {card.actions.some((a) => a.kind === "log") ? <li className="vc-under vc-hint">{EITHER_CAN_LOG}</li> : null}
      </ul>

      {note ? <p className={note.warn ? "vc-note vc-note-warn" : "vc-note"}>{note.text}</p> : null}

      <div className="vc-actions">
        {card.actions.map((a) =>
          a.kind === "log" ? (
            <Link key="log" className="vc-btn" href={`/dashboard?log=${card.pairingId}#log`}>
              Log this visit
            </Link>
          ) : a.kind === "read" ? (
            <a key="read" className="vc-link" href={`#log-${a.logId}`}>
              Read the debrief
            </a>
          ) : (
            <a key="draft" className="vc-btn" href={`#log-${a.logId}`}>
              Open your draft
            </a>
          )
        )}
        {/* Only with an address (047 on live); in the demo the address isn't sent to the browser. */}
        {email ? <EmailButton firstName={first} email={demo ? undefined : email} demo={demo} /> : null}
      </div>
    </article>
  );
}

function Empty({
  empty,
  cycle,
  people,
  colleagues,
  defaultTag,
}: Props & { empty: EmptyRole; cycle: VcCycle }) {
  const r = empty.request;
  const partner = r.kind === "none" ? undefined : r.partnerId ? people.get(r.partnerId) : undefined;

  return (
    <article className="vc-card vc-card-empty">
      <span className="mono vc-role">{roleLabel(empty.role)}</span>
      {r.kind === "none" ? (
        <p className="vc-empty-line">{emptyRoleLine(empty.role, cycle.name)}</p>
      ) : (
        <>
          <div className="vc-who">
            <b>{fullName(partner)}</b>{" "}
            {partner?.department ? <span className="vc-meta">{partner.department}</span> : null}
          </div>
          <p className="vc-under">
            {r.kind === "pending" ? pendingLine(r.askedBy, firstName(partner)) : REJECTED_LINE}
          </p>
        </>
      )}

      {empty.form === "offered" ? (
        <PairingRequestForm
          colleagues={colleagues}
          defaultTag={defaultTag}
          direction={empty.role}
          summary={askLabel(empty.role)}
        />
      ) : empty.form === "no-active-cycle" ? (
        <p className="tch-empty">{NO_ACTIVE_CYCLE}</p>
      ) : empty.form === "ended" ? (
        <p className="tch-empty">{cycleEndedMessage(cycle.name)}</p>
      ) : null}
    </article>
  );
}
