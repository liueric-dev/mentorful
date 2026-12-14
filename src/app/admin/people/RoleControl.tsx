"use client";

import { useState, useTransition } from "react";
import { setMemberRole } from "./actions";
import { ROSTER_ROLES, type RosterRole } from "@/lib/roster";

/**
 * One row's role (requirements A4, A10). Not rendered on the lead's own row;
 * set_member_role() refuses it anyway. On a refusal the select goes back to the
 * stored role and the message is shown.
 */
export default function RoleControl({ profileId, role, name }: { profileId: string; role: RosterRole; name: string }) {
  const [value, setValue] = useState<RosterRole>(role);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function change(next: RosterRole) {
    const before = value;
    setValue(next);
    setError(null);
    startTransition(async () => {
      const result = await setMemberRole(profileId, next);
      if (!result.ok) {
        setValue(before);
        setError(result.error);
      }
    });
  }

  return (
    <div className="ppl-role">
      <select
        className="field"
        aria-label={`Role for ${name}`}
        value={value}
        disabled={pending}
        onChange={(e) => change(e.target.value as RosterRole)}
      >
        {ROSTER_ROLES.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      {error ? (
        <p className="tch-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
