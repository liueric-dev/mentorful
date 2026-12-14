import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import DemoBanner from "@/components/DemoBanner";

// Type system ported from the app-screens prototype: Lora for headings and the
// wordmark, Public Sans for body, JetBrains Mono for small uppercase labels.
// Geist was create-next-app scaffolding and was referenced by nothing.
//
// Self-hosted (requirement O11): next/font/google under Turbopack fails the build
// whenever Google answers with /l/font?kit=… URLs. The files in ./fonts are the
// latin, normal-style variable files from @fontsource-variable/{lora,public-sans,
// jetbrains-mono}@5.3.1 (copied, not a dependency), each with its OFL licence.
//
// Each weight range is the span of weights next/font/google loaded before, so
// every weight the app asks for renders as it did: <strong> and <th> in Public
// Sans stay at 600, and italics stay synthesized (no italic file was ever loaded).
// adjustFontFallback matches what next/font/google picked: Times New Roman for a
// serif, Arial otherwise.

const lora = localFont({
  src: "./fonts/lora/lora-latin-wght-normal.woff2",
  variable: "--font-serif",
  weight: "400 700",
  style: "normal",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});

const publicSans = localFont({
  src: "./fonts/public-sans/public-sans-latin-wght-normal.woff2",
  variable: "--font-sans",
  weight: "300 600",
  style: "normal",
  display: "swap",
  adjustFontFallback: "Arial",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono/jetbrains-mono-latin-wght-normal.woff2",
  variable: "--font-mono",
  weight: "400 500",
  style: "normal",
  display: "swap",
  adjustFontFallback: "Arial",
});

export const metadata: Metadata = {
  // `template` applies to child pages that export their own title, so
  // /report renders as "Culture Scan report | Mentorful". `default` is what
  // pages without a title get — including the link preview when a report
  // URL is shared.
  title: {
    default: "Mentorful",
    template: "%s | Mentorful",
  },
  description:
    "The school culture platform for teachers and the people who lead them.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${lora.variable} ${publicSans.variable} ${jetbrainsMono.variable} antialiased`}
      >
        {/* Renders nothing unless the visitor is signed in to a demo account (M3). */}
        <DemoBanner />
        {children}
      </body>
    </html>
  );
}
