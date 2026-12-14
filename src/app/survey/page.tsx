import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";

export const metadata = { title: "Culture Scan" };

/**
 * Bare /survey (requirement S6): the scan is reached by your school's own link,
 * /survey/<id>, so there is no form here.
 */
export default function SurveyIndexPage() {
  return (
    <>
      <SiteHeader />
      <main style={{ maxWidth: 600, margin: "80px auto", padding: 24 }}>
        <h1 style={{ fontSize: 20 }}>School Culture Scan</h1>
        <p style={{ marginTop: 8 }}>
          Each school has its own link to the Culture Scan. Use the link your school sent you, or the
          Culture Scan card on your dashboard.
        </p>
        <p style={{ marginTop: 16 }}>
          <Link href="/">Back to the home page</Link>
        </p>
      </main>
    </>
  );
}
