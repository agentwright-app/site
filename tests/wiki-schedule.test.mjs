// Dated release of wiki entries (`publish: YYYY-MM-DD`), the same way posts open on their date:
// the builder (today's wiki + one snapshot per future publish date in _asof/) and functions/_middleware.ts
// serving those files for a simulated date, as Cloudflare Pages would. Builds go to temporary folders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync, cpSync, statSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseWikiEntry, metaDescription, upcoming, loadWiki } from "../scripts/lib/wiki.mjs";

const root = join(import.meta.dirname, "..");
const FIX = join(root, "tests/fixtures/wiki");
const SITE = "https://agentwright.app";
const temps = [];
const tmp = (p) => { const d = mkdtempSync(join(tmpdir(), p)); temps.push(d); return d; };
process.on("exit", () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });

// Days in Korea time, as the build (BLOG_TODAY) and the middleware (todayInSeoul) use them.
const TODAY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const D = addDays(TODAY, 1); // the opening day of the test entries; the day before it is TODAY
const D2 = addDays(TODAY, 3);

const entry = (fm, body = "## A\n\nText.\n") => `---\n${fm}\n---\n${body}`;
const fm = (o) => Object.entries(o).map(([k, v]) => `${k}: ${v}`).join("\n");

// ---------------------------------------------------------------- contract

test("publish: optional YYYY-MM-DD; updated and read dates may reach it while the entry is not open", () => {
  const base = { title: "X", slug: "x", summary: "S.", kind: "term", ring: 2, category: "C" };
  const parse = (o, today = "2026-12-10") => parseWikiEntry(entry(fm({ ...base, ...o })), "content/wiki/x.md", { today });
  assert.equal(parse({ updated: "2026-12-01" }).publish, "");
  // Written a week ahead: updated = publish, both after today.
  assert.equal(parse({ publish: "2026-12-17", updated: "2026-12-17" }).publish, "2026-12-17");
  assert.throws(() => parse({ publish: "2026-12-17", updated: "2026-12-18" }), /updated 2026-12-18 is after publish \(2026-12-17\)/);
  assert.throws(() => parse({ publish: "17 Dec", updated: "2026-12-01" }), /publish must be YYYY-MM-DD/);
  // Once open, the usual rule: nothing after today.
  assert.throws(() => parse({ publish: "2026-12-05", updated: "2026-12-11" }), /updated 2026-12-11 is after today/);
  assert.throws(() => parse({ updated: "2026-12-11" }), /after today/);
  const src = (read) => `${fm({ ...base, publish: "2026-12-17", updated: "2026-12-17" })}\nsources:\n  - title: T\n    url: https://example.com/\n    read: ${read}`;
  assert.equal(parseWikiEntry(entry(src("2026-12-16")), "content/wiki/x.md", { today: "2026-12-10" }).sources[0].read, "2026-12-16");
  assert.throws(() => parseWikiEntry(entry(src("2026-12-18")), "content/wiki/x.md", { today: "2026-12-10" }), /source 1 read 2026-12-18 is after publish/);
});

test("meta description: the summary cut at a sentence or word boundary, at most 155 characters", () => {
  assert.equal(metaDescription("Short summary."), "Short summary.");
  const sentence = `${"A first sentence that is long enough to stand alone as a description of the term here".padEnd(100, ".")} Then a second sentence that runs well past the limit of one hundred and fifty-five characters.`;
  assert.equal(metaDescription(sentence), sentence.slice(0, sentence.indexOf(" Then")));
  const words = "Prompt caching is a feature of the Claude API that stores the processed form of a request's leading content, so that later requests starting with the same prefix are cheaper";
  const m = metaDescription(words);
  assert.ok(m.length <= 155, m);
  assert.ok(m.endsWith("…"), m);
  assert.ok(words.startsWith(m.slice(0, -1)), "cut, not rewritten");
  assert.match(words.slice(m.length - 1), /^\s/, "cut at a word boundary");
  for (let n = 150; n < 260; n += 7) assert.ok(metaDescription("x".repeat(n)).length <= 155);
});

