import { notFound } from "next/navigation";
import FacultyMapClient from "@/app/admin/map/FacultyMapClient";
import { MAP_FIXTURE } from "@/lib/map-fixture";

/**
 * The faculty map on a fixed 100-teacher sample, for timing it (requirement D6,
 * task 39; `npm run bench:map`). No database: the data is src/lib/map-fixture.ts.
 *
 * Exists only where the server has MAP_BENCHMARK=1, a local-only setting never set
 * in Vercel, so on the live site this page is a 404. Read at request time
 * (force-dynamic), not baked in when `next build` runs.
 *
 * The header copies /admin/map's, so the map gets the same space.
 */
export const dynamic = "force-dynamic";

export default function MapBenchmarkPage() {
  if (process.env.MAP_BENCHMARK !== "1") notFound();

  const { schoolName, cycleName, users, edges } = MAP_FIXTURE;

  return (
    <main style={{ padding: 16, fontFamily: "system-ui" }}>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          marginBottom: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Faculty Map (benchmark)</h1>
          <div style={{ color: "#666", fontSize: 12, marginTop: 4 }}>
            School: {schoolName} | Cycle: {cycleName}
          </div>
        </div>

        <div style={{ color: "#666", fontSize: 12 }}>
          Nodes: {users.length} | Edges: {edges.length}
        </div>
      </div>

      <FacultyMapClient users={users} edges={edges} />
    </main>
  );
}
