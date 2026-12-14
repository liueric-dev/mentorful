"use client";

import { useState, type KeyboardEvent } from "react";
import { presetTagsForDomain } from "@/lib/domains";
import { MAX_STRENGTH_TAGS, MAX_STRENGTH_TAG_LENGTH } from "@/lib/log-content";

/**
 * Optional strength tags on a log (V3): the chosen domain's four preset tags as
 * toggle chips, plus your own. Tags already chosen stay when the domain
 * changes (decided Dec 2026); any that aren't in the current preset show as
 * removable chips. Sent as one hidden field, a JSON array, which the server
 * parses and checks again (parseStrengthTags).
 */
export default function StrengthTagPicker({
  domain,
  tags,
  onChange,
}: {
  domain: string;
  tags: string[];
  onChange: (tags: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const preset = presetTagsForDomain(domain);
  const has = (tag: string) => tags.some((t) => t.toLowerCase() === tag.toLowerCase());
  const full = tags.length >= MAX_STRENGTH_TAGS;
  const others = tags.filter((t) => !preset.some((p) => p.toLowerCase() === t.toLowerCase()));

  function toggle(tag: string) {
    onChange(has(tag) ? tags.filter((t) => t.toLowerCase() !== tag.toLowerCase()) : [...tags, tag]);
  }

  function add() {
    const tag = draft.trim();
    if (!tag || full) return;
    if (!has(tag)) onChange([...tags, tag]);
    setDraft("");
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    // Enter adds the tag rather than submitting the whole form.
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  }

  return (
    <fieldset className="tch-tagpick">
      <legend className="mono">Strengths you saw (optional)</legend>
      <input type="hidden" name="strength_tags" value={tags.length ? JSON.stringify(tags) : ""} />

      {preset.length > 0 || others.length > 0 ? (
        <div className="tch-tagpick-chips">
          {preset.map((tag) => {
            const on = has(tag);
            return (
              <button
                key={tag}
                type="button"
                className="tch-tagpick-chip"
                aria-pressed={on}
                disabled={!on && full}
                onClick={() => toggle(tag)}
              >
                {tag}
              </button>
            );
          })}
          {others.map((tag) => (
            <button
              key={tag}
              type="button"
              className="tch-tagpick-chip"
              aria-pressed={true}
              aria-label={`Remove ${tag}`}
              onClick={() => toggle(tag)}
            >
              {tag} <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="tch-tagpick-add">
        <input
          className="field"
          value={draft}
          maxLength={MAX_STRENGTH_TAG_LENGTH}
          placeholder="Add your own"
          aria-label="Add your own strength tag"
          disabled={full}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
        />
        <button type="button" className="btn btn-ghost" disabled={full || !draft.trim()} onClick={add}>
          Add
        </button>
      </div>
      {full ? <p className="tch-fine">That’s the most a log can carry ({MAX_STRENGTH_TAGS}).</p> : null}
    </fieldset>
  );
}
