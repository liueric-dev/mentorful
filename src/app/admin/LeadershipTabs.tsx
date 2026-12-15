"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { TAB_IDS, TAB_NAME, type TabId } from "@/lib/lead-tabs";

/**
 * The leadership page's four tabs (task 50, D12). Every panel is rendered on the server and passed in; only the
 * selected one is shown, so switching is instant and `?tab=` follows with `history.replaceState`. Arrow keys,
 * Home and End move between tabs (WAI-ARIA tabs, automatic activation).
 *
 * The context also lets a panel switch tabs (TabLink) and keeps the messages of decisions made in Approvals
 * (LeadNotes): a decided request leaves the waiting list when the server action revalidates the page, so its
 * message has to live above the panel to stay on screen.
 */

type Note = { key: string; text: string };

type TabsContext = {
  select: (tab: TabId) => void;
  notes: Note[];
  addNote: (key: string, text: string) => void;
};

const Ctx = createContext<TabsContext | null>(null);

export function useLeadTabs(): TabsContext | null {
  return useContext(Ctx);
}

export type TabHead = { id: TabId; status: string; badge: number };

export default function LeadershipTabs({
  initial,
  heads,
  panels,
}: {
  initial: TabId;
  heads: TabHead[];
  panels: Record<TabId, ReactNode>;
}) {
  const [tab, setTab] = useState<TabId>(initial);
  const [notes, setNotes] = useState<Note[]>([]);
  const refs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});

  const select = useCallback((next: TabId, focus = false) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    url.searchParams.delete("tile");
    url.searchParams.delete("dept");
    window.history.replaceState(window.history.state, "", url);
    if (focus) refs.current[next]?.focus();
  }, []);

  const addNote = useCallback((key: string, text: string) => {
    setNotes((all) => [...all.filter((n) => n.key !== key), { key, text }]);
  }, []);

  const ctx = useMemo<TabsContext>(
    () => ({
      select: (next) => {
        select(next);
        refs.current[next]?.scrollIntoView({ block: "nearest" });
      },
      notes,
      addNote,
    }),
    [select, notes, addNote],
  );

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = TAB_IDS.indexOf(tab);
    let j: number | null = null;
    if (e.key === "ArrowRight") j = (i + 1) % TAB_IDS.length;
    else if (e.key === "ArrowLeft") j = (i - 1 + TAB_IDS.length) % TAB_IDS.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = TAB_IDS.length - 1;
    if (j === null) return;
    e.preventDefault();
    select(TAB_IDS[j], true);
  }

  return (
    <Ctx.Provider value={ctx}>
      <div className="ld-tabs" role="tablist" aria-label="Leadership" onKeyDown={onKey}>
        {heads.map((h) => (
          <button
            key={h.id}
            ref={(el) => {
              refs.current[h.id] = el;
            }}
            type="button"
            role="tab"
            id={`ld-tab-${h.id}`}
            aria-selected={tab === h.id}
            aria-controls={`ld-panel-${h.id}`}
            tabIndex={tab === h.id ? 0 : -1}
            className={tab === h.id ? "ld-tab ld-tab-on" : "ld-tab"}
            onClick={() => select(h.id)}
          >
            <span className="ld-tab-name">
              {TAB_NAME[h.id]}
              {h.badge > 0 ? (
                <span className="ld-badge" aria-label={`${h.badge} waiting`}>
                  {h.badge}
                </span>
              ) : null}
            </span>
            <span className="ld-tab-status">{h.status}</span>
          </button>
        ))}
      </div>
      {TAB_IDS.map((id) => (
        <section
          key={id}
          role="tabpanel"
          id={`ld-panel-${id}`}
          aria-labelledby={`ld-tab-${id}`}
          tabIndex={0}
          hidden={tab !== id}
          className="ld-card"
        >
          {panels[id]}
        </section>
      ))}
    </Ctx.Provider>
  );
}

/** A link to another tab from inside a panel: a real `?tab=` link, so it works before JavaScript loads. */
export function TabLink({ tab, className, children }: { tab: TabId; className?: string; children: ReactNode }) {
  const ctx = useLeadTabs();
  return (
    <a
      href={`/admin?tab=${tab}`}
      className={className}
      onClick={(e) => {
        if (!ctx || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        ctx.select(tab);
      }}
    >
      {children}
    </a>
  );
}

/** The messages of decisions made in this visit whose key starts with `prefix` (e.g. "credit:"). */
export function LeadNotes({ prefix }: { prefix: string }) {
  const ctx = useLeadTabs();
  const shown = (ctx?.notes ?? []).filter((n) => n.key.startsWith(prefix));
  if (!shown.length) return null;
  return (
    <div role="status">
      <ul className="ld-notes">
        {shown.map((n) => (
          <li key={n.key} className={n.key.includes(":return:") ? "ld-note ld-note-amber" : "ld-note"}>
            {n.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
