// The wiki (/wiki/): a neutral encyclopedia of coding terms, one Markdown file per entry.
// The writer's guide and the figure palette are in content/wiki/README.md.
//
// Called from build-blog.mjs:
//   const wiki = buildWikiPages({ page, esc, SITE, OUT, root, today: TODAY });  // { urls: [{ loc, lastmod }] }
// and from scripts/wiki-wanted.mjs (terms that are linked but not written yet).
//
// Pages: /wiki/ (search, categories, A-Z, recently changed), /wiki/<slug>/, /wiki/category/<slug>/,
// and /wiki/search.json for the search box. Nothing here enters the blog feed, the dev.to copy or the
// social queues: those are built from content/posts only.
//
// Dated release: an entry with `publish: YYYY-MM-DD` after `today` is left out of everything built here
// (isOpen). build-blog.mjs builds the wiki once for today and once per future publish date into
// dist/_asof/<date>/, and functions/_middleware.ts serves the snapshot for the current day (Korea time).
//
// WIKI_DIR=<folder> builds the English wiki from another folder (tests and local previews use
// tests/fixtures/wiki). Figures are read from <folder>/figures/.
//
// Languages: everything goes through one key of WIKI_LANGS (folder, URL base, UI strings). Only "en" is
// built today. A Korean wiki is one more entry, e.g.
//   ko: { dir: "content/wiki-ko", base: "/ko/wiki/", htmlLang: "ko", strings: KO, wordBoundary: false }
// built with buildWikiPages({ ..., lang: "ko" }); an entry with the same slug in both languages gets the
// "한국어" link and hreflang pairs (alternates()).
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Marked } from "marked";
import { markedHighlight } from "./highlight.mjs";

const fmtLong = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const fmtShort = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

const EN = {
  wiki: "Wiki",
  wikiName: "Agentwright Wiki",
  home: "Home",
  lede: "An encyclopedia of coding terms: Claude agents and SaaS, AI agent development and general programming. Neutral, with sources.",
  count: (n) => (n === 1 ? "1 entry" : `${n.toLocaleString("en-US")} entries`),
  empty: "No entries yet. The first ones are being written.",
  search: "Search the wiki",
  noResults: "No entry matches. Try another word, or browse the index below.",
  categories: "Categories",
  az: "A–Z index",
  recent: "Recently changed",
  contents: "Contents",
  category: "Category",
  kind: "Kind",
  kinds: { term: "Term", code: "Code" },
  alsoCalled: "Also called",
  related: "Related",
  relatedEntries: "Related entries",
  whatLinksHere: "What links here",
  noBacklinks: "No other entry links here yet.",
  sources: "Sources",
  read: "read",
  updated: "Last updated",
  notWritten: "Not written yet",
  suggestEdit: "Suggest an edit",
  editLine: (href) => `Spotted a mistake or something missing? <a href="${href}" rel="noopener">Suggest an edit</a> on GitHub. Suggestions may be used freely by the site.`,
  rights: "© Agentwright. Text may be quoted with a link back.",
  // Ring 1 only (Claude agents & SaaS): one muted line, no button, no price.
  kitLine: `Agentwright Starter implements this: <a class="kb-btn" href="/inside/">see what's inside</a>.`,
  categoryTitle: (name) => `Category: ${name}`,
  categoryDescription: (name, titles) =>
    `Wiki entries in the category ${name}: ${titles.slice(0, 6).join(", ")}${titles.length > 6 ? " and more" : ""}.`,
  homeTitle: "Wiki: coding terms explained — Agentwright",
  homeDescription: "A neutral encyclopedia of coding terms: Claude agents and SaaS, AI agent development and general programming, with sources.",
  fmtLong,
  fmtShort,
  langName: "English",
};

export const WIKI_LANGS = {
  // wordBoundary: auto-links match whole words only. Off for languages that attach particles to nouns.
  en: { dir: "content/wiki", base: "/wiki/", htmlLang: "en", strings: EN, wordBoundary: true },
};
// The link to the other language shown next to "Suggest an edit".
const OTHER_LANG_LABEL = { en: "English", ko: "한국어" };

const REPO_EDIT = "https://github.com/agentwright-app/site/edit/main/";
const KINDS = new Set(["term", "code"]);
const RINGS = new Set([1, 2, 3]);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const slugify = (s) =>
  String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
const htmlEsc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---------------------------------------------------------------- front matter