test("an entry page: the meta description is cut, the lead and JSON-LD keep the whole summary", () => {
  const full = loadWiki(root, { dir: FIX }).find((e) => e.slug === "prompt-caching").summary;
  assert.ok(full.length > 155);
  const html = read(onD, "wiki/prompt-caching/index.html");
  const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const meta = decode(html.match(/<meta name="description" content="([^"]*)"/)[1]);
  assert.equal(meta, metaDescription(full));
  assert.ok(meta.length <= 155 && meta.length < full.length);
  assert.equal(decode(html.match(/<meta property="og:description" content="([^"]*)"/)?.[1] ?? meta), meta);
  assert.equal(decode(html.match(/<p class="lead">([\s\S]*?)<\/p>/)[1].replace(/<\/?b>/g, "")), full);
  const term = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).find((n) => n["@type"] === "DefinedTerm");
  assert.equal(term.description, full);
});

// ---------------------------------------------------------------- built site, D-1 and D

// Fixtures plus three entries written ahead: two open on D, one on D2.
const DIR = tmp("aw-wiki-sched-src-");
cpSync(FIX, DIR, { recursive: true });
const QUILL = { slug: "quillwort-queue", title: "Quillwort queue" };
writeFileSync(join(DIR, "quillwort-queue.md"), entry(fm({
  title: QUILL.title, slug: QUILL.slug, summary: "Quillwort queue is a made-up test term that links to [[tokens]] and has a category of its own.",
  kind: "term", ring: 3, category: "Queue theory", related: "[tokens, system-prompt]", publish: D, updated: D,
}), "## Overview\n\nIt counts [[tokens]] and repeats the system prompt.\n"));
// The fixtures ask for agent-loop ([[agent-loop|agent loop]] and related): it opens on D.
writeFileSync(join(DIR, "agent-loop.md"), entry(fm({
  title: "Agent loop", slug: "agent-loop", summary: "An agent loop calls the model, runs tools and repeats.", kind: "term", ring: 2, category: "AI agents",
  related: "[prompt-caching]", publish: D, updated: D,
})));
const BRINDLE = { slug: "brindle-lock", title: "Brindle lock" };
writeFileSync(join(DIR, "brindle-lock.md"), entry(fm({
  title: BRINDLE.title, slug: BRINDLE.slug, summary: "Brindle lock is a second made-up test term.", kind: "term", ring: 3, category: "Fundamentals",
  publish: D2, updated: D2,
})));

function build(today, dir = DIR) {
  const out = tmp("aw-wiki-sched-");
  execFileSync("node", ["scripts/build-blog.mjs"], { cwd: root, env: { ...process.env, BLOG_OUT: out, BLOG_TODAY: today, BLOG_PREVIEW: "", WIKI_DIR: dir }, stdio: "pipe" });
  return out;
}
const before = build(TODAY); // the deploy, made the day before D
const onD = build(D); // what a fresh deploy on D would hold
const read = (out, p) => readFileSync(join(out, p), "utf8");
const walk = (d, skip = () => false, acc = []) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const f = join(d, e.name);
    if (skip(f)) continue;
    if (e.isDirectory()) walk(f, skip, acc);
    else acc.push(f);
  }
  return acc;
};
// The site as served without the middleware: everything but the internal _asof/ and _schedule.json.
const publicFiles = (out) => walk(out, (f) => f === join(out, "_asof") || f === join(out, "_schedule.json"));
const traces = (files, words) => files.filter((f) => { const t = readFileSync(f, "latin1").toLowerCase(); return words.some((w) => t.includes(w.toLowerCase())); });

