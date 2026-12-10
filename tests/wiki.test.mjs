// The wiki (scripts/lib/wiki.mjs): the entry contract, links, citations, figures, and the built pages.
// Builds use tests/fixtures/wiki (WIKI_DIR) into temporary folders, never dist/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseWikiEntry, loadWiki, checkCollisions, autoLink, explicitLinks, citations, headings, sanitizeSvg, renderFigure, buildWikiModel,
} from "../scripts/lib/wiki.mjs";

const root = join(import.meta.dirname, "..");
const FIX = join(root, "tests/fixtures/wiki");
const SITE = "https://agentwright.app";
const TODAY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const temps = [];
const tmp = (p) => { const d = mkdtempSync(join(tmpdir(), p)); temps.push(d); return d; };
process.on("exit", () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
const quiet = () => {};

const entry = (fm, body = "## A\n\nText.\n") => `---\n${fm}\n---\n${body}`;
const GOOD = `title: Prompt caching
slug: prompt-caching
summary: One sentence.
kind: term            # term | code
ring: 1               # 1 = Claude agents & SaaS
category: Claude API  # one category name
aliases: [prompt cache, "cached prompt"]
related: [tool-use, tokens]
figure: prompt-caching-prefix.svg
figure_caption: A cache entry covers the request.
sources:
  - title: Prompt caching - Claude Docs
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
    read: 2026-12-10
updated: 2026-12-10`;

// ---------------------------------------------------------------- contract

test("the contract's example front matter parses, comments and quotes included", () => {
  const e = parseWikiEntry(entry(GOOD), "content/wiki/prompt-caching.md", { today: "2026-12-10" });
  assert.equal(e.kind, "term");
  assert.equal(e.ring, 1);
  assert.equal(e.category, "Claude API");
  assert.deepEqual(e.aliases, ["prompt cache", "cached prompt"]);
  assert.deepEqual(e.related, ["tool-use", "tokens"]);
  assert.equal(e.figure, "prompt-caching-prefix.svg");
  assert.equal(e.figureCaption, "A cache entry covers the request.");
  assert.deepEqual(e.sources, [{ title: "Prompt caching - Claude Docs", url: "https://platform.claude.com/docs/en/build-with-claude/prompt-caching", read: "2026-12-10" }]);
});

test("contract problems fail with every problem named", () => {
  const bad = (fm, re, file = "content/wiki/prompt-caching.md", body) =>
    assert.throws(() => parseWikiEntry(entry(fm, body), file, { today: "2026-12-10" }), re);
  bad(GOOD.replace(/^summary:.*$/m, ""), /summary is required/);
  bad(GOOD.replace("kind: term ", "kind: concept "), /kind must be term or code/);
  bad(GOOD.replace("ring: 1 ", "ring: 4 "), /ring must be 1, 2 or 3/);
  bad(GOOD, /does not match the file name/, "content/wiki/other.md");
  bad(GOOD.replace("updated: 2026-12-10", "updated: 2026-12-11"), /after today/);
  bad(GOOD.replace("updated: 2026-12-10", "updated: 10 Dec"), /updated must be YYYY-MM-DD/);
  bad(GOOD.replace(/^figure_caption:.*$/m, ""), /figure needs figure_caption/);
  bad(GOOD.replace(/^    url:.*$/m, ""), /source 1 needs title and url/);
  bad(GOOD, /no footnote definitions/, undefined, "Text.[^1]\n\n[^1]: Prompt caching\n");
  assert.throws(() => parseWikiEntry("no front matter", "x.md"), /missing front matter/);
  // One message lists several problems.
  assert.throws(() => parseWikiEntry(entry(GOOD.replace("kind: term ", "kind: x ").replace("ring: 1 ", "ring: 9 ")), "content/wiki/prompt-caching.md"), /kind must.*ring must/);
});

test("one title or alias may not belong to two entries", () => {
  const a = { slug: "a", title: "Token", aliases: [] };
  const b = { slug: "b", title: "Tokens", aliases: ["token"] };
  assert.throws(() => checkCollisions([a, b]), /"token" is the title or an alias of both a and b/);
  assert.throws(() => checkCollisions([a, { ...a }]), /slug a is used twice/);
});

test("the fixtures load; README.md is not an entry", () => {
  const es = loadWiki(root, { dir: FIX, today: TODAY });
  assert.deepEqual(es.map((e) => e.slug), ["cache-read-share", "prompt-caching", "system-prompt", "tokens"]);
  assert.deepEqual(loadWiki(root, { dir: join(root, "content/wiki") }).map((e) => e.slug).filter((s) => s === "README"), []);
});

// ---------------------------------------------------------------- links

const href = (s) => `/wiki/${s}/`;
const TERMS = [["Prompt caching", "prompt-caching"], ["prompt cache", "prompt-caching"], ["Tokens", "tokens"], ["token", "tokens"], ["System prompt", "system-prompt"], ["Prompt", "prompt"]];

test("auto-link: first occurrence only, case-insensitive, whole words, longest match first", () => {
  const { html, linked } = autoLink("<p>The SYSTEM PROMPT and the system prompt; tokens, a token, tokenizer.</p>", { terms: TERMS, self: "x", href });
  assert.equal(html, '<p>The <a href="/wiki/system-prompt/">SYSTEM PROMPT</a> and the system prompt; <a href="/wiki/tokens/">tokens</a>, a token, tokenizer.</p>');
  assert.deepEqual([...linked].sort(), ["system-prompt", "tokens"]);
});

test("auto-link: never in code, headings, links, figures, citations or to the page itself", () => {
  const src = '<h2>Tokens</h2><p><code>tokens</code> <a href="/x/">tokens</a> prompt caching</p><figure class="wk-fig"><svg><text>tokens</text></svg><figcaption>tokens</figcaption></figure><pre><code>tokens</code></pre><p>tokens</p>';
  const { html } = autoLink(src, { terms: TERMS, self: "prompt-caching", href });
  assert.ok(html.startsWith('<h2>Tokens</h2><p><code>tokens</code> <a href="/x/">tokens</a> prompt caching</p>'), html);
  assert.ok(html.endsWith('<p><a href="/wiki/tokens/">tokens</a></p>'), html);
  assert.equal((html.match(/href="\/wiki\//g) ?? []).length, 1);
});

test("auto-link: an entry already linked with [[...]] is not linked again", () => {
  const { html } = autoLink('<p><a href="/wiki/tokens/">Tokens</a> and tokens.</p>', { terms: TERMS, self: "x", already: new Set(["tokens"]), href });
  assert.equal(html, '<p><a href="/wiki/tokens/">Tokens</a> and tokens.</p>');
});

test("[[slug]] links an existing entry; a missing one is plain dotted text and recorded", () => {
  const titles = { tokens: "Tokens" };
  const r = explicitLinks("<p>[[tokens]], [[tokens|the units]], [[agent-loop]], [[agent-loop|an agent loop]] <code>[[tokens]]</code></p>", {
    exists: (s) => s in titles, href, titleOf: (s) => titles[s],
  });
  assert.equal(r.html, '<p><a href="/wiki/tokens/">Tokens</a>, <a href="/wiki/tokens/">the units</a>, <span class="missing" title="Not written yet">agent loop</span>, <span class="missing" title="Not written yet">an agent loop</span> <code>[[tokens]]</code></p>');
  assert.deepEqual([...r.linked], ["tokens"]);
  assert.deepEqual([...r.missing], ["agent-loop"]);
});

test("citations: [^n] becomes a superscript link to source n; a number without a source fails", () => {
  const { html } = citations("<p>Read back.[^1] Also[^2]. <code>[^9]</code></p>", 2, "x.md");
  assert.equal(html, '<p>Read back.<sup class="ref"><a href="#src-1">[1]</a></sup> Also<sup class="ref"><a href="#src-2">[2]</a></sup>. <code>[^9]</code></p>');
  assert.throws(() => citations("<p>x[^3]</p>", 2, "x.md"), /x\.md: citation \[\^3\] but the entry has 2 sources/);
});

test("headings are numbered with ids that never take a tail section's id", () => {
  const { html, toc } = headings("<h2>Overview</h2><p>x</p><h2>Sources</h2><h2>Overview</h2>", ["related", "links-here", "sources"]);
  assert.deepEqual(toc.map((t) => t.id), ["overview", "sources-2", "overview-2"]);
  assert.match(html, /<h2 id="overview"><span class="n">1<\/span>Overview<\/h2>/);
});

// ---------------------------------------------------------------- figures

test("sanitising removes scripts, event attributes, styles and external references, and prefixes ids", () => {
  const s = sanitizeSvg(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 50" width="100" onload="alert(1)">
<title>A box</title><style>rect{fill:red}</style><script>alert(1)</script>
<defs><clipPath id="c"><rect x="0" y="0" width="10" height="10"/></clipPath></defs>
<rect class="box" x="1" y="1" width="20" height="20" onclick="alert(2)" style="fill:red" clip-path="url(#c)"/>
<a href="https://evil.example/"><text class="t">click</text></a>
<image href="https://evil.example/x.png"/><foreignObject><div>html</div></foreignObject>
<use href="#c"/><use xlink:href="https://evil.example/s.svg#x"/>
<path class="line" d="M0 0 H10" marker-end="url(https://evil.example/m)"/><path class="arrow" d="M0 0" marker-end="url(#wk-arrow)"/>
</svg>`, { prefix: "p-" });
  assert.deepEqual(s.errors, []);
  assert.deepEqual(s.viewBox, [0, 0, 100, 50]);
  assert.equal(s.title, "A box");
  for (const bad of ["script", "alert", "onload", "onclick", "style", "evil", "foreignObject", "<image", "<a ", "html"]) assert.ok(!s.svg.includes(bad), `${bad} survived: ${s.svg}`);
  assert.match(s.svg, /<clipPath id="p-c">/);
  assert.match(s.svg, /clip-path="url\(#p-c\)"/);
  assert.match(s.svg, /<use href="#p-c"\/>/);
  assert.match(s.svg, /marker-end="url\(#wk-arrow\)"/, "shared arrowheads keep their id");
  assert.ok(s.warnings.length >= 8, s.warnings.join("\n"));
});

test("a fixed colour, a missing viewBox or broken markup is an error", () => {
  assert.match(sanitizeSvg('<svg viewBox="0 0 10 10"><rect fill="#ff0000"/></svg>').errors.join(), /fixed colour fill="#ff0000"/);
  assert.match(sanitizeSvg('<svg viewBox="0 0 10 10"><rect stroke="black"/></svg>').errors.join(), /fixed colour stroke="black"/);
  assert.deepEqual(sanitizeSvg('<svg viewBox="0 0 10 10"><rect fill="none" stroke="currentColor"/><rect fill="var(--accent)"/></svg>').errors, []);
  assert.match(sanitizeSvg('<svg width="10"><rect/></svg>').errors.join(), /needs a viewBox/);
  assert.match(sanitizeSvg('<svg viewBox="0 0 10 10"><g><rect/></svg>').errors.join(), /malformed/);
  assert.match(sanitizeSvg("<div></div>").errors.join(), /must start with <svg>/);
});

test("the SVG examples in content/wiki/README.md are clean (no errors, nothing removed)", () => {
  const readme = readFileSync(join(root, "content/wiki/README.md"), "utf8");
  const blocks = [...readme.matchAll(/```svg\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(blocks.length, 3);
  for (const b of blocks) {
    const s = sanitizeSvg(b);
    assert.deepEqual(s.errors, []);
    assert.deepEqual(s.warnings, []);
    assert.ok(s.title.length > 10);
  }
});

test("a figure is inlined with its alt text and caption; missing alt or caption fails the build", () => {
  const html = renderFigure({ dir: FIX, name: "request-flow.svg", alt: "App to API", caption: "One round trip.", index: 1, warn: quiet });
  assert.match(html, /^<figure class="wk-fig"><div class="wk-fig-box"[^>]*><svg class="wk-svg" viewBox="0 0 560 120" role="img" aria-label="App to API" style="width:560px;min-width:420px">/);
  assert.match(html, /<figcaption>One round trip\.<\/figcaption><\/figure>$/);
  assert.doesNotMatch(html, /<img/);
  const dir = tmp("aw-wiki-fig-");
  mkdirSync(join(dir, "figures"));
  writeFileSync(join(dir, "figures/x.svg"), readFileSync(join(FIX, "figures/request-flow.svg")));
  const md = (img) => entry("title: X\nslug: x\nsummary: S.\nkind: term\nring: 2\ncategory: C\nupdated: 2026-12-01", `## A\n\n${img}\n`);
  const model = (img) => { writeFileSync(join(dir, "x.md"), md(img)); return buildWikiModel(loadWiki(root, { dir }), { dir, warn: quiet }); };
  assert.ok(model('![Alt](figure:x.svg "Cap")').rendered.get("x").html.includes('aria-label="Alt"'));
  assert.throws(() => model('![](figure:x.svg "Cap")'), /figure x\.svg needs alt text/);
  assert.throws(() => model("![Alt](figure:x.svg)"), /figure x\.svg needs a caption/);
  assert.throws(() => model('![Alt](figure:nope.svg "Cap")'), /figure nope\.svg not found/);
  assert.throws(() => model('Text ![Alt](figure:x.svg "Cap") more'), /line of its own/);
  // The info-box figure takes its alt text from the SVG's <title>.
  writeFileSync(join(dir, "figures/y.svg"), '<svg viewBox="0 0 256 40"><rect class="box" width="10" height="10"/></svg>');
  assert.throws(() => renderFigure({ dir, name: "y.svg", alt: "", caption: "Cap", mode: "infobox", warn: quiet }), /needs alt text \(a <title> in the SVG\)/);
});

// ---------------------------------------------------------------- link graph

test("backlinks come from body links and related lists; wanted terms are counted per entry", () => {
  const es = loadWiki(root, { dir: FIX, today: TODAY });
  const m = buildWikiModel(es, { dir: FIX, warn: quiet });
  assert.deepEqual(m.backlinks.get("tokens"), ["prompt-caching", "system-prompt"].sort((a, b) => m.bySlug.get(a).title.localeCompare(m.bySlug.get(b).title)));
  assert.deepEqual(m.backlinks.get("prompt-caching").sort(), ["cache-read-share", "system-prompt", "tokens"]);
  assert.deepEqual(m.wanted, [
    { slug: "agent-loop", count: 2, from: ["prompt-caching", "system-prompt"] },
    { slug: "tokenizer", count: 1, from: ["tokens"] },
    { slug: "usage-metering", count: 1, from: ["prompt-caching"] },
  ]);
  // The page never links to itself, and "prompt cache" inside inline code stays plain.
  const pc = m.rendered.get("prompt-caching").html;
  assert.doesNotMatch(pc, /href="\/wiki\/prompt-caching\/"/);
  assert.match(pc, /<code>prompt cache<\/code>/);
  // Each auto-linked entry is linked once.
  assert.equal((pc.match(/href="\/wiki\/tokens\/"/g) ?? []).length, 1);
});

test("node scripts/wiki-wanted.mjs prints the wanted list, most wanted first", () => {
  const out = execFileSync("node", ["scripts/wiki-wanted.mjs"], { cwd: root, env: { ...process.env, WIKI_DIR: FIX }, encoding: "utf8" });
  const lines = out.trim().split("\n");
  assert.match(lines[0], /^3 wanted term\(s\) from 4 entries/);
  assert.match(lines[1], /^\s+2\s+agent-loop\s+← prompt-caching, system-prompt$/);
});

// ---------------------------------------------------------------- built site

function build(env) {
  const out = tmp("aw-wiki-build-");
  execFileSync("node", ["scripts/build-blog.mjs"], { cwd: root, env: { ...process.env, BLOG_OUT: out, BLOG_TODAY: TODAY, BLOG_PREVIEW: "", ...env }, stdio: "pipe" });
  return out;
}
const fx = build({ WIKI_DIR: FIX });
const read = (out, p) => readFileSync(join(out, p), "utf8");
const lds = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test("wiki pages are in the sitemap with lastmod = updated, never after today", () => {
  const sitemap = read(fx, "sitemap.xml");
  const rows = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)].map((m) => [m[1], m[2]]);
  const wiki = Object.fromEntries(rows.filter(([loc]) => loc.startsWith(`${SITE}/wiki/`)));
  assert.deepEqual(wiki, {
    [`${SITE}/wiki/`]: "2026-12-10",
    [`${SITE}/wiki/cache-read-share/`]: "2026-12-09",
    [`${SITE}/wiki/prompt-caching/`]: "2026-12-10",
    [`${SITE}/wiki/system-prompt/`]: "2026-12-05",
    [`${SITE}/wiki/tokens/`]: "2026-12-08",
    [`${SITE}/wiki/category/ai-agents/`]: "2026-12-05",
    [`${SITE}/wiki/category/claude-api/`]: "2026-12-10",
    [`${SITE}/wiki/category/fundamentals/`]: "2026-12-08",
  });
  for (const [loc, lastmod] of Object.entries(wiki)) {
    assert.ok(lastmod <= TODAY, `${loc}: ${lastmod}`);
    assert.equal(read(fx, loc.slice(SITE.length) + "index.html").match(/<link rel="canonical" href="([^"]+)"/)[1], loc);
  }
});

test("an entry page: title, description, DefinedTerm or TechArticle, breadcrumb, sources, edit link", () => {
  const html = read(fx, "wiki/prompt-caching/index.html");
  assert.match(html, /<title>Prompt caching · Agentwright Wiki<\/title>/);
  assert.match(html, /<meta name="description" content="Prompt caching is a feature/);
  const nodes = lds(html);
  const term = nodes.find((n) => n["@type"] === "DefinedTerm");
  assert.equal(term.name, "Prompt caching");
  assert.equal(term.dateModified, "2026-12-10");
  assert.deepEqual(term.alternateName, ["prompt cache", "cache breakpoint"]);
  const crumbs = nodes.find((n) => n["@type"] === "BreadcrumbList").itemListElement.map((i) => i.name);
  assert.deepEqual(crumbs, ["Home", "Wiki", "Claude API", "Prompt caching"]);
  assert.equal(lds(read(fx, "wiki/cache-read-share/index.html")).find((n) => n["@type"] === "TechArticle")?.about?.["@type"], "DefinedTerm");
  assert.match(html, /<li id="src-1"><a href="https:\/\/platform\.claude\.com\/docs\/en\/build-with-claude\/prompt-caching" rel="external noopener">Prompt caching<\/a> <span class="host">platform\.claude\.com<\/span> <span class="acc">· read <time datetime="2026-12-10">10 Dec 2026<\/time><\/span><\/li>/);
  assert.ok(html.includes('href="https://github.com/agentwright-app/site/edit/main/content/wiki/prompt-caching.md"'));
  assert.ok(html.includes("Suggestions may be used freely by the site."));
  assert.ok(html.includes("© Agentwright. Text may be quoted with a link back."));
  assert.doesNotMatch(html, /hreflang|한국어/, "no Korean version exists");
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1);
  assert.match(html, /<h2 id="links-here" class="tail"><span class="n">6<\/span>What links here<\/h2>/);
  assert.match(html, /<li class="missing-card"><b>Agent loop<\/b>/);
});

test("the kit line is on ring 1 entries only, counted like a kit-box button, with no Buy link in the article", () => {
  const kitLine = /<aside class="kitbox kitline"[^>]*><p>Agentwright Starter implements this: <a class="kb-btn" href="\/inside\/">see what's inside<\/a>\.<\/p><\/aside>/;
  const article = (p) => read(fx, p).match(/<article>[\s\S]*<\/article>/)[0];
  assert.match(article("wiki/prompt-caching/index.html"), kitLine);
  assert.match(article("wiki/cache-read-share/index.html"), kitLine);
  for (const p of ["wiki/tokens/index.html", "wiki/system-prompt/index.html"]) assert.doesNotMatch(article(p), /kitline|\/inside\//, p);
  for (const p of ["wiki/prompt-caching/index.html", "wiki/tokens/index.html"]) assert.doesNotMatch(article(p), /buy\.polar\.sh|\$99/);
  // The visit beacon is on wiki pages like on every other page.
  assert.ok(read(fx, "wiki/tokens/index.html").includes("/api/hit"));
});

test("every page has Wiki in the header menu (current on wiki pages) and in the footer", () => {
  const walk = (d, acc = []) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory() && e.name !== "_asof") walk(f, acc);
      else if (e.name.endsWith(".html")) acc.push(f);
    }
    return acc;
  };
  const files = walk(fx);
  assert.ok(files.length > 80);
  for (const f of files) {
    const html = readFileSync(f, "utf8");
    if (!html.includes("<header>")) continue;
    assert.match(html, /<nav><a href="\/inside\/"[^>]*>What's inside<\/a>.*<a href="\/wiki\/"( aria-current="page")?>Wiki<\/a><a href="\/blog\/"/, f);
    assert.match(html, /<footer>[\s\S]*<a href="\/wiki\/"[^>]*>Wiki<\/a>/, f);
    const isWiki = f.startsWith(join(fx, "wiki"));
    assert.equal(html.includes('<a href="/wiki/" aria-current="page">Wiki</a>'), isWiki, f);
  }
});

test("wiki entries never reach the feed; search.json holds only title, aliases, summary and category", () => {
  const feed = read(fx, "feed.xml");
  assert.doesNotMatch(feed, /\/wiki\//);
  const base = build({ WIKI_DIR: tmp("aw-wiki-empty-") });
  assert.equal(read(base, "feed.xml"), feed, "feed.xml is the same with and without wiki entries");
  const data = JSON.parse(read(fx, "wiki/search.json"));
  assert.equal(data.length, 4);
  for (const d of data) assert.deepEqual(Object.keys(d).sort(), ["a", "c", "d", "s", "t"]);
  // A build with zero entries: the home page exists for the menu link but is not indexed or listed.
  const home = read(base, "wiki/index.html");
  assert.match(home, /<meta name="robots" content="noindex">/);
  assert.match(home, /No entries yet/);
  assert.doesNotMatch(read(base, "sitemap.xml"), /\/wiki\//);
  assert.deepEqual(JSON.parse(read(base, "wiki/search.json")), []);
  assert.ok(!existsSync(join(base, "wiki/category")));
});
