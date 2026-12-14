/**
 * Times the faculty map on a 100-teacher school (requirement D6, task 39).
 *
 *   npm run build      # first; this script runs the production build
 *   npm run bench:map
 *
 * Starts `next start -p 3002` with MAP_BENCHMARK=1 (the only place that setting is
 * ever set), so /dev/map-benchmark renders FacultyMapClient from the fixed sample in
 * src/lib/map-fixture.ts. No database. Then, in Playwright's Chromium, one warm-up
 * load and 5 timed loads unthrottled, then 5 with the CPU slowed 4x (CDP
 * Emulation.setCPUThrottlingRate, a school laptop). Each load is a fresh browser
 * context, so nothing is cached between loads.
 *
 * A load's time is from navigation start to FacultyMapClient's "map-ready"
 * performance mark: the 220 layout ticks have run and the tween's final positions
 * have painted (fitView's 240 ms zoom after that is not counted). The bar is the
 * median at 4x under 3000 ms.
 *
 * Refuses to start if something already listens on the port (a dev server, say:
 * stop it first).
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createConnection } from "node:net";
import { chromium, type Browser } from "playwright";

const PORT = 3002;
const URL_ = `http://localhost:${PORT}/dev/map-benchmark`;
const LOADS = 5;
const BAR_MS = 3000;

function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createConnection({ port, host: "127.0.0.1" });
    s.once("connect", () => {
      s.destroy();
      resolve(true);
    });
    s.once("error", () => resolve(false));
  });
}

async function waitForPage(deadlineMs: number): Promise<void> {
  const until = Date.now() + deadlineMs;
  let last = "";
  while (Date.now() < until) {
    try {
      const res = await fetch(URL_);
      if (res.status === 200) return;
      last = `HTTP ${res.status}`;
      if (res.status === 404) {
        throw new Error("/dev/map-benchmark is a 404: MAP_BENCHMARK=1 did not reach the server.");
      }
    } catch (e) {
      if (e instanceof Error && e.message.includes("MAP_BENCHMARK")) throw e;
      last = e instanceof Error ? e.message : String(e);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`the server did not answer in time (${last})`);
}

async function timeOneLoad(browser: Browser, throttle: number): Promise<number> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    if (throttle !== 1) {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    }
    await page.goto(URL_, { waitUntil: "commit" });
    await page.waitForFunction(() => performance.getEntriesByName("map-ready").length > 0, null, {
      timeout: 60_000,
      polling: 50,
    });
    return await page.evaluate(() => performance.getEntriesByName("map-ready")[0].startTime);
  } finally {
    await context.close();
  }
}

function summarise(label: string, times: number[]): number {
  const sorted = [...times].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const worst = sorted[sorted.length - 1];
  console.log(
    `${label.padEnd(12)} loads ${times.map((t) => Math.round(t)).join(", ")} ms | ` +
      `median ${Math.round(median)} ms | worst ${Math.round(worst)} ms`
  );
  return median;
}

async function main() {
  if (!existsSync(".next/BUILD_ID")) {
    console.error("No production build: run `npm run build` first.");
    process.exit(1);
  }
  if (await portInUse(PORT)) {
    console.error(`Port ${PORT} is in use. Stop whatever is on it (lsof -i :${PORT}) and retry.`);
    process.exit(1);
  }

  const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env: { ...process.env, MAP_BENCHMARK: "1" },
    stdio: ["ignore", "ignore", "inherit"],
    detached: true,
  });
  const stopServer = () => {
    try {
      if (server.pid) process.kill(-server.pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  };
  process.on("exit", stopServer);

  let browser: Browser | null = null;
  try {
    await waitForPage(60_000);
    browser = await chromium.launch();

    await timeOneLoad(browser, 1); // warm-up, not counted

    const results: Record<string, number[]> = { unthrottled: [], "4x CPU": [] };
    for (const [label, rate] of [["unthrottled", 1], ["4x CPU", 4]] as const) {
      for (let i = 0; i < LOADS; i++) results[label].push(await timeOneLoad(browser, rate));
    }

    console.log(`Faculty map, 100 teachers / 50 pairings, navigation start to "map-ready":`);
    summarise("unthrottled", results.unthrottled);
    const median4x = summarise("4x CPU", results["4x CPU"]);
    console.log(
      median4x < BAR_MS
        ? `Meets the bar: median at 4x under ${BAR_MS} ms.`
        : `Misses the bar: median at 4x is ${Math.round(median4x)} ms, over ${BAR_MS} ms.`
    );
  } finally {
    await browser?.close();
    stopServer();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
