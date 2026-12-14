// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildSurveyEmail,
  deliverViaResend,
  isDemoSchool,
  originFromHeaders,
  RESEND_EMAILS_URL,
  resendRequest,
  sendLinks,
  SURVEY_EMAIL_FROM,
  surveyStartLink,
  type RosterPerson,
  type SendDeps,
} from "./survey-send.ts";
import { DEMO_SCHOOL_ID } from "./demo.ts";

const ORIGIN = "https://mentorful.etotheric.com";
const tokenFor = (id: string) => id.padEnd(64, "0").slice(0, 64);

const PEOPLE: RosterPerson[] = [
  { id: "a", name: "Ada A", email: "a@school.test" },
  { id: "b", name: "Ben B", email: "b@school.test" },
  { id: "c", name: "Cy C", email: "c@school.test" },
];

function harness(overrides: Partial<SendDeps> = {}) {
  const calls = { issue: [] as string[], withdraw: [] as string[], deliver: [] as { to: string; text: string }[] };
  const logs: unknown[][] = [];
  let clock = 0;
  const deps: SendDeps = {
    people: PEOPLE,
    alreadySent: new Set(),
    demo: false,
    origin: ORIGIN,
    issue: async (id) => {
      calls.issue.push(id);
      return { token: tokenFor(id), error: null };
    },
    withdraw: async (id) => {
      calls.withdraw.push(id);
      return { error: null };
    },
    deliver: async (to, email) => {
      calls.deliver.push({ to, text: email.text });
      return { ok: true };
    },
    log: (...args) => void logs.push(args),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    ...overrides,
  };
  return { deps, calls, logs, tick: (ms: number) => (clock += ms) };
}

function assertNoSecretsLogged(logs: unknown[][]) {
  const text = JSON.stringify(logs);
  for (const p of PEOPLE) assert.equal(text.includes(tokenFor(p.id)), false, "a token was logged");
  assert.equal(text.includes("/survey/start"), false, "a link was logged");
}

test("isDemoSchool decides by the demo school's id", () => {
  assert.equal(isDemoSchool(DEMO_SCHOOL_ID), true);
  assert.equal(isDemoSchool("b0000000-0000-0000-0000-000000000001"), false);
  assert.equal(isDemoSchool(null), false);
});

test("originFromHeaders: the forwarded host, https except on localhost", () => {
  const h = (m: Record<string, string>) => (n: string) => m[n] ?? null;
  assert.equal(originFromHeaders(h({ host: "mentorful.etotheric.com" })), ORIGIN);
  assert.equal(
    originFromHeaders(h({ "x-forwarded-host": "mentorful.etotheric.com", "x-forwarded-proto": "https", host: "x" })),
    ORIGIN
  );
  assert.equal(originFromHeaders(h({ host: "localhost:3003" })), "http://localhost:3003");
  assert.equal(originFromHeaders(h({ host: "evil.test", "x-forwarded-proto": "http" })), null);
  assert.equal(originFromHeaders(h({ host: "bad host/../x" })), null);
  assert.equal(originFromHeaders(h({})), null);
});

test("the link carries the token after #", () => {
  const link = surveyStartLink(ORIGIN, tokenFor("a"));
  assert.equal(link, `${ORIGIN}/survey/start#t=${tokenFor("a")}`);
  assert.equal(link.includes("?"), false);
});

