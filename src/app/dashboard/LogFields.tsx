"use client";

import type { ReactNode } from "react";
import { CONCERN_DOMAINS, DOMAIN_LABEL } from "@/lib/domains";
import { clockInputValue, type ActivityTimes } from "@/lib/activity-time";
import StrengthTagPicker from "./StrengthTagPicker";

export type LogText = {
  vision: string | null;
  strength_noted: string | null;
  more_frequently: string | null;
  less_frequently: string | null;
  resources: string | null;
};

/**
 * The fields a conversation log is written with, shared by "Log a
 * conversation" and the edit form on a draft (V4), so the two cannot drift.
 *
 * The domain is controlled by the parent: the new-log form resets it when the
 * partner changes (V12). With no domain to start from it shows a required
 * placeholder rather than a guess; the server refuses an empty one too (V11).
 * The tag and the text fields are uncontrolled, so a refused save leaves them
 * as typed (V10); `tagKey` restarts the tag from `defaultTag` when it changes.
 * The strength tags (V3) are held by the parent too, and their preset follows
 * the domain select. The visit's and the debrief's date and times (H1, task
 * 42) are optional and uncontrolled too, prefilled from `times` when editing.
 */
export default function LogFields({
  domain,
  onDomainChange,
  tagKey,
  defaultTag,
  text,
  strengthTags,
  onStrengthTagsChange,
  times,
  before,
}: {
  domain: string;
  onDomainChange: (domain: string) => void;
  tagKey?: string;
  defaultTag: string;
  text?: LogText;
  strengthTags: string[];
  onStrengthTagsChange: (tags: string[]) => void;
  /** The draft's saved times, when editing. */
  times?: ActivityTimes | null;
  /** Rendered first in the domain row (the new-log form's partner select). */
  before?: ReactNode;
}) {
  return (
    <>
      <div className="tch-row">
        {before}

        <label>
          <span className="mono">Domain</span>
          <select
            name="domain"
            className="field"
            required
            value={domain}
            onChange={(e) => onDomainChange(e.target.value)}
          >
            {domain === "" ? (
              <option value="" disabled>
                Choose a domain…
              </option>
            ) : null}
            {CONCERN_DOMAINS.map((d) => (
              <option key={d} value={d}>
                {DOMAIN_LABEL[d]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* V2: required. The new-log form prefills it with the pairing's tag or
          else the cycle's priority; the edit form with the draft's own tag. */}
      <label>
        <span className="mono">Strategic tag</span>
        <input key={tagKey} name="strategic_tag" className="field" required defaultValue={defaultTag} />
      </label>

      <StrengthTagPicker domain={domain} tags={strengthTags} onChange={onStrengthTagsChange} />

      <label>
        <span className="mono">What they’re working toward</span>
        <textarea name="vision" className="field" rows={2} defaultValue={text?.vision ?? ""} />
      </label>

      <label>
        <span className="mono">What you noticed working</span>
        <textarea name="strength_noted" className="field" rows={2} defaultValue={text?.strength_noted ?? ""} />
      </label>

      <label>
        <span className="mono">More of</span>
        <textarea name="more_frequently" className="field" rows={2} defaultValue={text?.more_frequently ?? ""} />
      </label>

      <label>
        <span className="mono">Less of</span>
        <textarea name="less_frequently" className="field" rows={2} defaultValue={text?.less_frequently ?? ""} />
      </label>

      <label>
        <span className="mono">What you’re swapping</span>
        <textarea name="resources" className="field" rows={2} defaultValue={text?.resources ?? ""} />
      </label>

      {/* H1: optional, kept apart from the text (activity_times, script 043). */}
      <fieldset className="tch-times">
        <legend className="mono">When was the visit and the debrief?</legend>
        <p className="tch-fine">
          Optional. The date and clock times of each, for professional learning hours. Leave a row empty
          if you don’t have it.
        </p>
        <TimesRow part="visit" label="Visit" times={times} />
        <TimesRow part="debrief" label="Debrief" times={times} />
      </fieldset>
    </>
  );
}

function TimesRow({
  part,
  label,
  times,
}: {
  part: "visit" | "debrief";
  label: string;
  times?: ActivityTimes | null;
}) {
  return (
    <div className="tch-times-row">
      <span className="tch-times-part">{label}</span>
      <label>
        <span className="mono">Date</span>
        <input type="date" name={`${part}_date`} className="field" defaultValue={times?.[`${part}_date`] ?? ""} />
      </label>
      <label>
        <span className="mono">From</span>
        <input
          type="time"
          name={`${part}_start`}
          className="field"
          defaultValue={clockInputValue(times?.[`${part}_start`])}
        />
      </label>
      <label>
        <span className="mono">To</span>
        <input
          type="time"
          name={`${part}_end`}
          className="field"
          defaultValue={clockInputValue(times?.[`${part}_end`])}
        />
      </label>
    </div>
  );
}
