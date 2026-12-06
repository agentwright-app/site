// The visit counter (functions/api/hit.ts → lib/stats.ts) must not spend the KV writes that
// license issuing needs, and must not count crawlers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

// lib/stats.ts has no imports, so it can be compiled here and loaded as it is.
const source = readFileSync(new URL("../lib/stats.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const S = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

/** A KV stand-in that counts writes. `failPuts` makes the next N puts throw. */
function fakeKv() {
  const kv = { data: new Map(), writes: 0, failPuts: 0 };
  kv.get = async (k) => kv.data.get(k) ?? null;
  kv.put = async (k, v) => {
    if (kv.failPuts > 0) { kv.failPuts--; throw new Error("429"); }
    kv.writes++;
    kv.data.set(k, v);
  };
  return kv;
}
const NOW = new Date("2026-11-14T10:00:00Z");
const noWait = async () => {};
const view = (path, extra = {}) => ({ path, referrer: "", event: "", utm: "", box: false, ...extra });
const zeros = () => new Array(24).fill(0);
const hours = (h, n = 1) => { const a = zeros(); a[h] = n; return a; };
const day = (kv) => JSON.parse(kv.data.get("day:2026-11-14"));

test("a new visitor costs two writes, another page view one", async () => {
  const kv = fakeKv();
  assert.equal(await S.recordHit(kv, view("/", { referrer: "https://www.google.com/", utm: "x" }), "aaa", "Korea Telecom", NOW, noWait), "counted");
  assert.equal(kv.writes, 2);
  assert.equal(await S.recordHit(kv, view("/faq/"), "aaa", "Korea Telecom", NOW, noWait), "counted");
  assert.equal(kv.writes, 3);
  await S.recordHit(kv, view("/", { event: "buy_click" }), "", "Korea Telecom", NOW, noWait);
  assert.equal(kv.writes, 4);
  assert.deepEqual(day(kv), {
    w: 4, uv: 1, pv: { "/": 1, "/faq/": 1 }, ref: { "google.com": 1 }, utm: { x: 1 }, ev: { "buy_click:/": 1 }, net: { "Korea Telecom": 1 },
    land: { "/|google.com": 1 }, hr: hours(10),
  });
});

test("counting stops at the daily write cap and writes nothing more", async () => {
  const kv = fakeKv();
  for (let i = 0; i < 300; i++) await S.recordHit(kv, view("/"), `v${i}`, "", NOW, noWait);
  assert.equal(kv.writes, S.DAILY_WRITE_CAP);
  assert.equal(day(kv).uv, S.DAILY_WRITE_CAP / 2);
  assert.equal(await S.recordHit(kv, view("/"), "late", "", NOW, noWait), "capped");
  // The next day starts from zero.
  assert.equal(await S.recordHit(kv, view("/"), "late", "", new Date("2026-11-15T00:00:01Z"), noWait), "counted");
});

test("a refused write is tried once more and the visitor is still counted as new once", async () => {
  // Marker written, then the day's document refused once.
  const kv2 = fakeKv();
  let puts = 0;
  const put = kv2.put;
  kv2.put = async (k, v) => { if (++puts === 2) throw new Error("429"); return put(k, v); };
  assert.equal(await S.recordHit(kv2, view("/"), "v", "", NOW, noWait), "counted");
  assert.equal(day(kv2).uv, 1);
  assert.equal(day(kv2).pv["/"], 1);
  // Both tries refused: given up without throwing.
  const kv3 = fakeKv();
  kv3.failPuts = 5;
  assert.equal(await S.recordHit(kv3, view("/"), "v", "", NOW, noWait), "failed");
});

test("only requests from our own pages are accepted", () => {
  assert.equal(S.isOwnOrigin("https://agentwright.app"), true);
  assert.equal(S.isOwnOrigin("https://www.agentwright.app"), true);
  assert.equal(S.isOwnOrigin(null), false);
  assert.equal(S.isOwnOrigin("https://agentwright.app.evil.example"), false);
  assert.equal(S.isOwnOrigin("http://agentwright.app"), false);
  assert.equal(S.isOwnOrigin("null"), false);
});

test("automated clients and cloud hosts are recognised, people are not", () => {
  for (const ua of ["", "Mozilla/5.0 (compatible; GPTBot/1.2)", "Mozilla/5.0 HeadlessChrome/140.0", "python-requests/2.32", "Mozilla/5.0 (compatible; AhrefsBot/7.0)", "ChatGPT-User/1.0", "axios/1.7"]) {
    assert.equal(S.isBotUserAgent(ua), true, ua);
  }
  for (const ua of [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0",
  ]) {
    assert.equal(S.isBotUserAgent(ua), false, ua);
  }
  for (const org of ["Amazon.com, Inc.", "AMAZON-02", "Google LLC", "Microsoft Corporation", "DigitalOcean, LLC", "Hetzner Online GmbH", "OVH SAS"]) {
    assert.equal(S.isHostingNetwork(org), true, org);
  }
  // Internet providers, carriers, and the networks iCloud Private Relay leaves through.
  for (const org of ["Korea Telecom", "Comcast Cable Communications, LLC", "SK Broadband Co Ltd", "Cloudflare, Inc.", "Akamai Technologies, Inc.", "Fastly, Inc.", "Google Fiber Inc.", ""]) {
    assert.equal(S.isHostingNetwork(org), false, org);
  }
});

test("the beacon body: made-up paths and unknown events are refused", () => {
  assert.deepEqual(S.parseHit('{"p":"/blog/x/","r":"https://t.co/a","u":"Product Hunt!"}'), { path: "/blog/x/", referrer: "https://t.co/a", event: "", utm: "producthunt", box: false });
  assert.equal(S.parseHit("not json"), null);
  assert.equal(S.parseHit('{"p":"/<script>"}'), null);
  assert.equal(S.parseHit('{"p":"https://evil.example/"}'), null);
  assert.equal(S.parseHit(`{"p":"/${"a".repeat(200)}"}`), null);
  assert.equal(S.parseHit('{"p":"/","e":"made_up"}'), null);
  assert.equal(S.parseHit('{"p":"/","e":"buy_click"}').event, "buy_click");
});

test("a flood of different paths cannot grow the day's document without limit", () => {
  const doc = S.emptyDay();
  for (let i = 0; i < 1000; i++) S.applyHit(doc, view(`/p${i}`), false, "");
  assert.equal(Object.keys(doc.pv).length, 401);
  assert.equal(doc.pv["(other)"], 600);
});

test("one running copy of the function counts at most MINUTE_CAP hits a minute", () => {
  const t = Date.UTC(2026, 10, 14, 10, 0, 0);
  let ok = 0;
  for (let i = 0; i < 100; i++) if (S.underMinuteCap(t + i * 100)) ok++;
  assert.equal(ok, S.MINUTE_CAP);
  assert.equal(S.underMinuteCap(t + 60000), true);
});

test("referrers: our own pages are not a source", () => {
  assert.equal(S.referrerHost(""), "(direct)");
  assert.equal(S.referrerHost("https://www.google.com/search?q=x"), "google.com");
  assert.equal(S.referrerHost("https://agentwright.app/blog/"), "");
  assert.equal(S.referrerHost("garbage"), "(direct)");
});

// ---- Stage 0 (2026-12): land, hr, kit_click, price_seen ----

test("land and hr: recorded for a new visitor in the same write, not for later page views", async () => {
  const kv = fakeKv();
  const at = new Date("2026-11-14T01:40:00Z");
  await S.recordHit(kv, view("/blog/count-tokens-before-sending-claude/", { referrer: "https://www.google.com/" }), "a", "SK Broadband", at, noWait);
  assert.equal(kv.writes, 2, "new visitor: still the marker and the document, nothing more");
  await S.recordHit(kv, view("/"), "a", "SK Broadband", at, noWait);
  assert.equal(kv.writes, 3, "later page view: one write");
  await S.recordHit(kv, view("/faq/"), "b", "Comcast", new Date("2026-11-14T23:59:00Z"), noWait);
  await S.recordHit(kv, view("/blog/x/", { referrer: "https://agentwright.app/" }), "c", "Comcast", at, noWait);
  const d = day(kv);
  assert.deepEqual(d.land, { "/blog/count-tokens-before-sending-claude/|google.com": 1, "/faq/|(direct)": 1, "/blog/x/|(internal)": 1 });
  const h = zeros(); h[1] = 2; h[23] = 1;
  assert.deepEqual(d.hr, h);
  assert.equal(d.uv, 3);
  assert.equal(d.w, 7);
});

test("land: at most MAX land keys a day, the rest folded into (other)", () => {
  const doc = S.emptyDay();
  for (let i = 0; i < 300; i++) S.applyHit(doc, view(`/p${i}`, { referrer: "https://google.com/" }), true, "", NOW);
  assert.equal(Object.keys(doc.land).length, 151);
  assert.equal(doc.land["(other)"], 150);
  assert.equal(doc.hr[10], 300);
});

test("an old day document without land or hr is read and extended, not reset", () => {
  const old = JSON.stringify({ w: 9, uv: 3, pv: { "/": 5 }, ref: { "(direct)": 3 }, utm: {}, ev: { "preview_click:/": 1 }, net: { x: 3 } });
  const doc = S.parseDay(old);
  assert.equal(doc.uv, 3);
  assert.deepEqual(doc.land, {});
  assert.deepEqual(doc.hr, zeros());
  assert.deepEqual(S.parseDay(JSON.stringify({ hr: [1, 2] })).hr, zeros(), "a malformed hr is replaced");
  assert.deepEqual(S.parseDay(JSON.stringify({ land: [1] })).land, {}, "an array is not a map");
});

test("kit_click and price_seen: accepted only where they mean something", () => {
  assert.equal(S.parseHit('{"p":"/blog/x/","e":"kit_click"}').event, "kit_click");
  assert.equal(S.parseHit('{"p":"/","e":"kit_click"}'), null, "kit_click from / itself is not a way to the kit");
  assert.equal(S.parseHit('{"p":"/","e":"price_seen"}').event, "price_seen");
  assert.equal(S.parseHit('{"p":"/blog/x/","e":"price_seen"}'), null, "the pricing block is only on /");
  assert.equal(S.parseHit('{"p":"/blog/x/","e":"preview_click","k":1}').box, true);
  assert.equal(S.parseHit('{"p":"/blog/x/","e":"buy_click","k":true}').box, true);
  assert.equal(S.parseHit('{"p":"/blog/x/","e":"preview_click","k":"yes"}').box, false);
  assert.equal(S.parseHit('{"p":"/","e":"buy_click","k":1}').box, false, "no kit_click on /");
  assert.equal(S.parseHit('{"p":"/blog/x/","k":1}').box, false, "a page view is never a click");
  assert.equal(S.parseHit('{"p":"/blog/x/","e":"kit_click","k":1}').box, false, "kit_click is not counted twice");
});

test("every event is one write; a kit-box button counts its own event and kit_click in that one write", async () => {
  const kv = fakeKv();
  const hit = (raw) => S.recordHit(kv, S.parseHit(raw), "", "Comcast", NOW, noWait);
  await hit('{"p":"/blog/x/","e":"preview_click","k":1}');
  assert.equal(kv.writes, 1);
  await hit('{"p":"/blog/x/","e":"kit_click"}');
  await hit('{"p":"/blog/x/","e":"preview_click"}');
  await hit('{"p":"/","e":"price_seen"}');
  await hit('{"p":"/tools/claude-api-cost-calculator/","e":"buy_click","k":1}');
  assert.equal(kv.writes, 5);
  const d = day(kv);
  assert.deepEqual(d.ev, {
    "preview_click:/blog/x/": 2,
    "kit_click:/blog/x/": 2,
    "price_seen:/": 1,
    "buy_click:/tools/claude-api-cost-calculator/": 1,
    "kit_click:/tools/claude-api-cost-calculator/": 1,
  });
  assert.equal(d.uv, 0, "events never count visitors");
  assert.equal(d.w, 5);
  assert.deepEqual(d.hr, zeros());
});

test("worst case writes per visitor: unchanged for page views, one per event as before", async () => {
  // A visitor who lands on a post from Google, clicks the kit box's preview button, reads /inside/,
  // goes to / and scrolls to the pricing block.
  const kv = fakeKv();
  const rec = (h, v = "a") => S.recordHit(kv, h, v, "Comcast", NOW, noWait);
  await rec(view("/blog/x/", { referrer: "https://www.google.com/" }));
  await rec(S.parseHit('{"p":"/blog/x/","e":"preview_click","k":1}'), "");
  await rec(view("/inside/"));
  await rec(S.parseHit('{"p":"/inside/","e":"kit_click"}'), "");
  await rec(view("/"));
  await rec(S.parseHit('{"p":"/","e":"price_seen"}'), "");
  // 2 (new visitor) + 1 + 1 (page views) + 3 events = 7. Before stage 0 the same visit cost 5:
  // the kit_click and price_seen events did not exist.
  assert.equal(kv.writes, 7);
});

// ---- scripts/stats.mjs output ----
const { formatReport, bursts } = await import("../scripts/lib/stats-report.mjs");

/** A made-up day as the counter would write it (used for the sample in the PR too). */
export function simulatedDay() {
  const doc = S.emptyDay();
  const visit = (path, ref, hour, org = "SK Broadband") => S.applyHit(doc, view(path, { referrer: ref }), true, org, new Date(Date.UTC(2026, 11, 8, hour, 12)));
  for (let i = 0; i < 8; i++) visit("/blog/count-tokens-before-sending-claude/", "https://www.google.com/", 1);
  visit("/blog/prompt-caching-claude-agent-loop/", "https://www.google.com/", 6);
  visit("/", "", 9);
  visit("/", "https://bsky.app/", 13);
  visit("/blog/meter-claude-api-costs-per-user-nextjs/", "https://dev.to/", 14);
  S.applyHit(doc, view("/"), false, "", NOW);
  S.applyHit(doc, view("/inside/"), false, "", NOW);
  for (const raw of ['{"p":"/blog/count-tokens-before-sending-claude/","e":"preview_click"}', '{"p":"/blog/count-tokens-before-sending-claude/","e":"kit_click"}', '{"p":"/blog/meter-claude-api-costs-per-user-nextjs/","e":"preview_click","k":1}', '{"p":"/","e":"price_seen"}'])
    S.applyHit(doc, S.parseHit(raw), false, "", NOW);
  return doc;
}

test("stats.mjs prints landing pages by referrer, the hourly histogram with a burst note, kit_click by page and price_seen vs views of /", () => {
  const doc = simulatedDay();
  const ev = {};
  for (const [k, n] of Object.entries(doc.ev)) { const i = k.indexOf(":"); ev[`${k.slice(0, i)}  ${k.slice(i + 1)}`] = n; }
  const out = formatReport({ since: "2026-12-08", uv: { "2026-12-08": doc.uv }, pv: doc.pv, ref: doc.ref, ev, net: doc.net, writes: { "2026-12-08": doc.w }, days: [["2026-12-08", doc]] });
  if (process.env.PRINT_STATS_SAMPLE) console.log(out);
  assert.match(out, /8  \/blog\/count-tokens-before-sending-claude\/  ← google\.com/);
  assert.match(out, /1  \/  ← \(direct\)/);
  assert.match(out, /01h    8  #{40}/);
  assert.match(out, /NOTE: 2026-12-08: 8 of 12 new visitors arrived in one hour \(01:00 UTC\)/);
  assert.match(out, /kit_click by page[^\n]*\n\s+1  \/blog\/count-tokens-before-sending-claude\/\n\s+1  \/blog\/meter-claude-api-costs-per-user-nextjs\//);
  assert.match(out, /price_seen vs views of \/: 1 of 3 views of \/ scrolled the pricing block into view \(33%\)/);
});

test("stats.mjs: no burst note on quiet days, and days from before stage 0 are said to lack the new counters", () => {
  assert.deepEqual(bursts([["d", { hr: hours(3, 4) }]]), [], "4 visitors is below the minimum");
  const spread = zeros(); spread[1] = 3; spread[2] = 3;
  assert.deepEqual(bursts([["d", { hr: spread }]]), [], "half is not most");
  assert.equal(bursts([["d", { hr: hours(5, 5) }]])[0].hour, 5);
  const out = formatReport({ since: "2026-11-20", uv: { "2026-11-20": 3 }, days: [["2026-11-20", { uv: 3, pv: {} }]] });
  assert.match(out, /no day with these counters yet/);
});
