"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/client";
import { isToken, pathFromLink, readHashParam, START_LINK_BROKEN } from "@/lib/survey-code";

/**
 * Where a teacher's emailed link lands: /survey/start#t=<token> (requirement P4, script 027).
 *
 * The token is after '#', so the server never sees it. This page sends it to survey_link_for() (anon may call it;
 * by POST, since the function is VOLATILE) and swaps this page for the survey with its anonymous one-time code,
 * /survey/<id>#code=<code>. location.replace drops this entry, token and all, from the tab's history. Opening the
 * same email again gives the same code. Nothing here signs anyone in, stores the token or logs it.
 */
export default function SurveyStartPage() {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    const token = readHashParam(window.location.hash, "t");
    // Off the address bar either way; it is only needed for the one call below.
    window.history.replaceState(null, "", "/survey/start");

    if (!isToken(token)) {
      // Set from an effect: the hash exists only in the browser.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setBroken(true);
      return;
    }

    let cancelled = false;
    createClient()
      .rpc("survey_link_for", { p_token: token })
      .then(({ data, error }) => {
        if (cancelled) return;
        const path = error ? null : pathFromLink(data);
        if (path) window.location.replace(path);
        else setBroken(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <SiteHeader />
      <main style={{ maxWidth: 600, margin: "80px auto", padding: 24 }}>
        {broken ? (
          <>
            <h1 style={{ fontSize: 20 }}>School Culture Scan</h1>
            <p style={{ marginTop: 8 }}>{START_LINK_BROKEN}</p>
            <p style={{ marginTop: 16 }}>
              <Link href="/">Back to the home page</Link>
            </p>
          </>
        ) : (
          <p>Opening your survey…</p>
        )}
      </main>
    </>
  );
}
