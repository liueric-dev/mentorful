"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export type CycleOption = { id: string; label: string };

/**
 * C2: the cycle picker on /admin. Picking a cycle loads it: an in-page navigation
 * to `/admin?cycle=<id>`, so the dashboard stays on screen (with "Loading…") until
 * the new figures arrive, and the address still links to the cycle. Without
 * JavaScript it is the plain GET form it was, with its Show button.
 */
export default function CyclePicker({ cycles, selected }: { cycles: CycleOption[]; selected: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState<string | null>(null);
  const value = pending && target ? target : selected;

  return (
    <form method="get" action="/admin" className="adm-cycle-pick">
      <label>
        <span className="mono">Cycle</span>
        <select
          name="cycle"
          value={value}
          className="field"
          onChange={(e) => {
            const id = e.target.value;
            setTarget(id);
            startTransition(() => {
              router.push(`/admin?cycle=${encodeURIComponent(id)}`, { scroll: false });
            });
          }}
        >
          {cycles.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <noscript>
        <button type="submit" className="btn btn-ghost btn-small">
          Show
        </button>
      </noscript>
      <span className="adm-cycle-loading" role="status" aria-live="polite">
        {pending ? "Loading…" : ""}
      </span>
    </form>
  );
}
