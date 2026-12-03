// Search basics of the built site: builds into a temporary folder (never dist/) and checks every
// sitemap URL the way a crawler would see the static file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const SITE = "https://agentwright.app";
// The real date in Korea, as the build and the middleware use it.
const TODAY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });

const out = mkdtempSync(join(tmpdir(), "aw-seo-"));
execFileSync("node", ["scripts/build-blog.mjs"], { cwd: root, env: { ...process.env, BLOG_OUT: out, BLOG_TODAY: TODAY, BLOG_PREVIEW: "" }, stdio: "pipe" });
process.on("exit", () => rmSync(out, { recursive: true, force: true }));

const sitemap = readFileSync(join(out, "sitemap.xml"), "utf8");
const entries = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)].map((m) => ({ loc: m[1], lastmod: m[2] }));
const fileOf = (loc) => join(out, loc.slice(SITE.length), "index.html");
const pages = entries.map((e) => ({ ...e, html: readFileSync(fileOf(e.loc), "utf8") }));
const pick = (re, html) => html.match(re)?.[1];

test("every sitemap URL is a built page with a canonical that points to itself", () => {
  assert.ok(entries.length > 50);
  for (const e of entries) {
    assert.ok(e.loc.endsWith("/"), `${e.loc}: no trailing slash (would redirect)`);
    assert.ok(existsSync(fileOf(e.loc)), `${e.loc}: not built`);
  }
  for (const p of pages) assert.equal(pick(/<link rel="canonical" href="([^"]+)"/, p.html), p.loc, `${p.loc}: canonical`);
});

test("lastmod is a real date and never in the future; no post dated after today is listed", () => {
  for (const e of entries) {
    assert.match(e.lastmod, /^\d{4}-\d{2}-\d{2}$/, e.loc);
    assert.ok(e.lastmod <= TODAY, `${e.loc}: lastmod ${e.lastmod} is after ${TODAY}`);
  }
  const schedule = JSON.parse(readFileSync(join(out, "_schedule.json"), "utf8"));
  for (const [slug, date] of Object.entries(schedule.posts)) {
    const listed = entries.some((e) => e.loc === `${SITE}/blog/${slug}/`);
    assert.equal(listed, date <= TODAY, `${slug} (${date}) ${listed ? "listed" : "missing"}`);
  }
});

test("each page has one h1, a title and a description, and titles and descriptions are unique", () => {
  const titles = new Map();
  const descriptions = new Map();
  for (const p of pages) {
    const title = pick(/<title>([^<]+)<\/title>/, p.html);
    const description = pick(/<meta name="description" content="([^"]+)"/, p.html);
    assert.ok(title, `${p.loc}: no title`);
    assert.ok(description, `${p.loc}: no description`);
    assert.equal((p.html.match(/<h1[\s>]/g) ?? []).length, 1, `${p.loc}: h1 count`);
    assert.doesNotMatch(p.html, /<meta name="robots" content="[^"]*noindex/, `${p.loc}: noindex page in the sitemap`);
    assert.ok(!titles.has(title), `${p.loc}: same title as ${titles.get(title)}`);
    assert.ok(!descriptions.has(description), `${p.loc}: same description as ${descriptions.get(description)}`);
    titles.set(title, p.loc);
    descriptions.set(description, p.loc);
  }
});

test("structured data parses; posts carry dates, image and a breadcrumb; no ratings or reviews", () => {
  for (const p of pages) {
    const blocks = [...p.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const nodes = blocks.flatMap((b) => b["@graph"] ?? [b]);
    const text = JSON.stringify(nodes);
    assert.doesNotMatch(text, /aggregateRating|"review"/, `${p.loc}: ratings or reviews in structured data`);
    for (const n of nodes.filter((n) => n["@type"] === "BreadcrumbList")) {
      n.itemListElement.forEach((it, i) => assert.equal(it.position, i + 1, p.loc));
      assert.equal(n.itemListElement.at(-1).item, p.loc, `${p.loc}: breadcrumb ends elsewhere`);
    }
    if (p.loc.startsWith(`${SITE}/blog/`) && p.loc !== `${SITE}/blog/`) {
      const post = nodes.find((n) => n["@type"] === "BlogPosting");
      assert.ok(post, `${p.loc}: no BlogPosting`);
      for (const k of ["headline", "datePublished", "dateModified", "image", "mainEntityOfPage"]) assert.ok(post[k], `${p.loc}: ${k}`);
      assert.ok(post.dateModified >= post.datePublished, p.loc);
      assert.equal(post.dateModified, p.lastmod, `${p.loc}: sitemap lastmod differs from dateModified`);
      assert.ok(nodes.some((n) => n["@type"] === "BreadcrumbList"), `${p.loc}: no breadcrumb`);
    }
  }
});

test("the 404 page is noindex and has no canonical", () => {
  const html = readFileSync(join(out, "404.html"), "utf8");
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(html, /rel="canonical"/);
});