test("built as of the day before D: no trace of an entry that opens on D (slug and title, whole output)", () => {
  const files = publicFiles(before);
  assert.ok(files.length > 100);
  assert.deepEqual(traces(files, [QUILL.slug, QUILL.title, "quillwort", BRINDLE.slug, BRINDLE.title]), []);
  assert.ok(!existsSync(join(before, "wiki", QUILL.slug)));
  assert.ok(!existsSync(join(before, "wiki/category/queue-theory")), "a category with only unopened entries does not exist");
  // The pages that link to agent-loop still show it as not written.
  const pc = read(before, "wiki/prompt-caching/index.html");
  assert.match(pc, /<li class="missing-card"><b>Agent loop<\/b>/);
  assert.match(pc, /<span class="missing" title="Not written yet">agent loop<\/span>/);
  assert.doesNotMatch(pc, /href="\/wiki\/agent-loop\/"/);
  assert.match(read(before, "wiki/index.html"), /<p class="wk-count">4 entries in 3 categories<\/p>/);
  // Listed in the schedule (internal), not anywhere a visitor or crawler can read.
  const s = JSON.parse(read(before, "_schedule.json"));
  assert.deepEqual(s.wikiAsof, [D, D2]);
  assert.deepEqual(s.wiki, { "agent-loop": D, [BRINDLE.slug]: D2, [QUILL.slug]: D });
  assert.ok(s.asof.includes(D) && s.asof.includes(D2));
});

test("built as of D: the entry is everywhere (page, home, category, A-Z, recent, count, search, sitemap, links, backlinks)", () => {
  const page = read(onD, `wiki/${QUILL.slug}/index.html`);
  assert.match(page, /<h1>Quillwort queue<\/h1>/);
  const home = read(onD, "wiki/index.html");
  assert.match(home, /<p class="wk-count">6 entries in 4 categories<\/p>/);
  assert.match(home, /<h3><a href="\/wiki\/category\/queue-theory\/">Queue theory<\/a> <span>1<\/span><\/h3>/);
  assert.match(home, /<div class="wk-az-group"><h3 id="az-q">Q<\/h3><ul><li><a href="\/wiki\/quillwort-queue\/">Quillwort queue<\/a><\/li>/);
  assert.match(home.match(/<ol class="wk-recent">[\s\S]*?<\/ol>/)[0], new RegExp(`quillwort-queue/">Quillwort queue</a> <time datetime="${D}">`));
  assert.ok(existsSync(join(onD, "wiki/category/queue-theory/index.html")));
  assert.ok(JSON.parse(read(onD, "wiki/search.json")).some((e) => e.s === QUILL.slug));
  const sitemap = read(onD, "sitemap.xml");
  assert.ok(sitemap.includes(`<loc>${SITE}/wiki/quillwort-queue/</loc><lastmod>${D}</lastmod>`));
  assert.ok(sitemap.includes(`<loc>${SITE}/wiki/category/queue-theory/</loc><lastmod>${D}</lastmod>`));
  for (const [, lastmod] of sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)) assert.ok(lastmod <= D, lastmod);
  // Links that were "not written yet" are real links now; backlinks include the new entries.
  const pc = read(onD, "wiki/prompt-caching/index.html");
  assert.match(pc, /<li><a href="\/wiki\/agent-loop\/">Agent loop<\/a>/);
  assert.match(pc, /<a href="\/wiki\/agent-loop\/">agent loop<\/a>/);
  assert.match(read(onD, "wiki/tokens/index.html"), /<ul class="links-here">.*<a href="\/wiki\/quillwort-queue\/">Quillwort queue<\/a>/);
  // The D2 entry is still absent.
  assert.deepEqual(traces(publicFiles(onD), [BRINDLE.slug, BRINDLE.title]), []);
});

test("the D snapshot built the day before equals a fresh build on D (whole wiki, sitemap, blog index, feed)", () => {
  const snap = join(before, "_asof", D);
  const a = walk(join(snap, "wiki")).map((f) => f.slice(snap.length)).sort();
  const b = walk(join(onD, "wiki")).map((f) => f.slice(onD.length)).sort();
  assert.deepEqual(a, b);
  for (const p of a) assert.equal(read(snap, p), read(onD, p), p);
  for (const p of ["sitemap.xml", "feed.xml", "blog/index.html"]) assert.equal(read(snap, p), read(onD, p), p);
});

