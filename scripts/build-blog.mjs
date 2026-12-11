// Builds the deployable site into dist/: index.html plus /blog from
// content/posts/*.md (one folder per post, a blog index), feed.xml, sitemap.xml
// and robots.txt. `npm run deploy` runs this and uploads dist/ (functions/ is
// picked up from the repo root by wrangler).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, copyFileSync, cpSync } from "node:fs";
import { join, dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";
import { buildPricingPages } from "./lib/pricing-pages.mjs";
import { priceAlertBox, wantsPriceAlert, PRICE_ALERT_MARK } from "./lib/price-alert.mjs";
import { markedHighlight, HL_CSS } from "./lib/highlight.mjs";
import { buildKitPages, renderLanding, insideLink, kitAnchors, loadKit } from "./lib/kit-pages.mjs";
import { buildComparePages, compareLastmod } from "./lib/compare-page.mjs";
import { buildAlternativePages, alternativeLastmod } from "./lib/alternative-pages.mjs";
import { buildGuidePages, guideLastmod } from "./lib/guide-pages.mjs";
import { BUY_URL, kitBox, KIT_ONE_LINE, NAVBUY, KITBOX_CSS, withNavBuy } from "./lib/kit-box.mjs";
import { buildWikiPages, loadWiki, upcoming } from "./lib/wiki.mjs";

// Code blocks are highlighted at build time (spans only, no script on the page).
marked.use(markedHighlight);

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://agentwright.app";
// Change FAQ_UPDATED whenever content/pages/faq.md changes: it is the visible "Last updated" line,
// the FAQPage dateModified and the sitemap lastmod.
const FAQ_UPDATED = "2026-12-10";
const KIT_VERSION = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../content/kit/meta.json"), "utf8")).version;
const POSTS_DIR = join(root, "content/posts");
// BLOG_OUT builds into another folder (used for side-by-side test builds); the deploy uses dist/.
const OUT = process.env.BLOG_OUT ? resolve(process.env.BLOG_OUT) : join(root, "dist");
// The next line deletes OUT, so it must never be the repository or a folder that contains it.
if (OUT === resolve(root) || resolve(root).startsWith(OUT + sep) || (OUT.startsWith(resolve(root) + sep) && OUT !== join(root, "dist")))
  throw new Error(`BLOG_OUT=${OUT} would delete files in the repository; use a folder outside it`);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
// The landing page is rendered further down (it needs the kit preview data and the highlight CSS).
// Post-checkout page: Pages serves thanks.html at /thanks (noindex, not in sitemap).
copyFileSync(join(root, "thanks.html"), join(OUT, "thanks.html"));
// Static root assets (favicons, manifest, OG image) live in public/.
cpSync(join(root, "public"), OUT, { recursive: true });

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function parseFrontmatter(src) {
  const m = src.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error("missing frontmatter");
  const meta = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if (val.startsWith("[") && val.endsWith("]")) val = val.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean);
    else if (/^".*"$/.test(val)) val = val.slice(1, -1);
    meta[key] = val;
  }
  return { meta, body: m[2] };
}

function readingTime(md) {
  const words = md.replace(/```[\s\S]*?```/g, "").split(/\s+/).filter(Boolean).length;
  return `${Math.max(1, Math.round(words / 220))} min read`;
}

// Search results show about 60 characters of a title, and Google adds the site name itself, so the
// " — Agentwright" suffix is only added where the whole title stays short enough to be read.
const BRAND = " — Agentwright";
const withBrand = (title, max = 65) => (title.length + BRAND.length <= max ? title + BRAND : title);

// BreadcrumbList structured data for a trail of [name, url] pairs (the last one is the page itself).
const breadcrumbLd = (trail) =>
  `<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })),
  }).replace(/</g, "\\u003c")}</script>`;

const fmtDate = (iso) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