const unquote = (v) => (/^"(.*)"$/.test(v) || /^'(.*)'$/.test(v) ? v.slice(1, -1) : v);
// " #" starts a comment in an unquoted value, as in YAML.
function stripComment(v) {
  if (/^["']/.test(v)) {
    const end = v.indexOf(v[0], 1);
    return end > 0 ? v.slice(0, end + 1) : v;
  }
  return v.replace(/\s+#.*$/, "").trim();
}
function scalar(raw) {
  const v = stripComment(raw.trim());
  if (v.startsWith("[") && v.endsWith("]"))
    return [...v.slice(1, -1).matchAll(/\s*("([^"]*)"|'([^']*)'|[^,]+)\s*(?:,|$)/g)].map((m) => (m[2] ?? m[3] ?? m[1]).trim()).filter(Boolean);
  return unquote(v);
}

/** The YAML subset of the contract: scalars, [inline, lists], block lists of scalars or of maps. */
export function parseFrontMatter(text) {
  const meta = {};
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const m = line.match(/^([A-Za-z_][\w-]*):(.*)$/);
    if (!m) throw new Error(`front matter line ${i + 1} is not "key: value": ${line}`);
    const [, key, rest] = m;
    if (stripComment(rest.trim()) !== "") {
      meta[key] = scalar(rest);
      continue;
    }
    const items = [];
    while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || /^-\s/.test(lines[i + 1]) || !lines[i + 1].trim())) {
      const l = lines[++i];
      if (!l.trim() || /^\s*#/.test(l)) continue;
      const item = l.match(/^\s*-\s+(.*)$/);
      const kv = (s) => s.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
      if (item) {
        const pair = kv(item[1]);
        items.push(pair ? { [pair[1]]: scalar(pair[2]) } : scalar(item[1]));
      } else {
        const pair = kv(l.trim());
        const last = items.at(-1);
        if (!pair || !last || typeof last !== "object") throw new Error(`cannot read "${l.trim()}" under ${key}`);
        last[pair[1]] = scalar(pair[2]);
      }
    }
    meta[key] = items;
  }
  return meta;
}

/** Reads one entry and checks it against the contract. Throws one error that names every problem. */
export function parseWikiEntry(src, file = "entry.md", { today } = {}) {
  const m = src.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error(`${file}: missing front matter (--- ... ---)`);
  let meta;
  try {
    meta = parseFrontMatter(m[1]);
  } catch (e) {
    throw new Error(`${file}: front matter: ${e.message}`);
  }
  const errs = [];
  for (const k of ["title", "slug", "summary", "kind", "ring", "category", "updated"])
    if (meta[k] === undefined || meta[k] === "" || Array.isArray(meta[k])) errs.push(`${k} is required (one value)`);
  const list = (k) => (meta[k] === undefined || meta[k] === "" ? [] : Array.isArray(meta[k]) ? meta[k] : [meta[k]]);
  const e = {
    title: String(meta.title ?? ""),
    slug: String(meta.slug ?? ""),
    summary: String(meta.summary ?? ""),
    kind: String(meta.kind ?? ""),
    ring: Number(meta.ring),
    category: String(meta.category ?? ""),
    aliases: list("aliases").map(String),
    related: list("related").map(String),
    figure: meta.figure ? String(meta.figure) : "",
    figureCaption: meta.figure_caption ? String(meta.figure_caption) : "",
    sources: list("sources"),
    updated: String(meta.updated ?? ""),
    publish: meta.publish === undefined || meta.publish === "" ? "" : String(meta.publish),
    body: m[2],
    file,
  };
  if (e.slug && !SLUG_RE.test(e.slug)) errs.push(`slug "${e.slug}" must be lowercase letters, digits and single hyphens`);
  const base = file.split(/[\\/]/).pop().replace(/\.md$/, "");
  if (e.slug && base !== e.slug) errs.push(`slug "${e.slug}" does not match the file name ${base}.md`);
  if (meta.kind !== undefined && !KINDS.has(e.kind)) errs.push(`kind must be term or code, not "${e.kind}"`);
  if (meta.ring !== undefined && !RINGS.has(e.ring)) errs.push(`ring must be 1, 2 or 3, not "${meta.ring}"`);
  // Optional `publish: YYYY-MM-DD`: the entry opens on that day (Korea time), like a post's `date`. Until then
  // `updated` and the sources' `read` dates may be as late as `publish`; once it is open, never after today.
  if (Array.isArray(meta.publish) || (e.publish && !DATE_RE.test(e.publish))) errs.push(`publish must be YYYY-MM-DD, not "${e.publish}"`);
  const waiting = today && DATE_RE.test(e.publish) && e.publish > today;
  const limit = waiting ? e.publish : today;
  const after = () => (waiting ? `is after publish (${e.publish})` : `is after today (${today})`);
  if (e.updated && !DATE_RE.test(e.updated)) errs.push(`updated must be YYYY-MM-DD, not "${e.updated}"`);
  else if (e.updated && limit && e.updated > limit) errs.push(`updated ${e.updated} ${after()}`);
  for (const r of e.related) if (!SLUG_RE.test(r)) errs.push(`related "${r}" is not a slug`);
  if (e.figure && !/^[a-z0-9][a-z0-9-]*\.svg$/.test(e.figure)) errs.push(`figure "${e.figure}" must be a file name like name.svg`);
  if (e.figure && !e.figureCaption) errs.push("figure needs figure_caption");
  e.sources = e.sources.map((s, i) => {
    const n = i + 1;
    if (!s || typeof s !== "object" || !s.title || !s.url) {
      errs.push(`source ${n} needs title and url`);
      return { title: "", url: "", read: "" };
    }
    if (!/^https?:\/\/[^\s/]+/.test(s.url)) errs.push(`source ${n} url must start with http(s)://`);
    if (s.read !== undefined && !DATE_RE.test(String(s.read))) errs.push(`source ${n} read must be YYYY-MM-DD`);
    else if (s.read && limit && s.read > limit) errs.push(`source ${n} read ${s.read} ${after()}`);
    return { title: String(s.title), url: String(s.url), read: s.read ? String(s.read) : "" };
  });
  if (/^\[\^\d+\]:/m.test(e.body)) errs.push("write no footnote definitions ([^1]: ...): [^n] refers to the n-th item of sources");
  if (errs.length) throw new Error(`${file}: ${errs.join("; ")}`);
  return e;
}

/** True when the entry is open on `day` (no `publish`, or `publish` on or before that day). */
export const isOpen = (e, day) => !e.publish || !day || e.publish <= day;
/** The day the entry last changed for a reader: `updated`, or the opening day when that is later. */
export const changedOn = (e) => (e.publish > e.updated ? e.publish : e.updated);
/** Entries not open yet on `day`, by publish date then slug: [{ slug, title, publish, category }]. */
export function upcoming(entries, day) {
  return entries
    .filter((e) => !isOpen(e, day))
    .sort((a, b) => (a.publish === b.publish ? (a.slug < b.slug ? -1 : 1) : a.publish < b.publish ? -1 : 1));
}

/**
 * The meta description: the summary cut to at most `max` characters, at the end of a sentence when one ends
 * late enough, otherwise at a word boundary with "…". The full summary stays on the page and in JSON-LD.
 */
export function metaDescription(summary, max = 155) {
  const s = String(summary).replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const head = s.slice(0, max + 1);
  let cut = -1;
  for (const m of head.matchAll(/[.!?](?=\s)/g)) if (m.index + 1 <= max) cut = m.index + 1;
  if (cut >= Math.min(60, max / 2)) return s.slice(0, cut);
  const words = s.slice(0, max).match(/^([\s\S]*\S)\s/);
  const w = words ? words[1].replace(/[\s,;:–—-]+$/, "") : s.slice(0, max - 1);
  return (w.length > max - 1 ? w.slice(0, max - 1) : w) + "…";
}

/** The folder of one language's entries. WIKI_DIR overrides the English folder (tests, previews). */
export function wikiDir(root, lang = "en") {
  const cfg = WIKI_LANGS[lang];
  if (!cfg) throw new Error(`wiki: unknown language ${lang}`);
  return lang === "en" && process.env.WIKI_DIR ? process.env.WIKI_DIR : join(root, cfg.dir);
}

/** Entries of one language, sorted by slug. */
export function loadWiki(root, { lang = "en", dir = wikiDir(root, lang), today } = {}) {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f !== "README.md" && !f.startsWith("_"))
    .sort()
    .map((f) => parseWikiEntry(readFileSync(join(dir, f), "utf8"), `${WIKI_LANGS[lang].dir}/${f}`, { today }));
  checkCollisions(entries);
  return entries;
}

/** Two entries may not share a slug, and one title or alias may not belong to two entries. */
export function checkCollisions(entries) {
  const slugs = new Set();
  const names = new Map();
  const errs = [];
  for (const e of entries) {
    if (slugs.has(e.slug)) errs.push(`slug ${e.slug} is used twice`);
    slugs.add(e.slug);
    for (const n of new Set([e.title, ...e.aliases].map((s) => s.toLowerCase().trim()))) {
      const other = names.get(n);
      if (other && other !== e.slug) errs.push(`"${n}" is the title or an alias of both ${other} and ${e.slug}`);
      names.set(n, e.slug);
    }
  }
  if (errs.length) throw new Error(`wiki: ${errs.join("; ")}`);
}

// ---------------------------------------------------------------- figures (inlined SVG)