test("feed.xml is byte-identical with and without wiki entries, scheduled ones included", () => {
  const empty = tmp("aw-wiki-sched-empty-");
  assert.equal(read(before, "feed.xml"), read(build(TODAY, empty), "feed.xml"));
  // The feed served on D (from the snapshot) is the feed a build on D without any wiki entry has.
  assert.equal(read(before, `_asof/${D}/feed.xml`), read(build(D, empty), "feed.xml"));
  assert.doesNotMatch(read(before, `_asof/${D}/feed.xml`), /\/wiki\//);
});

// ---------------------------------------------------------------- served through the middleware

// functions/_middleware.ts runs as-is (Node strips the types) against the built folder, with ASSETS
// answering like Cloudflare Pages: /x/ serves x/index.html, /x redirects to /x/, a missing file is 404.html.
const mwDir = tmp("aw-wiki-mw-");
copyFileSync(join(root, "functions/_middleware.ts"), join(mwDir, "_middleware.mts"));
const mw = await import(pathToFileURL(join(mwDir, "_middleware.mts")));

const fetched = [];
function assets(out) {
  return {
    async fetch(input) {
      // The middleware passes a URL (or a Request from next()).
      const u = new URL(input instanceof URL || typeof input === "string" ? input : input.url);
      fetched.push(u.pathname);
      const p = decodeURIComponent(u.pathname);
      const f = join(out, p);
      if (p.endsWith("/") && existsSync(join(f, "index.html"))) return new Response(readFileSync(join(f, "index.html")), { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
      if (!p.endsWith("/") && existsSync(f) && statSync(f).isFile()) return new Response(readFileSync(f), { status: 200 });
      if (!p.endsWith("/") && existsSync(join(f, "index.html"))) return new Response(null, { status: 308, headers: { location: `${p}/` } });
      return new Response(readFileSync(join(out, "404.html")), { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
    },
  };
}
// Requests one path as on `day` (Korea time), by pinning the clock the middleware reads.
async function serve(out, path, day) {
  const RealDate = globalThis.Date;
  const fixed = RealDate.parse(`${day}T12:00:00+09:00`);
  globalThis.Date = class extends RealDate {
    constructor(...a) { super(...(a.length ? a : [fixed])); }
    static now() { return fixed; }
  };
  try {
    const env = { ASSETS: assets(out) };
    const request = new Request(`${SITE}${path}`);
    const res = await mw.onRequest({ request, env, next: () => env.ASSETS.fetch(request) });
    return { status: res.status, location: res.headers.get("location"), text: res.status === 200 ? await res.text() : "" };
  } finally {
    globalThis.Date = RealDate;
  }
}

test("served by the middleware: the entry opens on D without a new deploy, and not a day earlier", async () => {
  fetched.length = 0;
  await serve(before, "/wiki/", TODAY);
  assert.deepEqual(fetched, ["/_schedule.json", "/wiki/"], "the middleware read the schedule, then served the page");
  // Day before D: 404, absent from every wiki page, search data and sitemap that a visitor can reach.
  assert.equal((await serve(before, `/wiki/${QUILL.slug}/`, TODAY)).status, 404);
  assert.equal((await serve(before, "/wiki/category/queue-theory/", TODAY)).status, 404);
  const reach = ["/wiki/", "/wiki/search.json", "/sitemap.xml", "/feed.xml", "/blog/", "/wiki/tokens/", "/wiki/prompt-caching/", "/wiki/category/fundamentals/"];
  for (const p of reach) {
    const r = await serve(before, p, TODAY);
    assert.equal(r.status, 200, p);
    assert.doesNotMatch(r.text, /quillwort/i, p);
  }
  // Every URL in the served sitemap, crawled on that day.
  const locs = [...(await serve(before, "/sitemap.xml", TODAY)).text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].slice(SITE.length));
  for (const p of locs.filter((l) => l.startsWith("/wiki/"))) assert.doesNotMatch((await serve(before, p, TODAY)).text, /quillwort/i, p);

  // D: the same deploy serves exactly what a fresh build on D holds.
  for (const p of [`/wiki/${QUILL.slug}/`, "/wiki/agent-loop/", "/wiki/", "/wiki/search.json", "/wiki/category/queue-theory/", "/wiki/tokens/", "/wiki/prompt-caching/", "/sitemap.xml"]) {
    const r = await serve(before, p, D);
    assert.equal(r.status, 200, p);
    const file = p.endsWith("/") ? `${p}index.html` : p;
    assert.equal(r.text, read(onD, file), p);
  }
  assert.equal((await serve(before, `/wiki/${BRINDLE.slug}/`, D)).status, 404);
  // A day later still the D snapshot; on D2 the next entry opens.
  assert.match((await serve(before, "/wiki/", addDays(D, 1))).text, /6 entries/);
  assert.equal((await serve(before, `/wiki/${BRINDLE.slug}/`, D2)).status, 200);
  assert.match((await serve(before, "/wiki/", D2)).text, /7 entries/);
  assert.match((await serve(before, "/sitemap.xml", D2)).text, /\/wiki\/brindle-lock\//);
  // Unchanged behaviour: internal files stay hidden, /wiki/x redirects to /wiki/x/, other pages pass through.
  for (const p of ["/_schedule.json", `/_asof/${D}/wiki/`, `/_asof/${D}/wiki/${QUILL.slug}/`]) assert.equal((await serve(before, p, D)).status, 404, p);
  assert.equal((await serve(before, `/wiki/${QUILL.slug}`, TODAY)).status, 404);
  assert.equal((await serve(before, "/wiki/tokens", D)).status, 308);
  // The opened entry without its slash or with index.html redirects to its directory URL, query kept.
  for (const p of [`/wiki/${QUILL.slug}`, `/wiki/${QUILL.slug}/index.html`]) {
    const r = await serve(before, p, D);
    assert.deepEqual([r.status, r.location], [308, `/wiki/${QUILL.slug}/`], p);
  }
  assert.equal((await serve(before, "/wiki/?q=tok", D)).status, 200);
  assert.equal((await serve(before, `/wiki/${BRINDLE.slug}`, D)).status, 404);
  assert.equal((await serve(before, "/wiki/no-such-entry/", D)).status, 404);
  assert.equal((await serve(before, "/inside/", TODAY)).status, 200);
});

test("served by the middleware: encoded or doubled slashes do not reach internal files or unopened entries", async () => {
  // Pages decodes %XX once and ignores repeated slashes when it looks up a file, so each of these is
  // the internal or unopened path in disguise.
  const hidden = [
    "/%5Fschedule.json", "/%5fschedule.json", "//_schedule.json", "/wiki/..%2F_schedule.json",
    `/%5Fasof/${D}/wiki/${QUILL.slug}/`, `//_asof/${D}/wiki/${QUILL.slug}/`, `/wiki/..%2F_asof/${D}/wiki/${QUILL.slug}/`,
    `/wiki/%2E%2E%2F_asof/${D}/wiki/${QUILL.slug}/`, `/%77iki/${QUILL.slug}/`, `//wiki/${QUILL.slug}/`,
    `/wiki/quillwort%2Dqueue/`, `/wiki/${QUILL.slug}%2F`, "/%E0%A4%A",
  ];
  for (const p of hidden) {
    const r = await serve(before, p, TODAY);
    assert.equal(r.status, 404, p);
    assert.doesNotMatch(r.text, /quillwort|builtOn/i, p);
  }
  // A future post the same way.
  const posts = JSON.parse(read(before, "_schedule.json")).posts;
  const future = Object.keys(posts).find((s) => posts[s] > TODAY);
  if (future) for (const p of [`/blog/%${future.charCodeAt(0).toString(16)}${future.slice(1)}/`, `//blog/${future}/`, `/blog/${future}%2F`]) assert.equal((await serve(before, p, TODAY)).status, 404, p);
  // Ordinary pages are unaffected; on D the opened entry is reachable the same ways.
  assert.equal((await serve(before, "/wiki/tokens/", TODAY)).status, 200);
  assert.equal((await serve(before, `//wiki/${QUILL.slug}/`, D)).status, 200);
  assert.deepEqual(Object.values(await serve(before, "/wiki/tokens/index", D)).slice(0, 2), [308, "/wiki/tokens/"]);
});

test("resolve: wiki paths use the newest wiki snapshot on or before today; unopened entries are 404", () => {
  const s = { builtOn: "2026-12-11", posts: {}, asof: ["2026-12-12", "2026-12-14"], wikiAsof: ["2026-12-12", "2026-12-14"], wiki: { a: "2026-12-12", b: "2026-12-14" } };
  assert.equal(mw.resolve("/wiki/", s, "2026-12-11"), null);
  assert.deepEqual(mw.resolve("/wiki/a/", s, "2026-12-11"), { notFound: true });
  assert.deepEqual(mw.resolve("/wiki/a/", s, "2026-12-12"), { rewrite: "/_asof/2026-12-12/wiki/a/", wiki: true });
  assert.deepEqual(mw.resolve("/wiki/search.json", s, "2026-12-13"), { rewrite: "/_asof/2026-12-12/wiki/search.json", wiki: true });
  assert.deepEqual(mw.resolve("/wiki/b/", s, "2026-12-13"), { notFound: true });
  assert.deepEqual(mw.resolve("/wiki/category/x/", s, "2026-12-30"), { rewrite: "/_asof/2026-12-14/wiki/category/x/", wiki: true });
  assert.deepEqual(mw.resolve("/sitemap.xml", s, "2026-12-13"), { rewrite: "/_asof/2026-12-12/sitemap.xml" });
  assert.deepEqual(mw.resolve("/wiki/a", s, "2026-12-12"), { redirect: "/wiki/a/" });
  assert.deepEqual(mw.resolve("/wiki/a/index.html", s, "2026-12-12"), { redirect: "/wiki/a/" });
  assert.equal(mw.resolve("/wiki/c", s, "2026-12-11"), null, "no snapshot yet: Pages answers");
  assert.deepEqual(mw.resolve("/wiki/a", s, "2026-12-11"), { notFound: true });
  // A schedule from before this change (no wiki keys) leaves the wiki alone.
  assert.equal(mw.resolve("/wiki/a/", { builtOn: "x", posts: {}, asof: [] }, "2026-12-11"), null);
});

// ---------------------------------------------------------------- wiki-wanted

test("wiki-wanted counts unopened entries as written; --schedule lists them by publish date", () => {
  const env = { ...process.env, WIKI_DIR: DIR, BLOG_TODAY: TODAY };
  const out = execFileSync("node", ["scripts/wiki-wanted.mjs"], { cwd: root, env, encoding: "utf8" });
  assert.match(out, /^\d+ wanted term\(s\) from 7 entries, 3 not open yet:/);
  assert.doesNotMatch(out, /agent-loop/, "written for D, so no longer wanted");
  const sched = execFileSync("node", ["scripts/wiki-wanted.mjs", "--schedule"], { cwd: root, env, encoding: "utf8" }).trim().split("\n");
  assert.match(sched[0], new RegExp(`^3 entries not open yet \\(today ${TODAY}; 4 open\\):`));
  assert.match(sched[1], new RegExp(`^${D}\\s+\\+1d\\s+agent-loop\\s+Agent loop \\(AI agents\\)$`));
  assert.match(sched[2], /^\s{10}\s+\+1d\s+quillwort-queue\s+Quillwort queue \(Queue theory\)$/);
  assert.match(sched[3], new RegExp(`^${D2}\\s+\\+3d\\s+brindle-lock`));
  assert.deepEqual(upcoming(loadWiki(root, { dir: DIR }), D).map((e) => e.slug), [BRINDLE.slug]);
  const none = execFileSync("node", ["scripts/wiki-wanted.mjs", "--schedule"], { cwd: root, env: { ...env, WIKI_DIR: FIX }, encoding: "utf8" });
  assert.match(none, /^No upcoming entries/);
});
