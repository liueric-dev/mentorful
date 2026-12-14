"use client";

import { csvFileText } from "@/lib/report/csv";

/**
 * "Download my record" (H2): the CSV the page built from the same rows it shows, saved in the browser with a
 * UTF-8 byte order mark so a spreadsheet reads it as UTF-8.
 */
export default function LearningDownload({ csv, filename }: { csv: string; filename: string }) {
  function download() {
    const blob = new Blob([csvFileText(csv)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <button type="button" className="btn" onClick={download}>
      Download my record (CSV)
    </button>
  );
}
