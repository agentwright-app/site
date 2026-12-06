// The path from a post to the kit (stage 0, 2026-12): per-file anchors on /inside/ and the one in-text
// sentence per post from content/post-cta.json `inline`. Builds into a temporary folder (never dist/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kitAnchors, loadKit, fileAnchor } from "../scripts/lib/kit-pages.mjs";
import { parse, toDevto } from "../scripts/lib/devto-format.mjs";

const root = join(import.meta.dirname, "..");
const out = mkdtempSync(join(tmpdir(), "aw-path-"));
// BLOG_PREVIEW builds every post, also the ones dated after today.
execFileSync("node", ["scripts/build-blog.mjs"], { cwd: root, env: { ...process.env, BLOG_OUT: out, BLOG_PREVIEW: "1" }, stdio: "pipe" });
process.on("exit", () => rmSync(out, { recursive: true, force: true }));

const CTA = JSON.parse(readFileSync(join(root, "content/post-cta.json"), "utf8"));
const inside = readFileSync(join(out, "inside/index.html"), "utf8");
const kit = loadKit(root);
const anchors = kitAnchors(kit);
const ids = [...inside.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const withInline = Object.entries(CTA).filter(([, e]) => e.inline);

test("/inside/: every kit file has exactly one stable anchor, and ids never repeat", () => {
  assert.equal(new Set(ids).size, ids.length, "duplicate id on /inside/");
  for (const f of kit.meta.files) {
    const a = anchors.get(f.path);
    assert.ok(a, `${f.path}: no anchor`);
    assert.equal(ids.filter((i) => i === a.id).length, 1, `#${a.id}`);
  }
  assert.equal(fileAnchor("lib/agent/loop.ts"), "lib-agent-loop-ts");
  assert.equal(fileAnchor("drizzle/"), "dir-drizzle");
  assert.equal(fileAnchor("app/api/auth/[...nextauth]/route.ts"), "app-api-auth-nextauth-route-ts");
});

test("/inside/: still exactly three files in full, each with a visible heading link", () => {
  assert.equal((inside.match(/<pre class="file">/g) ?? []).length, 3);
  assert.deepEqual(kit.meta.previewFiles, ["lib/agent/loop.ts", "lib/billing/metering.ts", "evals/cases.ts"]);
  for (const p of kit.meta.previewFiles) {
    const id = fileAnchor(p);
    assert.match(inside, new RegExp(`<h3 id="${id}">[^\\n]*<a class="file-link" href="#${id}"`), p);
    // From the file map where the file has its own row (evals/cases.ts sits under the "evals/" row), and always from the full list.
    if (kit.layout.some((r) => r.path.split(/\s*[+,]\s*/).includes(p))) assert.match(inside, new RegExp(`<a href="#${id}">Read it in full</a>`), `${p}: link from the file map`);
    assert.match(inside, new RegExp(`<a href="#${id}"><code>${p.replace(/[.]/g, "\\.")}</code></a>`), `${p}: link from the full list`);
  }
});

test("in-text links: one sentence per post, in the article, pointing at an anchor that exists", () => {
  assert.ok(withInline.length >= 12);
  for (const [slug, e] of withInline) {
    const html = readFileSync(join(out, "blog", slug, "index.html"), "utf8");
    const found = [...html.matchAll(/<p class="kit-pointer kit-inline">([\s\S]*?)<\/p>/g)];
    assert.equal(found.length, 1, slug);
    const article = html.slice(html.indexOf("<article>"), html.indexOf("</article>"));
    assert.ok(article.includes(found[0][0]), `${slug}: outside the article`);
    const href = found[0][1].match(/<a href="\/inside\/#([^"]+)">/)?.[1];
    assert.ok(href && ids.includes(href), `${slug}: #${href} is not on /inside/`);
    assert.equal(href, anchors.get(e.inline.file).id, slug);
    // It sits right after the section named in `after`, before the next heading.
    const sec = article.indexOf(`>${e.inline.after.replace(/`([^`]+)`/g, "<code>$1</code>")}</h2>`);
    assert.ok(sec > 0, `${slug}: heading`);
    const next = article.indexOf("<h2", sec);
    const at = article.indexOf(found[0][0]);
    assert.ok(at > sec && (next < 0 || at < next), `${slug}: not in section "${e.inline.after}"`);
    assert.ok(article.slice(sec, at).includes("</pre>"), `${slug}: no code before the sentence`);
    // Files that /inside/ only lists must not be promised "in full".
    if (anchors.get(e.inline.file).at !== "full") assert.doesNotMatch(e.inline.text, /in full/i, slug);
  }
});

test("in-text links are site-only: not in the RSS feed, not in the dev.to copy", () => {
  const feed = readFileSync(join(out, "feed.xml"), "utf8");
  assert.doesNotMatch(feed, /kit-inline/);
  for (const [slug, e] of withInline) {
    const { body } = parse(readFileSync(join(root, "content/posts", `${slug}.md`), "utf8"));
    const devto = toDevto(body, `https://agentwright.app/blog/${slug}/`);
    assert.doesNotMatch(devto, /kit-inline|\/inside\/#/, slug);
    assert.ok(!devto.includes(e.inline.text.replace(/\[([^\]]+)\]/, "$1").slice(0, 40)), slug);
  }
});

test("kit boxes: no box sentence opens with what the kit does not do on the three rewritten posts", () => {
  for (const slug of ["count-tokens-before-sending-claude", "store-agent-conversations-append-only", "remote-mcp-server-cloudflare-without-sdk"]) {
    const html = readFileSync(join(out, "blog", slug, "index.html"), "utf8");
    const box = html.slice(html.lastIndexOf('<aside class="kitbox"'));
    const first = box.match(/<p>([\s\S]*?)<\/p>/)[1].replace(/<[^>]+>/g, "");
    assert.doesNotMatch(first.split(/[.;:]/)[0], /\b(not|no|doesn't|does not)\b/i, `${slug}: ${first.slice(0, 80)}`);
  }
  // The remote-MCP box points at the free server page; the link is one of ours.
  const mcp = readFileSync(join(out, "blog/remote-mcp-server-cloudflare-without-sdk/index.html"), "utf8");
  assert.match(mcp.slice(mcp.lastIndexOf('<aside class="kitbox"')), /<a href="\/tools\/claude-pricing-mcp\/">/);
});
