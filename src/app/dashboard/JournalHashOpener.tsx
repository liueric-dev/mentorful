"use client";

import { useEffect } from "react";

/**
 * Opens the journal entry a link points at (task 46): "Read the debrief" and "Open your draft" on a visit card link
 * to `#log-<id>`, and each entry is a closed <details> with that id. CSS can't open a <details>, so this does, on
 * load and whenever the hash changes, and scrolls it into view. Renders nothing.
 */
export default function JournalHashOpener() {
  useEffect(() => {
    function open() {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id.startsWith("log-")) return;
      const el = document.getElementById(id);
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        el.scrollIntoView({ block: "start" });
      }
    }
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return null;
}
