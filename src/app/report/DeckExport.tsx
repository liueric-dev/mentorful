"use client";

import { useState } from "react";
import { SLIDE_H, SLIDE_W } from "@/lib/report/deck";
import {
  csvFileText,
  reportCsv,
  reportCsvFilename,
  type ReportCsvMeta,
  type ReportCsvStats,
} from "@/lib/report/csv";
import type { WaveComparison } from "@/lib/report/compare";

/**
 * Export controls for the deck.
 *
 * Everything is derived from the SVG already in the DOM rather than re-rendered
 * from a second code path, so what downloads is exactly what was previewed.
 * The slides are self-contained (no external CSS, fonts or images), which is
 * what makes both the standalone .svg and the canvas rasterisation reliable.
 */

const PNG_SCALE = 2; // 3200×1800 — enough for a projector without being huge.

function slideElement(index: number): SVGSVGElement {
  const el = document.querySelector<SVGSVGElement>(`svg[data-slide="${index}"]`);
  if (!el) throw new Error(`Slide ${index} not found in the page.`);
  return el;
}

/** Serialize to a standalone SVG file with explicit pixel dimensions. */
function slideSvgString(index: number): string {
  const clone = slideElement(index).cloneNode(true) as SVGSVGElement;
  clone.setAttribute("width", String(SLIDE_W));
  clone.setAttribute("height", String(SLIDE_H));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.removeAttribute("data-slide");
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function rasterize(index: number, scale: number): Promise<HTMLCanvasElement> {
  const svg = slideSvgString(index);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    img.width = SLIDE_W;
    img.height = SLIDE_H;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`Could not rasterize slide ${index}.`));
      img.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = SLIDE_W * scale;
    canvas.height = SLIDE_H * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    // JPEG has no alpha, and a transparent slide would rasterize to black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas encoding failed."))),
      type,
      quality
    )
  );
}

const btn: React.CSSProperties = {
  padding: "6px 12px",
  borderRadius: 4,
  border: "1px solid #ccc",
  background: "#fff",
  cursor: "pointer",
  fontSize: 13,
};

export function SlideActions({ index, name }: { index: number; name: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "svg" | "png") {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "svg") {
        const blob = new Blob([slideSvgString(index)], { type: "image/svg+xml;charset=utf-8" });
        triggerDownload(blob, `${index}-${name}.svg`);
      } else {
        const canvas = await rasterize(index, PNG_SCALE);
        triggerDownload(await canvasToBlob(canvas, "image/png"), `${index}-${name}.png`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
      <span style={{ fontSize: 13, color: "#898781", marginRight: 4 }}>
        Slide {index}
      </span>
      <button type="button" style={btn} disabled={busy !== null} onClick={() => run("svg")}>
        {busy === "svg" ? "…" : "SVG"}
      </button>
      <button type="button" style={btn} disabled={busy !== null} onClick={() => run("png")}>
        {busy === "png" ? "…" : "PNG"}
      </button>
      {error && <span style={{ color: "#d03b3b", fontSize: 13 }}>{error}</span>}
    </div>
  );
}

export function DeckToolbar({
  count,
  csv,
}: {
  count: number;
  /** The released report's numbers, for the CSV (S5). The page renders the toolbar only for a released report. */
  csv: { stats: ReportCsvStats; meta: ReportCsvMeta; comparison?: WaveComparison | null };
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function downloadPdf() {
    setBusy(true);
    setError(null);
    try {
      // Loaded on demand so the PDF encoder never ships in the page bundle.
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF({
        orientation: "landscape",
        unit: "px",
        format: [SLIDE_W, SLIDE_H],
        compress: true,
      });

      for (let i = 1; i <= count; i++) {
        setProgress(`Rendering slide ${i} of ${count}…`);
        const canvas = await rasterize(i, PNG_SCALE);
        // JPEG keeps a 6-slide deck to a sane file size; at 2× the text stays crisp.
        const data = canvas.toDataURL("image/jpeg", 0.95);
        if (i > 1) pdf.addPage([SLIDE_W, SLIDE_H], "landscape");
        pdf.addImage(data, "JPEG", 0, 0, SLIDE_W, SLIDE_H);
      }

      setProgress("Writing PDF…");
      pdf.save("culture-scan-deck.pdf");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function downloadAllPng() {
    setBusy(true);
    setError(null);
    try {
      for (let i = 1; i <= count; i++) {
        setProgress(`Rendering slide ${i} of ${count}…`);
        const canvas = await rasterize(i, PNG_SCALE);
        triggerDownload(await canvasToBlob(canvas, "image/png"), `culture-scan-${i}.png`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  function downloadCsv() {
    setError(null);
    try {
      // The byte order mark goes on the file only, so Excel reads it as UTF-8.
      const text = csvFileText(reportCsv(csv.stats, csv.meta, csv.comparison));
      triggerDownload(new Blob([text], { type: "text/csv;charset=utf-8" }), reportCsvFilename(csv.meta.wave));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
      <button
        type="button"
        style={{ ...btn, padding: "8px 16px", fontWeight: 600 }}
        disabled={busy}
        onClick={downloadPdf}
      >
        Download deck as PDF
      </button>
      <button type="button" style={{ ...btn, padding: "8px 16px" }} disabled={busy} onClick={downloadAllPng}>
        Download all PNGs
      </button>
      <button type="button" style={{ ...btn, padding: "8px 16px" }} disabled={busy} onClick={downloadCsv}>
        Download CSV
      </button>
      {progress && <span style={{ fontSize: 13, color: "#52514e" }}>{progress}</span>}
      {error && <span style={{ color: "#d03b3b", fontSize: 13 }}>{error}</span>}
    </div>
  );
}