test("the email says anonymous, works once, doesn't sign you in, and carries the link", () => {
  const link = surveyStartLink(ORIGIN, tokenFor("a"));
  const email = buildSurveyEmail(link);
  assert.equal(email.subject, "Your school's Culture Scan");
  for (const body of [email.text, email.html]) {
    assert.match(body, /anonymous/);
    assert.match(body, /works once/);
    assert.match(body, /doesn't sign you in/);
    assert.ok(body.includes(link));
  }
  assert.match(email.html, new RegExp(`<a href="${link.replace(/[.?*+^$[\]\\(){}|-]/g, "\\$&")}">`));
  // Developmental language (P10): no scores or ratings of people.
  assert.doesNotMatch(email.text, /\b(score|rating|rate you|evaluat)/i);
});

test("resendRequest: POST to /emails with the key as a bearer token", () => {
  const email = buildSurveyEmail("https://x/survey/start#t=1");
  const { url, init } = resendRequest("re_test", "a@school.test", email);
  assert.equal(url, RESEND_EMAILS_URL);
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(init.method, "POST");
  assert.deepEqual(init.headers, { Authorization: "Bearer re_test", "Content-Type": "application/json" });
  const body = JSON.parse(init.body as string);
  assert.deepEqual(body, { from: SURVEY_EMAIL_FROM, to: ["a@school.test"], subject: email.subject, text: email.text, html: email.html });
  assert.equal(SURVEY_EMAIL_FROM, "Mentorful <no-reply@mail.etotheric.com>");
});

test("deliverViaResend with fetch mocked: ok, an error status, a network failure", async () => {
  const email = buildSurveyEmail("https://x/survey/start#t=1");
  const seen: { url: string; init: RequestInit }[] = [];
  const okFetch = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return new Response(JSON.stringify({ id: "1" }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.deepEqual(await deliverViaResend(okFetch, "re_test", "a@school.test", email), { ok: true });
  assert.equal(seen[0].url, RESEND_EMAILS_URL);

  const limited = (async () =>
    new Response(JSON.stringify({ name: "rate_limit_exceeded", message: "Too many" }), { status: 429 })) as unknown as typeof fetch;
  assert.deepEqual(await deliverViaResend(limited, "re_test", "a@school.test", email), {
    ok: false,
    reason: "HTTP 429 rate_limit_exceeded",
  });

  const down = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  assert.deepEqual(await deliverViaResend(down, "re_test", "a@school.test", email), { ok: false, reason: "TypeError" });
});

test("a real school emails everyone not yet sent, paced, and skips the rest", async () => {
  const h = harness({ alreadySent: new Set(["b"]) });
  const r = await sendLinks(h.deps);
  assert.deepEqual(
    { sent: r.sent, failed: r.failed, skipped: r.skipped, left: r.left, links: r.links, error: r.error, demo: r.demo },
    { sent: 2, failed: 0, skipped: 1, left: 0, links: null, error: null, demo: false }
  );
  assert.deepEqual(h.calls.issue, ["a", "c"]);
  assert.deepEqual(h.calls.deliver.map((d) => d.to), ["a@school.test", "c@school.test"]);
  assert.ok(h.calls.deliver[0].text.includes(surveyStartLink(ORIGIN, tokenFor("a"))));
  assert.deepEqual(h.calls.withdraw, []);
});

test("a failed email (with fetch mocked) withdraws that invitation and counts it failed", async () => {
  let n = 0;
  const flaky = (async () => {
    n++;
    return n === 2
      ? new Response(JSON.stringify({ name: "validation_error" }), { status: 422 })
      : new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  const h = harness({ deliver: (to, email) => deliverViaResend(flaky, "re_test", to, email) });
  const r = await sendLinks(h.deps);
  assert.equal(r.sent, 2);
  assert.equal(r.failed, 1);
  assert.deepEqual(h.calls.withdraw, ["b"]);
  assert.ok(h.logs.some((l) => l.includes("b") && String(l[2]).includes("422")));
  assertNoSecretsLogged(h.logs);
});

test("a delivery that throws is withdrawn too, and a failed withdraw is logged", async () => {
  const h = harness({
    deliver: async () => {
      throw new Error("boom");
    },
    withdraw: async () => ({ error: { code: "XX000" } }),
  });
  const r = await sendLinks(h.deps);
  assert.equal(r.failed, 3);
  assert.equal(r.sent, 0);
  assert.ok(h.logs.some((l) => String(l[0]).includes("withdraw after a failed email failed")));
  assertNoSecretsLogged(h.logs);
});

test("issue refusals: 23505 is skipped, 22023 failed, 42501 stops everything", async () => {
  const codes: Record<string, string> = { a: "23505", b: "22023" };
  const h = harness({
    issue: async (id) => (codes[id] ? { token: null, error: { code: codes[id] } } : { token: tokenFor(id), error: null }),
  });
  const r = await sendLinks(h.deps);
  assert.deepEqual([r.sent, r.failed, r.skipped, r.error], [1, 1, 1, null]);

  const stop = harness({ issue: async () => ({ token: null, error: { code: "42501" } }) });
  const s = await sendLinks(stop.deps);
  assert.equal(s.sent, 0);
  assert.equal(s.left, 3);
  assert.match(s.error ?? "", /SURVEY_SEND_KEY/);
  assert.equal(stop.calls.deliver.length, 0);
});

test("sends at most one email per interval, and stops at the time budget leaving the rest", async () => {
  const h = harness({ intervalMs: 500 });
  const starts: number[] = [];
  let t = 0;
  h.deps.now = () => t;
  h.deps.sleep = async (ms) => {
    t += ms;
  };
  h.deps.deliver = async () => {
    starts.push(t);
    t += 100;
    return { ok: true };
  };
  await sendLinks(h.deps);
  assert.deepEqual(starts, [0, 500, 1000]);

  const slow = harness({ budgetMs: 1000, intervalMs: 0 });
  let clock = 0;
  slow.deps.now = () => clock;
  slow.deps.deliver = async () => {
    clock += 600;
    return { ok: true };
  };
  const r = await sendLinks(slow.deps);
  assert.deepEqual([r.sent, r.left], [2, 1]);
});

test("the demo emails nobody: withdraws every earlier demo link, issues for everyone, shows the links", async () => {
  let fetched = 0;
  const neverFetch = (async () => {
    fetched++;
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  const h = harness({
    demo: true,
    alreadySent: new Set(["a", "c"]),
    people: [...PEOPLE, { id: "d", name: "No Email", email: null }],
    deliver: (to, email) => deliverViaResend(neverFetch, "re_test", to, email),
  });
  const r = await sendLinks(h.deps);
  assert.equal(fetched, 0);
  assert.deepEqual(h.calls.withdraw, ["a", "c"]);
  assert.deepEqual(h.calls.issue, ["a", "b", "c"]);
  assert.deepEqual(r.links, [
    { name: "Ada A", link: surveyStartLink(ORIGIN, tokenFor("a")) },
    { name: "Ben B", link: surveyStartLink(ORIGIN, tokenFor("b")) },
    { name: "Cy C", link: surveyStartLink(ORIGIN, tokenFor("c")) },
  ]);
  assert.deepEqual([r.demo, r.sent, r.skipped, r.failed], [true, 3, 1, 0]);
  assertNoSecretsLogged(h.logs);
});

test("the demo stops if the database refuses the send key", async () => {
  const h = harness({ demo: true, withdraw: async () => ({ error: { code: "42501" } }), alreadySent: new Set(["a"]) });
  const r = await sendLinks(h.deps);
  assert.match(r.error ?? "", /SURVEY_SEND_KEY/);
  assert.deepEqual(h.calls.issue, []);
});