const SVG_ELEMS = new Map(
  ["svg", "g", "defs", "title", "desc", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "text", "tspan", "use", "clipPath"].map((n) => [n.toLowerCase(), n]),
);
const SVG_ATTRS = new Map(
  [
    "id", "class", "viewBox", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "d", "points", "width", "height",
    "transform", "fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap", "stroke-linejoin",
    "stroke-miterlimit", "opacity", "fill-opacity", "stroke-opacity", "fill-rule", "clip-rule", "clip-path", "text-anchor",
    "dominant-baseline", "font-size", "font-weight", "font-style", "font-family", "letter-spacing", "dx", "dy", "rotate",
    "textLength", "lengthAdjust", "marker-start", "marker-mid", "marker-end", "href", "xlink:href", "preserveAspectRatio",
    "vector-effect", "pathLength", "clipPathUnits", "role", "aria-hidden", "aria-label",
  ].map((n) => [n.toLowerCase(), n]),
);
// Shared on the page (FIGURE_DEFS): references to these ids are kept as they are.
const SHARED_IDS = new Set(["wk-arrow", "wk-arrow-accent"]);
const COLOUR_OK = /^(none|currentcolor|transparent|inherit|url\(#[\w-]+\)|var\(--(ink|muted|accent|line|card|bg|link)\))$/i;

/**
 * Sanitises one SVG file for inlining. Returns { svg (inner markup without the root tag), viewBox: [x,y,w,h],
 * title, warnings: [what was removed], errors: [contract problems] }. Only drawing elements and attributes
 * survive; ids are prefixed with `prefix` so several figures can share a page.
 */
export function sanitizeSvg(src, { prefix = "wf-" } = {}) {
  const warnings = [];
  const errors = [];
  const fixId = (id) => (SHARED_IDS.has(id) ? id : `${prefix}${id}`);
  const fixUrls = (v) => v.replace(/url\(\s*#([\w-]+)\s*\)/g, (_, id) => `url(#${fixId(id)})`);
  const stack = []; // { name, drop }
  let out = "";
  let root = null;
  let title = "";
  let inTitle = false;
  const tokens = String(src).matchAll(
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=\/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|[^<]+|</g,
  );
  for (const t of tokens) {
    const [tok, close, rawName, rawAttrs, selfClose] = t;
    if (!rawName) {
      if (tok.startsWith("<![CDATA[")) warnings.push("CDATA section removed");
      if (tok.startsWith("<") ) continue; // comments, declarations, a stray "<"
      if (stack.length && stack.at(-1).drop) continue;
      if (!stack.length) continue; // text outside the root
      const text = tok.replace(/&(?!(#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);)/g, "&amp;").replace(/>/g, "&gt;");
      if (inTitle) title += text;
      out += text;
      continue;
    }
    const lower = rawName.toLowerCase();
    if (close) {
      const top = stack.pop();
      if (!top || top.name !== lower) {
        errors.push(`malformed SVG: </${rawName}> does not close <${top?.name ?? "nothing"}>`);
        break;
      }
      if (lower === "title") inTitle = false;
      if (!top.drop && stack.length) out += `</${SVG_ELEMS.get(lower)}>`;
      continue;
    }
    const parentDrop = stack.length > 0 && stack.at(-1).drop;
    const allowed = SVG_ELEMS.has(lower);
    const drop = parentDrop || !allowed;
    if (!allowed && !parentDrop) warnings.push(`<${rawName}> removed with its content`);
    if (!root) {
      if (lower !== "svg") {
        errors.push("the file must start with <svg>");
        break;
      }
    } else if (lower === "svg" && !drop) {
      errors.push("nested <svg> is not allowed");
      break;
    }
    // Attributes
    const attrs = [];
    for (const a of (rawAttrs ?? "").matchAll(/([^\s=\/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
      const an = a[1];
      const val = (a[2] ?? a[3] ?? "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
      attrs.push([an, val]);
    }
    let attrOut = "";
    if (!drop) {
      for (const [an, val] of attrs) {
        const al = an.toLowerCase();
        if (al === "xmlns" || al.startsWith("xmlns:")) continue;
        if (al.startsWith("on")) { warnings.push(`event attribute ${an} removed`); continue; }
        if (al === "style") { warnings.push(`style attribute on <${rawName}> removed (use the palette classes)`); continue; }
        if (!SVG_ATTRS.has(al)) { warnings.push(`attribute ${an} on <${rawName}> removed`); continue; }
        if (/javascript:|data:/i.test(val)) { warnings.push(`attribute ${an} with a script or data URL removed`); continue; }
        let v = val;
        if (al === "href" || al === "xlink:href") {
          if (lower !== "use" || !/^#[\w-]+$/.test(v)) { warnings.push(`reference ${an}="${val}" removed (only href="#id" on <use>)`); continue; }
          attrOut += ` href="#${fixId(v.slice(1))}"`;
          continue;
        }
        if (/url\(/i.test(v)) {
          if ([...v.matchAll(/url\(([^)]*)\)/gi)].some((u) => !/^\s*#[\w-]+\s*$/.test(u[1]))) { warnings.push(`external reference in ${an} removed`); continue; }
          v = fixUrls(v);
        }
        if ((al === "fill" || al === "stroke") && !COLOUR_OK.test(v.trim())) {
          errors.push(`fixed colour ${an}="${val}" on <${rawName}>: use a palette class, currentColor or none`);
          continue;
        }
        if (al === "id") v = fixId(v);
        attrOut += ` ${SVG_ATTRS.get(al)}="${v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`;
      }
    }
    if (!root) {
      root = Object.fromEntries(attrs.map(([k, v]) => [k.toLowerCase(), v]));
      if (selfClose) break;
      stack.push({ name: lower, drop: false });
      continue;
    }
    if (!selfClose) stack.push({ name: lower, drop });
    if (lower === "title" && !drop && stack.length === 2) inTitle = true;
    if (!drop) out += `<${SVG_ELEMS.get(lower)}${attrOut}${selfClose ? "/" : ""}>`;
  }
  if (!root) errors.push("no <svg> element");
  else if (stack.length && !errors.length) errors.push(`malformed SVG: <${stack.at(-1).name}> is not closed`);
  const vb = (root?.viewbox ?? "").trim().split(/[\s,]+/).map(Number);
  if (root && (vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0)) errors.push('the <svg> needs a viewBox="0 0 width height"');
  const decoded = title.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
  return { svg: out.trim(), viewBox: vb, title: decoded, warnings, errors };
}

/**
 * One figure as HTML. `mode` "body" (scales down to 75 %, then scrolls inside its box) or "infobox"
 * (fills the box). Throws on a contract problem; prints sanitiser warnings through `warn`.
 */
export function renderFigure({ dir, name, alt, caption, mode = "body", index = 0, where = "", warn = console.warn }) {
  const file = join(dir, "figures", name);
  if (!/^[a-z0-9][a-z0-9-]*\.svg$/.test(name)) throw new Error(`${where}: figure "${name}" must be a file name like name.svg in figures/`);
  if (!existsSync(file)) throw new Error(`${where}: figure ${name} not found in figures/`);
  const s = sanitizeSvg(readFileSync(file, "utf8"), { prefix: `wf${index}-${name.replace(/\.svg$/, "")}-` });
  if (s.errors.length) throw new Error(`${where}: figures/${name}: ${s.errors.join("; ")}`);
  for (const w of s.warnings) warn(`warning: figures/${name}: ${w}`);
  const label = alt || s.title;
  if (!label) throw new Error(`${where}: figure ${name} needs alt text${mode === "infobox" ? " (a <title> in the SVG)" : ' (![alt text](figure:name.svg "Caption"))'}`);
  if (!caption) throw new Error(`${where}: figure ${name} needs a caption${mode === "infobox" ? " (figure_caption)" : ' (![alt](figure:name.svg "Caption"))'}`);
  const [x, y, w, h] = s.viewBox;
  const size = mode === "body" ? ` style="width:${w}px;min-width:${Math.round(w * 0.75)}px"` : "";
  const svg = `<svg class="wk-svg" viewBox="${x} ${y} ${w} ${h}" role="img" aria-label="${htmlEsc(label)}"${size}>${s.svg}</svg>`;
  return mode === "body"
    ? `<figure class="wk-fig"><div class="wk-fig-box" tabindex="0" role="group" aria-label="Figure">${svg}</div><figcaption>${htmlEsc(caption)}</figcaption></figure>`
    : `<figure>${svg}<figcaption>${htmlEsc(caption)}</figcaption></figure>`;
}

// Arrowheads shared by every figure on a page (content/wiki/README.md: arrow, arrow-accent, arrow-both).
const FIGURE_DEFS = `<svg class="wk-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs><marker id="wk-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0 0.8 L9.5 5 L0 9.2 Z" class="wk-mk"/></marker><marker id="wk-arrow-accent" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M0 0.8 L9.5 5 L0 9.2 Z" class="wk-mk-accent"/></marker></defs></svg>`;

// ---------------------------------------------------------------- body: links, citations, headings

/** Calls fn(text) for each text run of an HTML fragment outside `skip` elements; tags are copied unchanged. */
function mapText(html, skip, fn) {
  let depth = 0;
  return html.replace(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)\b[^>]*>|[^<]+/g, (tok, close, tag) => {
    if (tag) {
      if (skip.has(tag.toLowerCase()) && !/\/>$/.test(tok)) depth += close ? -1 : 1;
      return tok;
    }
    if (tok.startsWith("<!--") || depth > 0) return tok;
    return fn(tok);
  });
}
const CODE_TAGS = new Set(["code", "pre", "kbd", "samp", "script", "style", "svg", "figure"]);
const NO_AUTOLINK = new Set([...CODE_TAGS, "a", "h1", "h2", "h3", "h4", "h5", "h6", "sup", "figcaption", "span"]);
const PIPE = "\uE000";

/**
 * Before Markdown: `[[slug|text]]` outside code gets a private separator, so the "|" cannot split a
 * table cell. Code fences and inline code are left alone.
 */
function protectWikiLinks(md) {
  let fence = null;
  return md
    .split("\n")
    .map((line) => {
      const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (f) {
        if (!fence) fence = f[1][0];
        else if (f[1][0] === fence) fence = null;
        return line;
      }
      if (fence || /^( {4}|\t)/.test(line)) return line;
      return line
        .split(/(`+[^`]*`+)/)
        .map((part, i) => (i % 2 ? part : part.replace(/\[\[([^\]|\n]+)\|([^\]\n]+)\]\]/g, `[[$1${PIPE}$2]]`)))
        .join("");
    })
    .join("\n");
}

/** [[slug]] and [[slug|text]] outside code. Returns the HTML, the slugs linked and the missing ones. */
export function explicitLinks(html, { exists, href, titleOf = (s) => s, notWritten = "Not written yet" }) {
  const linked = new Set();
  const missing = new Set();
  const out = mapText(html, CODE_TAGS, (text) =>
    text.replace(new RegExp(`\\[\\[([^\\]|${PIPE}]+?)(?:[|${PIPE}]([^\\]]+?))?\\]\\]`, "g"), (_, rawSlug, shown) => {
      const slug = slugify(rawSlug.replace(/&#39;|&amp;|&quot;/g, ""));
      if (exists(slug)) {
        linked.add(slug);
        return `<a href="${href(slug)}">${shown?.trim() || htmlEsc(titleOf(slug))}</a>`;
      }
      missing.add(slug);
      return `<span class="missing" title="${notWritten}">${shown?.trim() || rawSlug.trim().replace(/-/g, " ")}</span>`;
    }),
  );
  return { html: out, linked, missing };
}

/**
 * Auto-links: the first occurrence on the page of another entry's title or alias in body prose becomes a
 * link. Case-insensitive, whole words, longest match first; never in code, headings, links, figures or
 * citations, never to the page itself, never to an entry the page already links to explicitly.
 *   terms: [[name, slug]] for every entry, the page's own included (its names are matched and left as text)
 */
export function autoLink(html, { terms, self, already = new Set(), href, wordBoundary = true }) {
  const map = new Map();
  for (const [name, slug] of terms) {
    const key = htmlEsc(name.trim()).toLowerCase();
    if (key && !map.has(key)) map.set(key, slug);
  }
  if (!map.size) return { html, linked: new Set() };
  const alts = [...map.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1)).map(reEsc);
  const re = wordBoundary
    ? new RegExp(`(?<![\\p{L}\\p{N}_&#])(${alts.join("|")})(?![\\p{L}\\p{N}_])`, "giu")
    : new RegExp(`(${alts.join("|")})`, "giu");
  const done = new Set(already);
  const linked = new Set();
  const out = mapText(html, NO_AUTOLINK, (text) =>
    text.replace(re, (match) => {
      const slug = map.get(match.toLowerCase());
      if (!slug || slug === self || done.has(slug)) return match;
      done.add(slug);
      linked.add(slug);
      return `<a href="${href(slug)}">${match}</a>`;
    }),
  );
  return { html: out, linked };
}

/** [^n] outside code becomes a superscript link to the n-th source. Throws when there is no n-th source. */
export function citations(html, count, where = "") {
  const used = new Set();
  const bad = new Set();
  const out = mapText(html, CODE_TAGS, (text) =>
    text.replace(/\[\^(\d+)\]/g, (_, d) => {
      const n = Number(d);
      if (n < 1 || n > count) { bad.add(n); return _; }
      used.add(n);
      return `<sup class="ref"><a href="#src-${n}">[${n}]</a></sup>`;
    }),
  );
  if (bad.size) throw new Error(`${where}: citation ${[...bad].map((n) => `[^${n}]`).join(", ")} but the entry has ${count} source${count === 1 ? "" : "s"}`);
  return { html: out, used };
}

const stripTags = (s) => s.replace(/<[^>]+>/g, "");
const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Numbers the ## headings, gives them ids and returns them for the table of contents. */
export function headings(html, reserved = []) {
  const used = new Set(reserved);
  const toc = [];
  const out = html.replace(/<h2>([\s\S]*?)<\/h2>/g, (_, inner) => {
    const text = decode(stripTags(inner)).trim();
    const baseId = slugify(text) || "section";
    let id = baseId;
    for (let n = 2; used.has(id); n++) id = `${baseId}-${n}`;
    used.add(id);
    toc.push({ id, text });
    return `<h2 id="${id}"><span class="n">${toc.length}</span>${inner}</h2>`;
  });
  return { html: out, toc };
}

const TAIL_IDS = ["related", "links-here", "sources"];

/** A Markdown renderer per build: highlighted code, figure placeholders, tables in a scroll box. */
function makeMarked(figs) {
  const md = new Marked(markedHighlight);
  md.use({
    renderer: {
      image({ href, title, text }) {
        if (!String(href).startsWith("figure:")) return false;
        figs.push({ name: href.slice("figure:".length), alt: decode(text ?? "").trim(), caption: (title ?? "").trim() });
        return `<wk-fig data-i="${figs.length - 1}"></wk-fig>`;
      },
    },
  });
  return md;
}

/**
 * Renders every entry's body and works out the link graph. Reads figure files from `dir`; writes nothing.
 * Returns { bySlug, rendered: Map(slug -> { html, toc, links:Set, hasFigures }), backlinks: Map(slug -> [slugs]), wanted }
 */
export function buildWikiModel(entries, { lang = "en", dir = null, warn = console.warn } = {}) {
  const cfg = WIKI_LANGS[lang];
  const bySlug = new Map(entries.map((e) => [e.slug, e]));
  const href = (slug) => `${cfg.base}${slug}/`;
  const terms = entries.flatMap((e) => [e.title, ...e.aliases].map((n) => [n, e.slug]));
  const rendered = new Map();
  const wantedBy = new Map(); // missing slug -> Set of entries that ask for it
  const want = (slug, from) => {
    if (!wantedBy.has(slug)) wantedBy.set(slug, new Set());
    wantedBy.get(slug).add(from);
  };
  for (const e of entries) {
    const figs = [];
    const raw = makeMarked(figs).parse(protectWikiLinks(e.body));
    const ex = explicitLinks(raw, { exists: (s) => bySlug.has(s), href, titleOf: (s) => bySlug.get(s).title, notWritten: cfg.strings.notWritten });
    const au = autoLink(ex.html, { terms, self: e.slug, already: ex.linked, href, wordBoundary: cfg.wordBoundary });
    const ci = citations(au.html, e.sources.length, e.file);
    const h = headings(ci.html, TAIL_IDS);
    // Figures: each placeholder must be a paragraph of its own.
    let html = h.html.replace(/<p>\s*(<wk-fig data-i="\d+"><\/wk-fig>)\s*<\/p>/g, "$1");
    if (/<wk-fig data-i="\d+"><\/wk-fig>/.test(html.replace(/^<wk-fig data-i="\d+"><\/wk-fig>$/gm, "")))
      throw new Error(`${e.file}: put each figure on a line of its own, with an empty line before and after`);
    html = html.replace(/<wk-fig data-i="(\d+)"><\/wk-fig>/g, (_, i) => {
      const f = figs[Number(i)];
      if (!f.alt) throw new Error(`${e.file}: figure ${f.name} needs alt text: ![alt text](figure:${f.name} "Caption")`);
      if (!f.caption) throw new Error(`${e.file}: figure ${f.name} needs a caption: ![${f.alt}](figure:${f.name} "Caption")`);
      return renderFigure({ dir, name: f.name, alt: f.alt, caption: f.caption, index: Number(i) + 1, where: e.file, warn });
    });
    // Tables scroll inside their own box on a phone.
    html = html.replace(/<table>/g, '<div class="wk-table" role="region" aria-label="Table" tabindex="0"><table>').replace(/<\/table>/g, "</table></div>");
    const links = new Set([...ex.linked, ...au.linked]);
    links.delete(e.slug);
    for (const s of ex.missing) want(s, e.slug);
    for (const s of e.related) if (!bySlug.has(s)) want(s, e.slug);
    rendered.set(e.slug, { html, toc: h.toc, links, hasFigures: figs.length > 0 || !!e.figure });
  }
  // What links here: entries whose body or related list links to this one.
  const backlinks = new Map(entries.map((e) => [e.slug, []]));
  for (const e of entries) {
    const to = new Set([...rendered.get(e.slug).links, ...e.related.filter((s) => bySlug.has(s) && s !== e.slug)]);
    for (const s of to) backlinks.get(s).push(e.slug);
  }
  for (const list of backlinks.values()) list.sort((a, b) => bySlug.get(a).title.localeCompare(bySlug.get(b).title));
  return { bySlug, rendered, backlinks, wanted: wantedList(wantedBy) };
}

/** Wanted terms, most-asked first: [{ slug, count, from: [slugs] }]. */
function wantedList(wantedBy) {
  return [...wantedBy]
    .map(([slug, from]) => ({ slug, count: from.size, from: [...from].sort() }))
    .sort((a, b) => b.count - a.count || (a.slug < b.slug ? -1 : 1));
}

// ---------------------------------------------------------------- styles

// Everything specific to the wiki; the page shell (colours, header, footer) comes from build-blog.mjs.
export const WIKI_CSS = `
main.wiki{max-width:880px;padding:8px 0 40px;min-width:0}
.wbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0 14px;border-bottom:1px solid var(--line)}
.wbar .wname{font-size:13px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);text-decoration:none;white-space:nowrap}
.wsearch{position:relative;flex:0 1 300px;margin:0}
.wsearch svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:var(--muted);pointer-events:none}
.wsearch input{width:100%;font:inherit;font-size:16px;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:9px;padding:6px 12px 6px 32px;-webkit-appearance:none;appearance:none}
.wsearch input::placeholder{color:var(--muted)}
.wsearch input:focus{outline:2px solid var(--accent);outline-offset:1px}
.wk-results{list-style:none;margin:0;padding:0}
.wk-results:not(:empty){margin:10px 0 4px;border:1px solid var(--line);border-radius:12px;background:var(--card);padding:4px 16px}
.wk-results li{padding:10px 0;border-bottom:1px solid var(--line)}.wk-results li:last-child{border-bottom:0}
.wk-results a{font-weight:600;color:var(--link);text-decoration:none}.wk-results p{margin:2px 0 0;color:var(--muted);font-size:14px;line-height:1.45}
.wk-results li.on{margin:0 -16px;padding:10px 16px;background:color-mix(in srgb,var(--accent) 12%,transparent)}
.wk-results .c{color:var(--muted);font-size:13px;margin-left:6px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.crumbs{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 16px;margin-top:18px;font-size:14px;color:var(--muted)}
.crumbs nav{display:block;margin:0}
.crumbs ol{list-style:none;margin:0;padding:0}.crumbs li{display:inline}
.crumbs li+li::before{content:"›";margin:0 7px;color:var(--muted)}
.crumbs a{color:var(--muted);text-decoration:none}.crumbs a:hover{color:var(--link)}
.crumbs .tools{display:flex;gap:14px;font-size:13px}
.crumbs .tools a{color:var(--muted);text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:3px}
.wiki h1{margin:10px 0 14px}
.wiki .lead{font-size:19px;line-height:1.55;margin:0 0 24px}
.wiki .lead b{font-weight:600}
.wiki a.missing,.missing{color:inherit;text-decoration:underline dotted;text-decoration-color:var(--muted);text-underline-offset:3px;cursor:help}
/* info box */
.infobox{float:right;width:288px;margin:4px 0 24px 32px;border:1px solid var(--line);border-top:3px solid var(--accent);border-radius:12px;background:var(--card);font-size:14px;overflow:hidden}
.infobox .ib-title{font-weight:600;font-size:15px;padding:12px 16px 4px}
.infobox figure{margin:0;padding:6px 16px 12px;border-bottom:1px solid var(--line)}
.infobox figure svg{display:block;width:100%;max-width:300px;height:auto;margin:0 auto}
.infobox figcaption{font-size:12px;color:var(--muted);line-height:1.45;margin-top:6px}
.infobox dl{margin:0;padding:4px 16px 10px;display:grid;grid-template-columns:104px 1fr}
.infobox dt,.infobox dd{padding:8px 0;border-bottom:1px solid var(--line);line-height:1.45}
.infobox dt{color:var(--muted);padding-right:10px}
.infobox dd{margin:0;min-width:0;overflow-wrap:anywhere}
.infobox dt:last-of-type,.infobox dd:last-of-type{border-bottom:0}
.infobox dd a{color:var(--link)}
.infobox code{font-size:12px}
/* contents: fills the column beside the info box (a new block formatting context), two columns when it fits */
.toc{display:flow-root;border:1px solid var(--line);border-radius:12px;background:var(--card);padding:14px 20px 12px;margin:0 0 8px}
.toc .toc-h{font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:0 0 6px}
.toc ol{margin:0;padding:0;list-style:none;font-size:15px;line-height:1.85;columns:2 190px;column-gap:28px}
.toc li{break-inside:avoid}
.toc a{color:var(--ink);text-decoration:none}.toc a:hover{color:var(--link)}
.toc .n{display:inline-block;width:24px;color:var(--muted);font-variant-numeric:tabular-nums}
/* sections */
.wiki article h2{display:flex;gap:12px;align-items:baseline;padding-bottom:8px;border-bottom:1px solid var(--line);scroll-margin-top:16px}
.wiki article h2 .n{color:var(--accent);font-variant-numeric:tabular-nums;font-weight:600}
.wiki article h2 + p{margin-top:16px}
.wiki article p,.wiki article li{line-height:1.65}
.wiki article li{margin:0 0 8px}
.wiki article h3{scroll-margin-top:16px}
.wiki h2.tail{font-size:20px}
sup.ref{font-size:11px;line-height:0;margin-left:1px;white-space:nowrap}
sup.ref a{text-decoration:none}
.wiki pre{margin:16px 0 20px;max-width:100%}
.wiki pre code{white-space:pre}
.clear{clear:both}
.wk-table{overflow-x:auto;margin:16px 0;max-width:100%}
.wk-table table{display:table;margin:0;width:100%}
.wk-table th,.wk-table td{white-space:normal;vertical-align:top;min-width:96px}
.wk-table code{overflow-wrap:normal;white-space:nowrap}
/* Boxes that scroll sideways (figures, code, tables) show a soft shadow at the edge that has more to see. */
.wk-fig-box,.wiki pre{background:linear-gradient(to right,var(--card) 40%,transparent) left center/32px 100% no-repeat local,linear-gradient(to left,var(--card) 40%,transparent) right center/32px 100% no-repeat local,radial-gradient(farthest-side at 0 50%,color-mix(in srgb,var(--ink) 22%,transparent),transparent) left center/12px 100% no-repeat scroll,radial-gradient(farthest-side at 100% 50%,color-mix(in srgb,var(--ink) 22%,transparent),transparent) right center/12px 100% no-repeat scroll,var(--card)}
.wk-table{background:linear-gradient(to right,var(--bg) 40%,transparent) left center/32px 100% no-repeat local,linear-gradient(to left,var(--bg) 40%,transparent) right center/32px 100% no-repeat local,radial-gradient(farthest-side at 0 50%,color-mix(in srgb,var(--ink) 22%,transparent),transparent) left center/12px 100% no-repeat scroll,radial-gradient(farthest-side at 100% 50%,color-mix(in srgb,var(--ink) 22%,transparent),transparent) right center/12px 100% no-repeat scroll,var(--bg)}
/* figures: drawn with the palette in content/wiki/README.md, so they follow light and dark */
.wk-defs{position:absolute;width:0;height:0;overflow:hidden}
.wk-fig{margin:24px 0 26px}
.wk-fig-box{overflow-x:auto;border:1px solid var(--line);border-radius:12px;padding:18px 16px}
.wk-fig-box:focus-visible{outline:2px solid var(--accent)}
.wk-fig svg{display:block;max-width:100%;height:auto;margin:0 auto}
.wk-fig figcaption{font-size:14px;color:var(--muted);line-height:1.5;margin:8px 2px 0}
.wk-svg{color:var(--ink);font-family:Inter,system-ui,sans-serif;font-size:14px;overflow:visible}
.wk-svg text{fill:var(--ink);font-size:14px}
.wk-svg .fg{fill:var(--ink)}.wk-svg .muted{fill:var(--muted)}.wk-svg .accent{fill:var(--link)}
.wk-svg .fill-soft{fill:var(--card)}.wk-svg .fill-bg{fill:var(--bg)}.wk-svg .fill-ink{fill:var(--ink)}.wk-svg .no-fill{fill:none}
.wk-svg .fill-accent{fill:color-mix(in srgb,var(--accent) 20%,transparent)}
.wk-svg .stroke{stroke:color-mix(in srgb,var(--muted) 60%,transparent);stroke-width:1.5}
.wk-svg .stroke-strong{stroke:var(--ink);stroke-width:1.5}
.wk-svg .stroke-accent{stroke:var(--accent);stroke-width:2}
.wk-svg .box{fill:var(--card);stroke:color-mix(in srgb,var(--muted) 60%,transparent);stroke-width:1.5}
.wk-svg .box-accent{fill:color-mix(in srgb,var(--accent) 20%,transparent);stroke:var(--accent);stroke-width:2}
.wk-svg .line,.wk-svg .arrow,.wk-svg .arrow-both{fill:none;stroke:var(--muted);stroke-width:1.5}
.wk-svg .arrow{marker-end:url(#wk-arrow)}
.wk-svg .arrow-both{marker-start:url(#wk-arrow);marker-end:url(#wk-arrow)}
.wk-svg .arrow-accent{fill:none;stroke:var(--accent);stroke-width:2;marker-end:url(#wk-arrow-accent)}
.wk-svg .dashed{stroke-dasharray:4 3}
.wk-svg text.t,.wk-svg .t{fill:var(--ink);font-size:14px}
.wk-svg text.t-sm,.wk-svg .t-sm{fill:var(--muted);font-size:12px}
.wk-svg .t-b{font-weight:600}
.wk-svg .t-code{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:13px}
.wk-svg .t-mid{text-anchor:middle}.wk-svg .t-end{text-anchor:end}
.wk-svg text.accent{fill:var(--link)}.wk-svg text.muted{fill:var(--muted)}
.wk-mk{fill:var(--muted)}.wk-mk-accent{fill:var(--accent)}
/* tail sections */
.related{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;list-style:none;padding:0;margin:14px 0 0}
.related li{margin:0!important;border:1px solid var(--line);border-radius:10px;background:var(--card);padding:12px 14px}
.related a{font-weight:600;text-decoration:none;font-size:16px}
.related span{display:block;color:var(--muted);font-size:14px;line-height:1.45;margin-top:2px}
.related .missing-card{border-style:dashed;background:transparent}
.related .missing-card b{font-weight:600;font-size:16px}
.links-here{columns:2 220px;column-gap:24px;padding-left:20px;margin:12px 0 0}
.links-here li{font-size:16px!important;margin:0 0 4px!important;break-inside:avoid}
.wk-none{color:var(--muted);font-size:15px}
.sources{padding-left:26px;margin:12px 0 0}
.sources li{font-size:15px!important;overflow-wrap:anywhere}
.sources li:target{background:color-mix(in srgb,var(--accent) 14%,transparent);border-radius:4px}
.sources .host{color:var(--muted);font-size:13px;margin-left:6px}
.sources .acc{color:var(--muted);font-size:13px}
.wk-edit{margin:36px 0 0;color:var(--muted);font-size:14px}
.wk-edit a{color:var(--muted)}
.kitbox.kitline{margin:14px 0 0;padding:14px 0 0;border:0;border-top:1px solid var(--line);border-radius:0;background:none;max-width:none}
.kitbox.kitline p{margin:0;color:var(--muted);font-size:14px}
.kitbox.kitline a.kb-btn{display:inline;background:none;border:0;padding:0;border-radius:0;color:var(--muted);font-weight:400;font-size:inherit;line-height:inherit;text-decoration:underline;flex:none}
/* home and category pages */
.wk-home .lede{margin:0 0 6px}
.wk-count{color:var(--muted);font-size:15px;margin:0}
.wk-sec h2{font-size:22px;letter-spacing:-.02em;margin:40px 0 12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
.wk-cats{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.wk-cat{border:1px solid var(--line);border-radius:12px;background:var(--card);padding:14px 16px}
.wk-cat h3{font-size:16px;margin:0 0 6px}.wk-cat h3 a{color:var(--ink);text-decoration:none}.wk-cat h3 a:hover{color:var(--link)}
.wk-cat h3 span{color:var(--muted);font-weight:400;font-size:14px}
.wk-cat ul{margin:0;padding:0;list-style:none}.wk-cat li{font-size:15px;margin:3px 0}.wk-cat a{color:var(--link);text-decoration:none}
.wk-az-letters{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 8px}
.wk-az-letters a{display:inline-block;min-width:30px;text-align:center;padding:3px 6px;border:1px solid var(--line);border-radius:7px;color:var(--ink);text-decoration:none;font-size:14px;background:var(--card)}
.wk-az-groups{columns:3 200px;column-gap:28px}
.wk-az-group{break-inside:avoid;padding:0 0 10px}
.wk-az h3{font-size:15px;color:var(--muted);margin:6px 0 2px;scroll-margin-top:16px}
.wk-az ul{margin:0;padding:0;list-style:none}.wk-az li{font-size:15.5px;margin:2px 0}
.wk-az a,.wk-recent a{color:var(--link);text-decoration:none}
.wk-recent{list-style:none;padding:0;margin:0}.wk-recent li{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--line);font-size:15.5px}
.wk-recent time{color:var(--muted);font-size:14px;white-space:nowrap}
.wk-list{list-style:none;padding:0;margin:16px 0 0}.wk-list li{padding:16px 0;border-bottom:1px solid var(--line)}
.wk-list a{font-size:19px;font-weight:600;color:var(--ink);text-decoration:none}.wk-list a:hover{color:var(--link)}
.wk-list p{margin:4px 0 0;color:var(--muted)}
@media (max-width:720px){
  .infobox{float:none;width:auto;margin:0 0 24px}
  .infobox dl{grid-template-columns:110px 1fr}
  .wiki .lead{font-size:18px}
  /* long code lines scroll inside the block; the page itself never scrolls sideways */
  .wiki pre{font-size:12.5px;padding:12px 14px;border-radius:10px}
  .wk-fig-box{padding:12px 10px}
}
@media (max-width:480px){.wsearch{flex:1 1 auto}.wbar .wname{display:none}.crumbs .tools{width:100%}}`;

// ---------------------------------------------------------------- pages

const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;
const crumbsLd = (trail) =>
  ld({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: trail.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });

/** Languages that have an entry with this slug (their own files, not WIKI_DIR fixtures for other languages). */
function langsWith(root, slug) {
  return Object.keys(WIKI_LANGS).filter((l) => existsSync(join(wikiDir(root, l), `${slug}.md`)));
}
/** hreflang pairs for an entry that exists in more than one language ("" when only one). */
export function alternates({ root, SITE, slug }) {
  const have = langsWith(root, slug);
  if (have.length < 2) return "";
  return (
    have.map((l) => `<link rel="alternate" hreflang="${WIKI_LANGS[l].htmlLang}" href="${SITE}${WIKI_LANGS[l].base}${slug}/">`).join("\n") +
    `\n<link rel="alternate" hreflang="x-default" href="${SITE}${WIKI_LANGS.en.base}${slug}/">\n`
  );
}

const maxDate = (dates) => dates.reduce((a, b) => (b > a ? b : a), "");
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

const SEARCH_ICON = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;

function wikiBar(cfg) {
  const S = cfg.strings;
  return `<div class="wbar">
<a class="wname" href="${cfg.base}">${S.wikiName}</a>
<form class="wsearch" role="search" action="${cfg.base}" method="get">
<label class="sr" for="wq">${S.search}</label>
${SEARCH_ICON}
<input id="wq" name="q" type="search" placeholder="${S.search}" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="wk-r" aria-expanded="false" data-src="${cfg.base}search.json" data-none="${htmlEsc(S.noResults)}">
</form>
</div>
<ul class="wk-results" id="wk-r" role="listbox" aria-label="${S.search}" aria-live="polite"></ul>`;
}

// Client-side search over search.json (fetched on first use). No external script. On the wiki home,
// ?q= (the search form of every wiki page without JavaScript, or a shared link) runs the search at once.
// Keys: Arrow Down/Up move the highlight through the results (wrapping), Escape clears it, Enter opens the
// highlighted result (the first one when none is highlighted). Enter pressed before search.json has arrived
// runs the search when it arrives and then opens its first result, as Enter does once the data is there.
const SEARCH_SCRIPT = `<script>(function(){var q=document.getElementById("wq"),r=document.getElementById("wk-r");if(!q||!r)return;var data=null,busy=0,f=q.form,waiting=[],sel=-1;
function load(cb){if(data)return cb();waiting.push(cb);if(busy)return;busy=1;fetch(q.dataset.src).then(function(x){return x.json()}).then(function(d){data=d;var w=waiting;waiting=[];w.forEach(function(c){c()})}).catch(function(){busy=0;waiting=[]})}
function norm(s){return String(s).toLowerCase()}
function score(e,s){var t=norm(e.t);if(t===s)return 100;if(t.indexOf(s)===0)return 80;for(var i=0;i<e.a.length;i++){var a=norm(e.a[i]);if(a===s)return 90;if(a.indexOf(s)===0)return 70}if(t.indexOf(s)>=0)return 60;if(norm(e.a.join(" ")).indexOf(s)>=0)return 50;if(norm(e.c).indexOf(s)>=0)return 30;if(norm(e.d).indexOf(s)>=0)return 20;return 0}
function opts(){return r.querySelectorAll("li[role=option]")}
function mark(i){var o=opts();sel=i;for(var k=0;k<o.length;k++){o[k].className=k===i?"on":"";o[k].setAttribute("aria-selected",k===i?"true":"false")}if(i>=0&&o[i]){q.setAttribute("aria-activedescendant",o[i].id);if(o[i].scrollIntoView)o[i].scrollIntoView({block:"nearest"})}else q.removeAttribute("aria-activedescendant")}
function clear(){r.textContent="";sel=-1;q.removeAttribute("aria-activedescendant");q.setAttribute("aria-expanded","false")}
function run(go){var s=norm(q.value.trim());clear();if(!s)return;load(function(){if(norm(q.value.trim())!==s)return;clear();var hits=data.map(function(e){return[score(e,s),e]}).filter(function(x){return x[0]>0}).sort(function(a,b){return b[0]-a[0]||a[1].t.localeCompare(b[1].t)}).slice(0,10);
if(!hits.length){var n=document.createElement("li");n.textContent=q.dataset.none;r.append(n);return}
hits.forEach(function(h,i){var e=h[1],li=document.createElement("li"),a=document.createElement("a"),c=document.createElement("span"),p=document.createElement("p");li.id="wk-r"+i;li.setAttribute("role","option");li.setAttribute("aria-selected","false");a.href=f.getAttribute("action")+e.s+"/";a.tabIndex=-1;a.textContent=e.t;c.className="c";c.textContent=e.c;p.textContent=e.d;li.append(a,c,p);r.append(li)});q.setAttribute("aria-expanded","true");if(go)location.href=opts()[0].querySelector("a").href})}
q.addEventListener("input",function(){run()});q.addEventListener("focus",function(){load(function(){})});
q.addEventListener("keydown",function(e){var n=opts().length;if(e.key==="ArrowDown"||e.key==="ArrowUp"){if(!n)return;e.preventDefault();mark(e.key==="ArrowDown"?(sel+1)%n:sel<=0?n-1:sel-1)}else if(e.key==="Escape"&&sel>=0){e.preventDefault();mark(-1)}});
f.addEventListener("submit",function(e){e.preventDefault();var o=opts(),pick=o[sel>=0?sel:0];if(data&&pick)location.href=pick.querySelector("a").href;else run(1)});
try{var p=new URLSearchParams(location.search).get("q");if(p&&location.pathname===f.getAttribute("action")){q.value=p;run()}}catch(e){}})()</script>`;

/**
 * Builds the wiki of one language into OUT. Returns { urls: [{ loc, lastmod }], entries, model }.
 * `page` is build-blog.mjs's page shell; it takes { title, description, url, body, meta, type, lang,
 * mainClass, footerNote, canonical }.
 */
export function buildWikiPages({ page, esc = htmlEsc, SITE, OUT, root, today, lang = "en", dir = wikiDir(root, lang), entries: all = loadWiki(root, { lang, dir, today }), warn = console.warn }) {
  // An entry whose `publish` is after `today` does not exist for this build: no page, no listing, no search
  // row, no sitemap URL, no link target. build-blog.mjs calls this once for today and once per future
  // publish date (into dist/_asof/<date>/), and functions/_middleware.ts serves the right one each day.
  const entries = all.filter((e) => isOpen(e, today));
  const cfg = WIKI_LANGS[lang];
  const S = cfg.strings;
  const model = buildWikiModel(entries, { lang, dir, warn });
  const { bySlug, rendered, backlinks } = model;
  const base = cfg.base;
  const href = (slug) => `${base}${slug}/`;
  const abs = (path) => `${SITE}${path}`;
  const catHref = (name) => `${base}category/${slugify(name)}/`;
  const byTitle = (a, b) => a.title.localeCompare(b.title, cfg.htmlLang);
  const write = (path, html) => {
    const d = join(OUT, ...path.split("/").filter(Boolean));
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "index.html"), html);
  };
  const shell = (o) => page({ lang: cfg.htmlLang, mainClass: "wiki", footerNote: S.rights, ...o });
  const style = `<style>${WIKI_CSS}</style>\n`;
  const urls = [];
  const homeCrumb = [S.home, `${SITE}/`];
  const wikiCrumb = [S.wiki, abs(base)];
  const missingSpan = (text) => `<span class="missing" title="${S.notWritten}">${esc(text)}</span>`;
  // A slug with no entry yet: "json-rpc" -> "JSON-RPC", "http-status-codes" -> "HTTP status codes".
  const ACRONYMS = { api: "API", hmac: "HMAC", http: "HTTP", json: "JSON", jwt: "JWT", llm: "LLM", mcp: "MCP", oauth: "OAuth", rpc: "RPC", sdk: "SDK", sql: "SQL", url: "URL" };
  const missingTitle = (slug) =>
    slug.replace(/\b(json)-(rpc)\b/, "$1\u2011$2").split("-").map((w) => w.split("\u2011").map((p) => ACRONYMS[p] ?? p).join("-")).join(" ").replace(/^./, (c) => c.toUpperCase());

  // Entry pages
  for (const e of entries) {
    const r = rendered.get(e.slug);
    const url = abs(href(e.slug));
    const rel = e.related.filter((s) => s !== e.slug);
    const back = backlinks.get(e.slug).map((s) => bySlug.get(s));
    const tail = [
      ...(rel.length ? [{ id: "related", text: S.relatedEntries }] : []),
      { id: "links-here", text: S.whatLinksHere },
      ...(e.sources.length ? [{ id: "sources", text: S.sources }] : []),
    ];
    const toc = [...r.toc, ...tail];
    const num = (id) => toc.findIndex((t) => t.id === id) + 1;
    const infoFigure = e.figure
      ? renderFigure({ dir, name: e.figure, alt: "", caption: e.figureCaption, mode: "infobox", index: 0, where: e.file, warn })
      : "";
    const relInline = rel.map((s) => (bySlug.has(s) ? `<a href="${href(s)}">${esc(bySlug.get(s).title)}</a>` : missingSpan(missingTitle(s)))).join(", ");
    const info = `<aside class="infobox" aria-label="${esc(e.title)}: summary">
<div class="ib-title">${esc(e.title)}</div>
${infoFigure}<dl>
<dt>${S.category}</dt><dd><a href="${catHref(e.category)}">${esc(e.category)}</a></dd>
<dt>${S.kind}</dt><dd>${S.kinds[e.kind]}</dd>
${e.aliases.length ? `<dt>${S.alsoCalled}</dt><dd>${e.aliases.map((a) => esc(a)).join(", ")}</dd>\n` : ""}${rel.length ? `<dt>${S.related}</dt><dd>${relInline}</dd>\n` : ""}<dt>${S.updated}</dt><dd><time datetime="${changedOn(e)}">${S.fmtLong(changedOn(e))}</time></dd>
</dl>
</aside>`;
    const tocHtml = toc.length >= 3
      ? `<nav class="toc" aria-labelledby="toc-h"><p class="toc-h" id="toc-h">${S.contents}</p><ol>${toc.map((t, i) => `<li><a href="#${t.id}"><span class="n">${i + 1}</span>${esc(t.text)}</a></li>`).join("")}</ol></nav>`
      : "";
    // The lead: the summary, with the term in bold where the summary starts with it.
    const lead = e.summary.toLowerCase().startsWith(e.title.toLowerCase())
      ? `<b>${esc(e.summary.slice(0, e.title.length))}</b>${esc(e.summary.slice(e.title.length))}`
      : esc(e.summary);
    const relCards = rel
      .map((s) => (bySlug.has(s)
        ? `<li><a href="${href(s)}">${esc(bySlug.get(s).title)}</a><span>${esc(bySlug.get(s).summary)}</span></li>`
        : `<li class="missing-card"><b>${esc(missingTitle(s))}</b><span>${S.notWritten}.</span></li>`))
      .join("\n");
    const others = langsWith(root, e.slug).filter((l) => l !== lang);
    const langLinks = others.map((l) => `<a href="${WIKI_LANGS[l].base}${e.slug}/" hreflang="${WIKI_LANGS[l].htmlLang}" lang="${WIKI_LANGS[l].htmlLang}">${OTHER_LANG_LABEL[l] ?? l}</a>`).join("");
    const editHref = `${REPO_EDIT}${cfg.dir}/${e.slug}.md`;
    const body = `${wikiBar(cfg)}
<article>
<div class="crumbs">
<nav aria-label="Breadcrumb"><ol><li><a href="${base}">${S.wiki}</a></li><li><a href="${catHref(e.category)}">${esc(e.category)}</a></li><li aria-current="page">${esc(e.title)}</li></ol></nav>
<div class="tools">${langLinks}<a href="${editHref}" rel="noopener">${S.suggestEdit}</a></div>
</div>
<h1>${esc(e.title)}</h1>
<p class="lead">${lead}</p>
${info}
${tocHtml}
${r.html}
<div class="clear"></div>
${rel.length ? `<h2 id="related" class="tail"><span class="n">${num("related")}</span>${S.relatedEntries}</h2>\n<ul class="related">\n${relCards}\n</ul>` : ""}
<h2 id="links-here" class="tail"><span class="n">${num("links-here")}</span>${S.whatLinksHere}</h2>
${back.length ? `<ul class="links-here">${back.map((x) => `<li><a href="${href(x.slug)}">${esc(x.title)}</a></li>`).join("")}</ul>` : `<p class="wk-none">${S.noBacklinks}</p>`}
${e.sources.length ? `<h2 id="sources" class="tail"><span class="n">${num("sources")}</span>${S.sources}</h2>
<ol class="sources">
${e.sources.map((s, i) => `<li id="src-${i + 1}"><a href="${esc(s.url)}" rel="external noopener">${esc(s.title)}</a> <span class="host">${esc(hostOf(s.url))}</span>${s.read ? ` <span class="acc">· ${S.read} <time datetime="${s.read}">${S.fmtShort(s.read)}</time></span>` : ""}</li>`).join("\n")}
</ol>` : ""}
<p class="wk-edit">${S.editLine(editHref)}</p>
${e.ring === 1 ? `<aside class="kitbox kitline" aria-label="Agentwright Starter"><p>${S.kitLine}</p></aside>` : ""}
</article>
${r.hasFigures ? FIGURE_DEFS : ""}
${SEARCH_SCRIPT}`;
    const term = {
      "@type": "DefinedTerm",
      name: e.title,
      description: e.summary,
      url,
      ...(e.aliases.length ? { alternateName: e.aliases } : {}),
      inDefinedTermSet: { "@type": "DefinedTermSet", name: S.wikiName, url: abs(base) },
    };
    const publisher = { "@type": "Organization", name: "Agentwright", url: SITE, logo: { "@type": "ImageObject", url: `${SITE}/icon-512.png` } };
    const main = e.kind === "code"
      ? {
          "@context": "https://schema.org",
          "@type": "TechArticle",
          headline: e.title,
          description: e.summary,
          url,
          mainEntityOfPage: url,
          ...(e.publish ? { datePublished: e.publish } : {}),
          dateModified: changedOn(e),
          image: `${SITE}/og.png?v=3`,
          inLanguage: cfg.htmlLang,
          about: term,
          author: { "@type": "Organization", name: "Agentwright", url: SITE },
          publisher,
        }
      : { "@context": "https://schema.org", ...term, inLanguage: cfg.htmlLang, dateModified: changedOn(e), mainEntityOfPage: url };
    const meta = `${style}${alternates({ root, SITE, slug: e.slug })}<meta property="article:modified_time" content="${changedOn(e)}T00:00:00Z">
${ld(main)}
${crumbsLd([homeCrumb, wikiCrumb, [e.category, abs(catHref(e.category))], [e.title, url]])}
`;
    const suffix = ` · ${S.wikiName}`;
    const title = e.title.length + suffix.length <= 65 ? e.title + suffix : e.title;
    write(href(e.slug), shell({ title, description: metaDescription(e.summary), url, body, meta, type: "article" }));
    urls.push({ loc: url, lastmod: changedOn(e) });
  }

  // Category pages
  const cats = new Map();
  for (const e of [...entries].sort(byTitle)) {
    const k = slugify(e.category);
    if (!cats.has(k)) cats.set(k, { name: e.category, slug: k, entries: [] });
    else if (cats.get(k).name !== e.category) throw new Error(`${e.file}: category "${e.category}" differs from "${cats.get(k).name}" only in spelling`);
    cats.get(k).entries.push(e);
  }
  const catList = [...cats.values()].sort((a, b) => a.name.localeCompare(b.name, cfg.htmlLang));
  for (const c of catList) {
    const url = abs(catHref(c.name));
    const body = `${wikiBar(cfg)}
<div class="crumbs"><nav aria-label="Breadcrumb"><ol><li><a href="${base}">${S.wiki}</a></li><li aria-current="page">${esc(c.name)}</li></ol></nav></div>
<h1>${esc(S.categoryTitle(c.name))}</h1>
<p class="wk-count">${S.count(c.entries.length)}</p>
<ul class="wk-list">${c.entries.map((e) => `<li><a href="${href(e.slug)}">${esc(e.title)}</a><p>${esc(e.summary)}</p></li>`).join("\n")}</ul>
${SEARCH_SCRIPT}`;
    const meta = `${style}${ld({ "@context": "https://schema.org", "@type": "CollectionPage", name: S.categoryTitle(c.name), url, inLanguage: cfg.htmlLang, isPartOf: { "@type": "DefinedTermSet", name: S.wikiName, url: abs(base) } })}
${crumbsLd([homeCrumb, wikiCrumb, [c.name, url]])}
`;
    write(catHref(c.name), shell({ title: `${S.categoryTitle(c.name)} · ${S.wikiName}`, description: S.categoryDescription(c.name, c.entries.map((e) => e.title)), url, body, meta }));
    urls.push({ loc: url, lastmod: maxDate(c.entries.map(changedOn)) });
  }

  // Search data: title, slug, aliases, summary, category only.
  mkdirSync(join(OUT, ...base.split("/").filter(Boolean)), { recursive: true });
  writeFileSync(join(OUT, ...base.split("/").filter(Boolean), "search.json"), JSON.stringify(entries.map((e) => ({ t: e.title, s: e.slug, a: e.aliases, d: e.summary, c: e.category }))));

  // Home
  const sorted = [...entries].sort(byTitle);
  const letters = new Map();
  for (const e of sorted) {
    const first = e.title.normalize("NFKD")[0]?.toUpperCase() ?? "#";
    const k = /[A-Z]/.test(first) ? first : "#";
    if (!letters.has(k)) letters.set(k, []);
    letters.get(k).push(e);
  }
  const recent = [...entries].sort((a, b) => (changedOn(a) === changedOn(b) ? byTitle(a, b) : changedOn(a) < changedOn(b) ? 1 : -1)).slice(0, 10);
  const link = (e) => `<a href="${href(e.slug)}">${esc(e.title)}</a>`;
  const homeUrl = abs(base);
  const homeBody = `${wikiBar(cfg)}
<div class="wk-home">
<h1>${S.wikiName}</h1>
<p class="lede">${S.lede}</p>
<p class="wk-count">${S.count(entries.length)}${entries.length ? ` in ${catList.length === 1 ? "1 category" : `${catList.length} categories`}` : ""}</p>
${entries.length ? `<section class="wk-sec"><h2>${S.categories}</h2><div class="wk-cats">${catList.map((c) => `<div class="wk-cat"><h3><a href="${catHref(c.name)}">${esc(c.name)}</a> <span>${c.entries.length}</span></h3><ul>${c.entries.map((e) => `<li>${link(e)}</li>`).join("")}</ul></div>`).join("")}</div></section>
<section class="wk-sec wk-az"><h2>${S.az}</h2><nav class="wk-az-letters" aria-label="${S.az}">${[...letters.keys()].map((k) => `<a href="#az-${k === "#" ? "other" : k.toLowerCase()}">${k}</a>`).join("")}</nav><div class="wk-az-groups">${[...letters].map(([k, es]) => `<div class="wk-az-group"><h3 id="az-${k === "#" ? "other" : k.toLowerCase()}">${k}</h3><ul>${es.map((e) => `<li>${link(e)}</li>`).join("")}</ul></div>`).join("")}</div></section>
<section class="wk-sec"><h2>${S.recent}</h2><ol class="wk-recent">${recent.map((e) => `<li>${link(e)} <time datetime="${changedOn(e)}">${S.fmtLong(changedOn(e))}</time></li>`).join("")}</ol></section>` : `<p class="wk-none">${S.empty}</p>`}
</div>
${SEARCH_SCRIPT}`;
  const homeMeta = entries.length
    ? `${style}${ld({ "@context": "https://schema.org", "@type": "DefinedTermSet", name: S.wikiName, description: S.homeDescription, url: homeUrl, inLanguage: cfg.htmlLang, hasDefinedTerm: sorted.map((e) => ({ "@type": "DefinedTerm", name: e.title, url: abs(href(e.slug)) })) })}
${crumbsLd([homeCrumb, [S.wiki, homeUrl]])}
`
    : // An empty wiki exists only so the menu link works: not indexed and not in the sitemap.
      `${style}<meta name="robots" content="noindex">\n`;
  write(base, shell({ title: S.homeTitle, description: S.homeDescription, url: homeUrl, body: homeBody, meta: homeMeta }));
  if (entries.length) urls.unshift({ loc: homeUrl, lastmod: maxDate(entries.map(changedOn)) });

  return { urls, entries, model };
}