const CSS = `
:root{--bg:#FAFAF9;--ink:#1C1917;--muted:#57534E;--primary:#0F172A;--accent:#F59E0B;--card:#FFFFFF;--line:#E7E5E4;--link:#B45309}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0C0A09;--ink:#FAFAF9;--muted:#A8A29E;--primary:#F5F5F4;--card:#1C1917;--line:#292524;--link:#FBBF24}}
:root[data-theme="dark"]{--bg:#0C0A09;--ink:#FAFAF9;--muted:#A8A29E;--primary:#F5F5F4;--card:#1C1917;--line:#292524;--link:#FBBF24}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:Inter,system-ui,sans-serif;line-height:1.6}
.wrap{max-width:1040px;margin:0 auto;padding:0 16px}
header{display:flex;justify-content:space-between;align-items:center;padding:20px 0;flex-wrap:wrap;gap:10px 20px}
.logo{font-weight:700;font-size:20px;letter-spacing:-.02em;text-decoration:none;color:var(--ink);border-bottom:3px solid var(--accent);line-height:1}
nav{display:flex;flex-wrap:wrap;gap:6px 20px}@media (max-width:420px){nav{gap:6px 14px}}nav a{color:var(--muted);text-decoration:none;font-size:15px;white-space:nowrap}
main{max-width:720px;margin:0 auto;padding:24px 0 48px}
h1{font-size:clamp(30px,5vw,42px);line-height:1.12;letter-spacing:-.03em;margin:16px 0 12px}
.meta{color:var(--muted);font-size:15px;margin-bottom:32px}
.lede{font-size:19px;color:var(--muted)}
article h2{font-size:24px;letter-spacing:-.02em;margin:44px 0 12px}
article h3{font-size:19px;margin:32px 0 8px}
article p,article li{font-size:17px}
article a{color:var(--link);overflow-wrap:anywhere}
code,pre{font-family:"JetBrains Mono",ui-monospace,monospace}
code{font-size:.92em;background:var(--card);border:1px solid var(--line);border-radius:5px;padding:1px 5px;overflow-wrap:anywhere}
pre{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px;overflow:auto;font-size:14px;line-height:1.5}
pre code{background:none;border:0;padding:0;font-size:inherit}
table{border-collapse:collapse;width:100%;margin:16px 0;font-size:15px;display:block;overflow-x:auto}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
.doc-page th,.doc-page td{white-space:normal;vertical-align:top}
.doc-page td:first-child{min-width:132px}
th{color:var(--muted);font-weight:600}
hr{border:0;border-top:1px solid var(--line);margin:40px 0}
blockquote{margin:0;padding-left:16px;border-left:3px solid var(--accent);color:var(--muted)}
.post-list{list-style:none;padding:0;margin:0}
.post-list li{padding:22px 0;border-bottom:1px solid var(--line)}
.post-list a.t{font-size:22px;font-weight:600;letter-spacing:-.02em;color:var(--ink);text-decoration:none}
.post-list a.t:hover{color:var(--link)}
.post-list p{margin:8px 0 0;color:var(--muted)}
.cta{border:1px solid var(--line);border-radius:14px;padding:22px;background:var(--card);margin-top:40px}
.cta p{margin:0 0 12px}
.cta-link{color:var(--link);margin-left:12px;font-size:15px;white-space:nowrap}
.cta .cta-note{margin:14px 0 0;color:var(--muted);font-size:13px}
.btn{display:inline-block;background:var(--primary);color:var(--bg);padding:12px 20px;border-radius:10px;font-weight:600;text-decoration:none;font-size:15px}
.btn.alt{background:transparent;color:var(--ink);border:1px solid var(--line);margin-left:6px}
.files td{white-space:normal;vertical-align:top}.files td:first-child{white-space:nowrap}.files code{font-size:13px}
/* On a phone the file map stacks (path, then note); the line-count list stays a table and wraps long paths. */
@media (max-width:600px){.files:not(.counts) thead{display:none}.files:not(.counts) tr{display:block;padding:9px 0;border-bottom:1px solid var(--line)}.files:not(.counts) td{display:block;border:0;padding:2px 0}.files td:first-child{white-space:normal}.files code{overflow-wrap:anywhere;white-space:normal}}
.meta a{color:var(--link)}
details{margin:14px 0}summary{cursor:pointer;font-weight:600;color:var(--ink)}details[open] summary{margin-bottom:8px}
pre.file{max-height:640px}
.comments{margin-top:48px;border-top:1px solid var(--line);padding-top:8px}
.comments h2{font-size:22px;letter-spacing:-.02em;margin:24px 0 6px}
.comments .hint{color:var(--muted);font-size:14px;margin:0 0 20px}
.c-item{padding:14px 0;border-bottom:1px solid var(--line)}
.c-item.reply{margin-left:22px;padding-left:14px;border-left:2px solid var(--accent);border-bottom:0}
.c-head{font-size:14px;color:var(--muted);margin-bottom:6px}
.c-head b{color:var(--ink)}
.c-team{font-size:12px;border:1px solid var(--line);border-radius:6px;padding:1px 6px;margin-left:6px}
.c-body{white-space:pre-wrap;font-size:16px;margin:0}
.c-form{display:grid;gap:10px;margin-top:20px}
.c-form input,.c-form textarea{font:inherit;font-size:16px;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px 12px;width:100%;box-sizing:border-box}
.c-form textarea{min-height:120px;resize:vertical}
.c-form button{justify-self:start;border:0;cursor:pointer}
.c-hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.c-msg{font-size:14px;color:var(--muted);min-height:1em;margin:0}
footer{padding:36px 0;color:var(--muted);font-size:14px;border-top:1px solid var(--line)}
footer a{color:inherit}
.faq h2{font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:48px 0 4px}
.faq h3{font-size:19px;margin:28px 0 6px}
.faq p{margin:0 0 10px}
${HL_CSS}
${KITBOX_CSS}`;

// Canonical header nav and footer for every page built here (static pages in tools/ and
// thanks.html carry the same markup by hand). No GitHub link: the kit is not a public repo.
// The link of the section a page belongs to gets aria-current (underlined in the accent colour).
const NAV_LINKS = [["/inside/", "What's inside"], ["/#pricing", "Pricing"], ["/docs/", "Docs"], ["/tools/", "Tools"], ["/wiki/", "Wiki"], ["/blog/", "Blog"], ["/faq/", "FAQ"]];
const navFor = (url) => {
  const path = String(url).startsWith(SITE) ? String(url).slice(SITE.length) : "";
  const cur = NAV_LINKS.find(([href]) => href.endsWith("/") && href !== "/" && (path === href || path.startsWith(href) || path.startsWith("/ko" + href)));
  return `<nav>${NAV_LINKS.map(([href, label]) => `<a href="${href}"${cur?.[0] === href ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
};
const footerFor = (note) => FOOTER.replace("© 2026 Agentwright · ", `${note ?? "© 2026 Agentwright"} · `);
const FOOTER = `<footer>© 2026 Agentwright · <a href="/inside/">What's inside</a> · <a href="/docs/">Docs</a> · <a href="/changelog/">Changelog</a> · <a href="/compare/ai-saas-boilerplates/">Compare kits</a> · <a href="/alternatives/">Alternatives</a> · <a href="/claude-agent-saas-boilerplate/">Claude agent boilerplate</a> · <a href="/tools/">Tools</a> · <a href="/wiki/">Wiki</a> · <a href="/blog/">Blog</a> · <a href="/feed.xml">RSS</a> · <a href="/faq/">FAQ</a> · <a href="/legal/">Refunds &amp; license</a> · <a href="/terms/">Terms</a> · <a href="/privacy/">Privacy</a> · <a href="mailto:hello@agentwright.app">hello@agentwright.app</a></footer>`;
// The checkout link (BUY_URL) lives in scripts/lib/kit-box.mjs; the visit beacon counts clicks on buy.polar.sh as buy_click.

// lang, mainClass and footerNote are used by the wiki (scripts/lib/wiki.mjs); every other page keeps the defaults.
function page({ title, description, url, body, meta = "", type = "website", canonical = true, lang = "en", mainClass = "", footerNote }) {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${canonical ? `<link rel="canonical" href="${url}">\n` : ""}<link rel="alternate" type="application/rss+xml" title="Agentwright blog" href="${SITE}/feed.xml">
<link rel="icon" href="/favicon.ico?v=2" sizes="32x32">
<link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#0F172A">
<meta property="og:site_name" content="Agentwright">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="https://agentwright.app/og.png?v=3">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:image" content="https://agentwright.app/og.png?v=3">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
${meta}<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
<header><a class="logo" href="/">agentwright</a>${navFor(url)}${NAVBUY}</header>
<main${mainClass ? ` class="${mainClass}"` : ""}>
${body}
</main>
${footerFor(footerNote)}
</div>
</body>
</html>
`;
}

function commentsBlock(slug) {
  return `<section class="comments" id="comments" data-slug="${esc(slug)}">
<h2>Comments</h2>
<p class="hint">Questions and corrections welcome. Replies marked Agentwright are written with AI assistance and reviewed against the post. Comments with links are held for review.</p>
<div id="c-list"><p class="c-msg">Loading comments…</p></div>
<form class="c-form" id="c-form" novalidate>
<input name="name" maxlength="60" placeholder="Your name" autocomplete="name" required>
<textarea name="body" maxlength="2000" placeholder="Your comment" required></textarea>
<div class="c-hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>
<button class="btn" type="submit">Post comment</button>
<p class="c-msg" id="c-msg" role="status"></p>
</form>
</section>
<script>
(() => {
  const sec = document.getElementById("comments"), slug = sec.dataset.slug;
  const list = document.getElementById("c-list"), form = document.getElementById("c-form"), msg = document.getElementById("c-msg");
  const opened = Date.now();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const fmt = (iso) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  function item(c, isReply) {
    const d = el("div", "c-item" + (isReply ? " reply" : ""));
    const h = el("div", "c-head"); h.append(el("b", null, c.name));
    if (c.team) h.append(el("span", "c-team", "Agentwright"));
    h.append(" · " + fmt(c.createdAt));
    d.append(h, el("p", "c-body", c.body));
    return d;
  }
  function render(cs) {
    list.textContent = "";
    const top = cs.filter((c) => !c.parent || !cs.some((p) => p.id === c.parent));
    if (!top.length) { list.append(el("p", "c-msg", "No comments yet. Be the first to ask a question.")); return; }
    for (const c of top) {
      list.append(item(c, false));
      for (const r of cs.filter((x) => x.parent === c.id)) list.append(item(r, true));
    }
  }
  let current = [];
  fetch("/api/comments?slug=" + encodeURIComponent(slug)).then((r) => r.json()).then((d) => { current = d.comments || []; render(current); })
    .catch(() => { list.textContent = ""; list.append(el("p", "c-msg", "Comments could not be loaded.")); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const payload = { slug, name: String(f.get("name") || ""), body: String(f.get("body") || ""), website: String(f.get("website") || ""), ts: opened };
    if (!payload.name.trim() || payload.body.trim().length < 2) { msg.textContent = "Please add your name and a comment."; return; }
    msg.textContent = "Posting…";
    try {
      const r = await fetch("/api/comments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const d = await r.json();
      if (!r.ok || !d.ok) { msg.textContent = d.error || "Something went wrong. Please try again."; return; }
      form.reset();
      if (d.comment) { current.push(d.comment); render(current); msg.textContent = "Thanks! Your comment is live."; }
      else msg.textContent = "Thanks! Your comment will appear after a quick review.";
    } catch { msg.textContent = "Network error. Please try again."; }
  });
})();
</script>`;
}

// Scheduled publishing: a post goes live on its `date` (Korea time) WITHOUT a new deploy.
// Every non-draft post page is built, and functions/_middleware.ts decides at request time:
//  - /blog/<slug>/ of a post dated after today (Asia/Seoul) → 404;
//  - /blog/, /feed.xml, /sitemap.xml → the snapshot in dist/_asof/<date>/ for today
//    (one snapshot per future publish date of a post or a wiki entry, built here;
//    dist/_schedule.json lists them).
// The wiki works the same way with `publish: YYYY-MM-DD` on an entry: the whole wiki (/wiki/**, search.json)
// is built once as of today into dist/wiki/ and once per future wiki publish date into dist/_asof/<date>/wiki/,
// and the middleware serves /wiki/** from the newest of those snapshots dated on or before today.
// The root /blog/, /feed.xml, /sitemap.xml and /wiki/ are today's versions (fallback if the
// middleware is missing). `draft: true` posts are never built.
// BLOG_PREVIEW=1 treats every post as live (local preview only, never deploy with it).
const TODAY = process.env.BLOG_TODAY ?? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const PREVIEW = process.env.BLOG_PREVIEW === "1";
const allPosts = readdirSync(POSTS_DIR)
  .filter((f) => f.endsWith(".md"))
  .map((f) => {
    const { meta, body } = parseFrontmatter(readFileSync(join(POSTS_DIR, f), "utf8"));
    const slug = meta.slug ?? f.replace(/\.md$/, "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date ?? "")) throw new Error(`${f}: date must be YYYY-MM-DD`);
    // Optional `updated: YYYY-MM-DD`: the day the post's content last changed in a way a reader would
    // care about (a fix, a new section). It feeds dateModified, the sitemap lastmod and the visible line.
    if (meta.updated !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(meta.updated)) throw new Error(`${f}: updated must be YYYY-MM-DD`);
    if (meta.updated && meta.updated < meta.date) throw new Error(`${f}: updated is before date`);
    return { ...meta, slug, modified: meta.updated ?? meta.date, body, url: `${SITE}/blog/${slug}/`, reading: readingTime(body), html: marked.parse(body) };
  })
  .sort((a, b) => (a.date < b.date ? 1 : -1));
const built = allPosts.filter((p) => PREVIEW || p.draft !== "true");
const liveOn = (day) => built.filter((p) => PREVIEW || p.date <= day);
const posts = liveOn(TODAY);
// Per-post kit box text from content/post-cta.json: { "<slug>": { text, files[] } }.
// Every sentence there must be true for the current kit. A slug that matches no post is a
// typo and fails the build; a post without an entry gets the neutral fallback.
const POST_CTA = JSON.parse(readFileSync(join(root, "content/post-cta.json"), "utf8"));
{
  const known = new Set(allPosts.map((p) => p.slug));
  const unknown = Object.keys(POST_CTA).filter((s) => !known.has(s));
  if (unknown.length) throw new Error(`content/post-cta.json: no post with slug ${unknown.map((s) => `"${s}"`).join(", ")} (typo?)`);
}
const CTA_FALLBACK = KIT_ONE_LINE;
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// File paths named in a sentence become <code>; `[label](/path/)` becomes a link to one of our own pages.
function ctaHtml(text, files) {
  let html = esc(text);
  const re = [...files].sort((a, b) => b.length - a.length).map((f) => reEsc(esc(f)));
  if (re.length) html = html.replace(new RegExp(`(?<![\\w/.-])(${re.join("|")})(?![\\w/-])`, "g"), "<code>$1</code>");
  return html.replace(/\[([^\]]+)\]\((\/[a-z0-9\/#._-]*)\)/g, (_, label, href) => `<a href="${href}">${label}</a>`);
}
function postCta(slug) {
  const entry = POST_CTA[slug];
  // An entry may carry only an in-text link (`inline`, below) and keep the neutral box text.
  if (!entry?.text) return kitBox(CTA_FALLBACK);
  return kitBox(ctaHtml(entry.text, entry.files ?? []));
}
// In-text link to the kit (stage 0, 2026-12): `inline` in a post's content/post-cta.json entry puts ONE sentence
// at the end of a section whose code has a counterpart in the kit, linking to that file's anchor on /inside/:
//   "inline": { "after": "<the section's ## heading, exact>", "file": "lib/billing/metering.ts",
//               "text": "The kit's lib/billing/metering.ts …: [read it in full on What's inside]." }
// The [label] becomes the link to /inside/#<file anchor>. Like the kit box it is page-only: the Markdown, the RSS
// feed and the dev.to copy (built from the Markdown) never contain it. The build fails on a heading that is not in
// the post, a section without code, a file /inside/ does not list, or "in full" for a file that is only listed.
const KIT = loadKit(root);
const KIT_ANCHORS = KIT ? kitAnchors(KIT) : new Map();
function withInlineKitLink(slug, body) {
  const inl = POST_CTA[slug]?.inline;
  if (!inl) return body;
  const where = `content/post-cta.json "${slug}".inline`;
  const href = insideLink(root, inl.file);
  const labels = [...inl.text.matchAll(/\[([^\]]+)\]/g)];
  if (labels.length !== 1 || /\]\(/.test(inl.text)) throw new Error(`${where}: text needs exactly one [label] for the link`);
  if (/in full/i.test(inl.text) && KIT_ANCHORS.get(inl.file)?.at !== "full")
    throw new Error(`${where}: ${inl.file} is only listed on /inside/, not shown in full`);
  const html = ctaHtml(inl.text.replace(/\[([^\]]+)\]/, `[$1](${href})`), [...new Set([inl.file, ...(POST_CTA[slug].files ?? [])])]);
  const lines = body.split("\n");
  let fence = false, start = -1, end = lines.length, code = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^(```|~~~)/.test(lines[i])) { fence = !fence; if (start >= 0) code = true; continue; }
    if (fence) continue;
    if (start < 0 && lines[i] === `## ${inl.after}`) start = i;
    else if (start >= 0 && (/^#{1,2} /.test(lines[i]) || lines[i].trim() === "<!-- site-only -->")) { end = i; break; }
  }
  if (start < 0) throw new Error(`${where}: no heading "## ${inl.after}" in the post`);
  if (!code) throw new Error(`${where}: section "${inl.after}" has no code block`);
  while (end > start && !lines[end - 1].trim()) end--;
  lines.splice(end, 0, "", `<p class="kit-pointer kit-inline">${html}</p>`);
  return lines.join("\n");
}
// Long posts (6+ min, 6+ sections) also get the box once in the middle: before the section
// heading closest to the halfway point, never before the first two sections. Page only; the
// RSS feed and the dev.to copy (built from the Markdown) never contain it.
function withMidBox(p, html = p.html) {
  const mins = parseInt(p.reading, 10);
  const starts = [...html.matchAll(/^<h2[\s>]/gm)].map((m) => m.index);
  if (mins < 6 || starts.length < 6) return html;
  const half = html.length / 2;
  const at = starts.slice(2, -1).reduce((best, i) => (Math.abs(i - half) < Math.abs(best - half) ? i : best));
  return `${html.slice(0, at)}${kitBox()}\n${html.slice(at)}`;
}
const queued = built.filter((p) => !posts.includes(p)).sort((a, b) => (a.date < b.date ? -1 : 1));
// Wiki entries (every file, open or not), checked against today; the pages are built further down.
const wikiAll = loadWiki(root, { today: TODAY });
// BLOG_PREVIEW=1 opens every wiki entry too.
const WIKI_TODAY = PREVIEW ? "9999-12-31" : TODAY;
const wikiQueued = upcoming(wikiAll, WIKI_TODAY);
const wikiDates = [...new Set(wikiQueued.map((e) => e.publish))].sort();
// Dates on which /blog/, feed.xml or sitemap.xml change: a post opens, or a wiki entry opens (sitemap).
const futureDates = [...new Set([...queued.map((p) => p.date), ...wikiDates])].sort();

for (const p of built) {
  const dir = join(OUT, "blog", p.slug);
  mkdirSync(dir, { recursive: true });
  const jsonld = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: p.title,
    description: p.description,
    datePublished: p.date,
    dateModified: p.modified,
    url: p.url,
    mainEntityOfPage: p.url,
    image: `${SITE}/og.png?v=3`,
    inLanguage: "en",
    ...(p.tags?.length ? { keywords: p.tags.join(", ") } : {}),
    author: { "@type": "Organization", name: "Agentwright", url: SITE },
    publisher: { "@type": "Organization", name: "Agentwright", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/icon-512.png` } },
  };
  const crumbs = breadcrumbLd([["Home", `${SITE}/`], ["Blog", `${SITE}/blog/`], [p.title, p.url]]);
  const body = `<article>
<p class="meta"><a href="/blog/" style="color:inherit;text-decoration:none">← Blog</a></p>
<h1>${esc(p.title)}</h1>
<p class="meta"><time datetime="${p.date}">${fmtDate(p.date)}</time>${p.modified !== p.date ? ` · updated <time datetime="${p.modified}">${fmtDate(p.modified)}</time>` : ""} · ${p.reading}</p>
${withMidBox(p, POST_CTA[p.slug]?.inline ? marked.parse(withInlineKitLink(p.slug, p.body)) : p.html)}
</article>
${postCta(p.slug)}
${commentsBlock(p.slug)}`;
  const meta = `<meta property="article:published_time" content="${p.date}T00:00:00Z">
<meta property="article:modified_time" content="${p.modified}T00:00:00Z">
${(p.tags ?? []).map((t) => `<meta property="article:tag" content="${esc(t)}">`).join("\n")}
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
${crumbs}
`;
  writeFileSync(join(dir, "index.html"), page({ title: withBrand(p.title), description: p.description, url: p.url, body, meta, type: "article" }));
}

// Blog index
function writeIndexAndFeed(base, posts) {
mkdirSync(join(base, "blog"), { recursive: true });
const list = posts
  .map(
    (p) => `<li><a class="t" href="/blog/${p.slug}/">${esc(p.title)}</a><p class="meta" style="margin:6px 0 0"><time datetime="${p.date}">${fmtDate(p.date)}</time> · ${p.reading}</p><p>${esc(p.description)}</p></li>`,
  )
  .join("\n");
writeFileSync(
  join(base, "blog/index.html"),
  page({
    title: "Blog — Agentwright",
    description: "Practical notes on building Claude-powered SaaS: metering, billing, agent loops, MCP and evals. From the team behind Agentwright Starter.",
    url: `${SITE}/blog/`,
    body: `<h1>Blog</h1><p class="lede">Practical notes on building Claude-powered SaaS: metering, billing, agent loops, MCP and evals.</p><p>We write these while building Agentwright Starter, a Next.js codebase that has the core of these posts already wired: the agent loop, metering, billing, MCP and evals. <a href="/inside/">Read the code</a>.</p><ul class="post-list">${list}</ul>`,
  }),
);

// RSS
const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Agentwright blog</title>
<link>${SITE}/blog/</link>
<description>Practical notes on building Claude-powered SaaS.</description>
<language>en</language>
<lastBuildDate>${new Date(posts[0]?.date + "T00:00:00Z").toUTCString()}</lastBuildDate>
<atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/>
${posts
  .map(
    (p) => `<item>
<title>${esc(p.title)}</title>
<link>${p.url}</link>
<guid isPermaLink="true">${p.url}</guid>
<pubDate>${new Date(p.date + "T00:00:00Z").toUTCString()}</pubDate>
<description>${esc(p.description)}</description>
<content:encoded xmlns:content="http://purl.org/rss/1.0/modules/content/"><![CDATA[${p.html}]]></content:encoded>
</item>`,
  )
  .join("\n")}
</channel>
</rss>
`;
writeFileSync(join(base, "feed.xml"), rss);
}
writeIndexAndFeed(OUT, posts);
for (const d of futureDates) writeIndexAndFeed(join(OUT, "_asof", d), liveOn(d));
writeFileSync(
  join(OUT, "_schedule.json"),
  JSON.stringify({
    builtOn: TODAY,
    posts: Object.fromEntries(built.map((p) => [p.slug, p.date])),
    asof: futureDates,
    // Wiki: the snapshot dates of /wiki/** and the entries that are not open yet (404 until their day).
    wikiAsof: wikiDates,
    wiki: Object.fromEntries(wikiQueued.map((e) => [e.slug, e.publish])),
  }),
);

// Tools: static pages under tools/<slug>/ are copied as-is; the cost calculator
// gets its pricing.json inlined so the page renders without a second request.
const TOOLS_DIR = join(root, "tools");
const tools = readdirSync(TOOLS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => {
    const src = join(TOOLS_DIR, d.name);
    const html = readFileSync(join(src, "index.html"), "utf8");
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? d.name;
    const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? "";
    return { slug: d.name, src, html, title: title.split(" — ")[0], description };
  });
for (const t of tools) {
  const dir = join(OUT, "tools", t.slug);
  cpSync(t.src, dir, { recursive: true });
  let html = t.html;
  try {
    // Tools without their own pricing.json share the cost calculator's table.
    let pricing;
    try { pricing = readFileSync(join(t.src, "pricing.json"), "utf8"); }
    catch { pricing = readFileSync(join(TOOLS_DIR, "claude-api-cost-calculator/pricing.json"), "utf8"); }
    html = html.replace("__PRICING_JSON__", JSON.stringify(JSON.parse(pricing)));
  } catch {}
  // Shared header with the Buy button, and the tool's kit box in the one shared format.
  html = withNavBuy(html, `tools/${t.slug}`);
  html = html.replace('<nav><a href="/inside/">What\'s inside</a><a href="/#pricing">Pricing</a><a href="/docs/">Docs</a><a href="/tools/">Tools</a>', '<nav><a href="/inside/">What\'s inside</a><a href="/#pricing">Pricing</a><a href="/docs/">Docs</a><a href="/tools/" aria-current="page">Tools</a>');
  const ctaRe = /<div class="cta"><p>([\s\S]*?)<\/p><a class="btn" href="\/inside\/">Read the code<\/a><\/div>/;
  if (!ctaRe.test(html)) throw new Error(`tools/${t.slug}: kit box markup not found (<div class="cta"><p>…</p><a class="btn" href="/inside/">Read the code</a></div>)`);
  html = html.replace(ctaRe, (_, text) => kitBox(text));
  writeFileSync(join(dir, "index.html"), html);
}
const toolList = tools
  .map((t) => `<li><a class="t" href="/tools/${t.slug}/">${esc(t.title)}</a><p>${t.description}</p></li>`)
  .join("\n");
writeFileSync(
  join(OUT, "tools/index.html"),
  page({
    title: "Free tools — Agentwright",
    description: "Free calculators and an MCP server for teams building Claude-powered products.",
    url: `${SITE}/tools/`,
    body: `<h1>Tools</h1><p class="lede">Free calculators and an MCP server for teams building Claude-powered products. No sign-up.</p><ul class="post-list">${toolList}</ul><p>The calculators estimate; Agentwright Starter measures. It records tokens and cost per user for every Claude call in a Next.js app. <a href="/inside/">Read the code</a>.</p>`,
  }),
);

// Claude API pricing landing pages (/pricing/claude/...), from the calculator's pricing.json.
const pricingUrls = buildPricingPages({
  page, esc, SITE, OUT,
  pricing: JSON.parse(readFileSync(join(TOOLS_DIR, "claude-api-cost-calculator/pricing.json"), "utf8")),
});
const pricingUpdated = JSON.parse(readFileSync(join(TOOLS_DIR, "claude-api-cost-calculator/pricing.json"), "utf8")).updated;

// What a buyer gets: /inside/ (file list + three files in full), /docs/ and /changelog/, from content/kit/.
const kitUrls = buildKitPages({ page, esc, SITE, OUT, root });
writeFileSync(join(OUT, "index.html"), renderLanding({ template: readFileSync(join(root, "index.html"), "utf8"), root, esc, SITE, HL_CSS }));
const kitUpdated = JSON.parse(readFileSync(join(root, "content/kit/meta.json"), "utf8")).commitDate;

// Comparison pages (/compare/...), from content/compare/*.json: every fact carries its source and check date.
const compareUrls = buildComparePages({ page, esc, SITE, OUT, root });
const compareChecked = compareLastmod({ SITE, root });

// One-to-one comparison pages (/alternatives/...), from content/alternatives/*.json. Same rules as above;
// what they say about our own kit is read from the comparison data, so the pages cannot disagree.
const altUrls = buildAlternativePages({ page, esc, SITE, OUT, root });
const altChecked = alternativeLastmod({ SITE, root });

// Long-form pages about the kit (/claude-agent-saas-boilerplate/), from content/guides/*.md.
const guideUrls = buildGuidePages({
  page, esc, SITE, OUT, root, buyUrl: BUY_URL,
  pricing: JSON.parse(readFileSync(join(TOOLS_DIR, "claude-api-cost-calculator/pricing.json"), "utf8")),
});
const guideUpdated = guideLastmod({ SITE, root });

// The wiki (/wiki/), from content/wiki/*.md (WIKI_DIR=<folder> builds it from another folder). Separate from
// the blog: no entry reaches feed.xml, the dev.to copy or the social queues.
const wiki = buildWikiPages({ page, esc, SITE, OUT, root, today: WIKI_TODAY, entries: wikiAll });
// One full wiki per future publish date (every page changes when an entry opens: links, backlinks, lists).
const wikiSnapshots = wikiDates.map((d) => ({ day: d, urls: buildWikiPages({ page, esc, SITE, OUT: join(OUT, "_asof", d), root, today: d, entries: wikiAll }).urls }));
const wikiUrlsOn = (day) => wikiSnapshots.filter((w) => w.day <= day).at(-1)?.urls ?? wiki.urls;

// Sitemap (today + one snapshot per future publish date)
function writeSitemap(base, posts, wikiUrls) {
const urls = [
  { loc: `${SITE}/`, lastmod: posts[0]?.date ?? "2026-11-01", priority: "1.0" },
  // Every tool page shows the shared pricing.json (prices and the date they were checked), so a pricing
  // check changes them all.
  { loc: `${SITE}/tools/`, lastmod: pricingUpdated, priority: "0.8" },
  ...tools.map((t) => ({ loc: `${SITE}/tools/${t.slug}/`, lastmod: pricingUpdated, priority: "0.8" })),
  ...pricingUrls.map((loc) => ({ loc, lastmod: pricingUpdated, priority: "0.8" })),
  ...kitUrls.map((loc) => ({ loc, lastmod: kitUpdated, priority: loc.endsWith("/inside/") ? "0.9" : "0.6" })),
  ...compareUrls.map((loc) => ({ loc, lastmod: compareChecked[loc], priority: "0.8" })),
  ...altUrls.map((loc) => ({ loc, lastmod: altChecked[loc], priority: loc.endsWith("/alternatives/") ? "0.6" : "0.8" })),
  ...guideUrls.map((loc) => ({ loc, lastmod: guideUpdated[loc], priority: "0.8" })),
  ...wikiUrls.map((u) => ({ loc: u.loc, lastmod: u.lastmod, priority: "0.6" })),
  { loc: `${SITE}/faq/`, lastmod: FAQ_UPDATED, priority: "0.6" },
  { loc: `${SITE}/legal/`, lastmod: "2026-11-03", priority: "0.3" },
  { loc: `${SITE}/terms/`, lastmod: "2026-11-21", priority: "0.3" },
  { loc: `${SITE}/privacy/`, lastmod: "2026-12-06", priority: "0.3" },
  { loc: `${SITE}/blog/`, lastmod: posts[0]?.date ?? "2026-11-01", priority: "0.8" },
  ...posts.map((p) => ({ loc: p.url, lastmod: p.modified, priority: "0.7" })),
];
writeFileSync(
  join(base, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority></url>`).join("\n")}
</urlset>
`,
);
}
writeSitemap(OUT, posts, wiki.urls);
for (const d of futureDates) writeSitemap(join(OUT, "_asof", d), liveOn(d), wikiUrlsOn(d));
writeFileSync(
  join(OUT, "404.html"),
  page({
    title: "Page not found — Agentwright",
    description: "That page does not exist.",
    url: `${SITE}/`,
    // Served for every missing URL (and at /404 itself): never indexed, no canonical.
    canonical: false,
    meta: `<meta name="robots" content="noindex">\n`,
    body: `<h1>Page not found</h1><p class="lede">That page does not exist. Try the <a href="/">home page</a> or the <a href="/blog/">blog</a>.</p>`,
  }),
);
// /legal/: refund policy + license terms, from content/pages/legal.md.
{
  const dir = join(OUT, "legal");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "index.html"),
    page({
      title: "Refund policy & license terms — Agentwright",
      description: "14-day no-questions refund, and what the Agentwright Starter license lets you do.",
      url: `${SITE}/legal/`,
      body: `<h1>Refund policy &amp; license terms</h1>\n<article>\n${marked.parse(readFileSync(join(root, "content/pages/legal.md"), "utf8"))}</article>\n<p>Ready, or still have a question? <a href="/#pricing">Back to pricing</a> · <a href="mailto:hello@agentwright.app">hello@agentwright.app</a></p>`,
    }),
  );
}
// /terms/ and /privacy/: from content/pages/{terms,privacy}.md.
for (const [slug, title, description] of [
  ["terms", "Terms of Service", "The terms for buying and using Agentwright Starter and agentwright.app."],
  ["privacy", "Privacy Policy", "What personal data agentwright.app and Agentwright Starter purchases involve, and how we handle it."],
]) {
  const dir = join(OUT, slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "index.html"),
    page({
      title: `${title} — Agentwright`,
      description,
      url: `${SITE}/${slug}/`,
      body: `<h1>${title}</h1>\n<article>\n${marked.parse(readFileSync(join(root, `content/pages/${slug}.md`), "utf8"))}</article>`,
    }),
  );
}
// /faq/: product FAQ from content/pages/faq.md ("## Group" / "### Question" + answer).
// Emits FAQPage structured data built from the same Markdown.
{
  const md = readFileSync(join(root, "content/pages/faq.md"), "utf8");
  const qa = md
    .split(/^### /m)
    .slice(1)
    .map((chunk) => {
      const [q, ...rest] = chunk.split("\n");
      const answer = rest.join("\n").split(/^## /m)[0].trim();
      return { q: q.trim(), a: marked.parse(answer) };
    });
  const jsonld = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    dateModified: FAQ_UPDATED,
    mainEntity: qa.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a.trim() } })),
  };
  const dir = join(OUT, "faq");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "index.html"),
    page({
      title: "FAQ — Agentwright Starter",
      description: "Price, refunds, license, what's inside, tech stack and updates for Agentwright Starter, the Claude agent SaaS starter kit.",
      url: `${SITE}/faq/`,
      meta: `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>\n`,
      body: `<h1>Frequently asked questions</h1>\n<p class="lede">Everything about buying and using Agentwright Starter. Not answered here? Email <a href="mailto:hello@agentwright.app" style="color:inherit">hello@agentwright.app</a>.</p>\n<p class="meta">Last updated ${fmtDate(FAQ_UPDATED)}, for version ${KIT_VERSION} of the kit.</p>\n<article class="faq">\n${marked.parse(md)}</article>\n<div class="cta"><p><strong>Agentwright Starter, $99 launch price</strong> (list $149, first 50 licenses). The code LAUNCH is applied at checkout. 14-day refund, no questions asked.</p><a class="btn" href="${BUY_URL}">Buy now</a> <a class="cta-link" href="/inside/">Read the code first</a></div>`,
    }),
  );
}
// /api/ holds JSON endpoints (comments, visit counter, order lookup), not pages: crawling them only produced 4xx reports.
writeFileSync(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${SITE}/sitemap.xml\n`);

// Price change alert signup (scripts/lib/price-alert.mjs) on pricing pages, tools and blog posts.
{
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name === "index.html") {
        const urlPath = "/" + relative(OUT, d).split(sep).join("/") + "/";
        if (!wantsPriceAlert(urlPath)) continue;
        const html = readFileSync(f, "utf8");
        if (html.includes(PRICE_ALERT_MARK) || !html.includes("<footer")) continue;
        writeFileSync(f, html.replace(/<footer(?![\s\S]*<footer)/, `${priceAlertBox(urlPath)}<footer`));
      }
    }
  };
  walk(OUT);
}

// Cookieless visit counter (functions/api/hit.ts): add one beacon to every HTML page in dist/.
{
  // Owner opt-out: open any page once with ?notrack=1 (per browser/device) to stop counting your own visits; ?notrack=0 undoes it.
  // Also counts new visitors per ?utm_source= and these events (lib/stats.ts), each with the page path:
  //   buy_click      a click on a checkout link (buy.polar.sh)
  //   preview_click  a click on any link that starts with /inside/ (anchors such as /inside/#lib-agent-loop-ts included)
  //   kit_click      on a page other than "/": a click on a link to "/" or "/#pricing", or on a button in a kit box
  //                  (.kitbox .kb-btn; a text link inside a box is not a button); a kit-box button that is already a buy_click or preview_click sends that event with
  //                  k:1 instead, and the server counts both in one write
  //   price_seen     on "/": the pricing block (#pricing) came into view; at most once per page view, and only
  //                  after the page view itself was sent, so it is never sent where a page view is not
  // Not counted: automated browsers (navigator.webdriver), pages closed or left in the background before
  // they were visible for three seconds, and the 404 page (crawlers guess addresses such as /login).
  // Wrapped in a function so its short variable names cannot clash with a page's own scripts.
  const BEACON = `<script>(function(){var n=0,u="";try{var s=new URLSearchParams(location.search),q=s.get("notrack");u=s.get("utm_source")||"";if(q==="1")localStorage.setItem("aw_notrack","1");if(q==="0")localStorage.removeItem("aw_notrack");n=localStorage.getItem("aw_notrack")}catch(e){}try{if(!n&&!navigator.webdriver){var P=location.pathname,b=function(o){navigator.sendBeacon("/api/hit",JSON.stringify(o))},d=0,t=0,w=0,f=function(){if(d&&w===1){w=2;b({e:"price_seen",p:P})}},v=function(){clearTimeout(t);if(!d&&document.visibilityState==="visible")t=setTimeout(function(){d=1;b({p:P,r:document.referrer,u:u});f()},3000)};document.addEventListener("visibilitychange",v);v();var g=P==="/"&&document.getElementById("pricing");if(g&&window.IntersectionObserver){var o=new IntersectionObserver(function(x){for(var i=0;i<x.length;i++)if(x[i].isIntersecting&&!w){w=1;o.disconnect();f()}});o.observe(g)}document.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a)return;var h=a.getAttribute("href")||"",k=P!=="/"&&a.classList.contains("kb-btn")&&a.closest(".kitbox")?1:0,ev=h.indexOf("buy.polar.sh")>=0?"buy_click":(h.indexOf("/inside/")===0?"preview_click":(P!=="/"&&(k||h==="/"||h==="/#pricing")?"kit_click":""));if(ev){var m={e:ev,p:P};if(k&&ev!=="kit_click")m.k=1;b(m)}},true)}}catch(e){}})()</script>`;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith(".html") && e.name !== "404.html") {
        const html = readFileSync(f, "utf8");
        if (!html.includes("/api/hit") && html.includes("</body>")) writeFileSync(f, html.replace(/<\/body>(?![\s\S]*<\/body>)/, `${BEACON}\n</body>`));
      }
    }
  };
  walk(OUT);
}

console.log(`today ${TODAY}${PREVIEW ? " (PREVIEW: future posts and wiki entries included)" : ""}; queued: ${queued.map((p) => `${p.date} ${p.slug}`).join(", ") || "none"}`);
console.log(`wiki queued: ${wikiQueued.map((e) => `${e.publish} ${e.slug}`).join(", ") || "none"}`);
console.log(`dist/ ready — ${posts.length} post(s): ${posts.map((p) => p.slug).join(", ")}; ${tools.length} tool(s): ${tools.map((t) => t.slug).join(", ")}; ${wiki.entries.length} wiki entr${wiki.entries.length === 1 ? "y" : "ies"}`);
