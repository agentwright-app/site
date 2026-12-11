// The wiki search box script (scripts/lib/wiki.mjs SEARCH_SCRIPT), taken from a built page and run against a
// minimal stand-in for the DOM: arrow keys move the highlight, Enter opens the highlighted result, and Enter
// pressed before search.json has arrived runs the search when it arrives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const out = mkdtempSync(join(tmpdir(), "aw-wiki-search-"));
process.on("exit", () => rmSync(out, { recursive: true, force: true }));
execFileSync("node", ["scripts/build-blog.mjs"], { cwd: root, env: { ...process.env, BLOG_OUT: out, WIKI_DIR: join(root, "tests/fixtures/wiki"), BLOG_PREVIEW: "" }, stdio: "pipe" });
const html = readFileSync(join(out, "wiki/tokens/index.html"), "utf8");
const script = html.match(/<script>(\(function\(\)\{var q=document\.getElementById\("wq"\)[\s\S]*?)<\/script>/)[1];
const data = JSON.parse(readFileSync(join(out, "wiki/search.json"), "utf8"));

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attrs: {}, listeners: {}, dataset: {}, text: "", className: "", id: "" }); }
  append(...c) { for (const x of c) this.children.push(x); }
  set textContent(v) { this.children = []; this.text = v; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(""); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  fire(t, ev = {}) { ev.preventDefault = () => { ev.prevented = true; }; for (const f of this.listeners[t] ?? []) f(ev); return ev; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(sel) {
    if (sel === "li[role=option]") return this.all().filter((e) => e.tagName === "LI" && e.attrs.role === "option");
    if (sel === "a") return this.all().filter((e) => e.tagName === "A");
    throw new Error(`selector ${sel} not supported`);
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}

/** Runs the script on a page with the search box; search.json arrives when `arrive()` is called. */
function page(path = "/wiki/tokens/") {
  const form = new El("form");
  form.setAttribute("action", "/wiki/");
  const q = new El("input");
  q.form = form;
  q.value = "";
  q.dataset = { src: "/wiki/search.json", none: "No entry matches." };
  const r = new El("ul");
  const location = { href: path, pathname: path, search: "" };
  let arrive;
  const fetched = new Promise((res) => { arrive = () => res({ json: () => data }); });
  let fetches = 0;
  const document = { getElementById: (id) => ({ wq: q, "wk-r": r })[id] ?? null, createElement: (t) => new El(t) };
  new Function("document", "location", "fetch", "URLSearchParams", script)(document, location, () => { fetches++; return fetched; }, URLSearchParams);
  const tick = () => new Promise((res) => setTimeout(res, 0));
  return {
    q, r, location, arrive: async () => { arrive(); await tick(); }, fetches: () => fetches,
    type: (v) => { q.value = v; q.fire("input"); },
    key: (key) => q.fire("keydown", { key }),
    enter: () => form.fire("submit"),
    titles: () => r.querySelectorAll("a").map((a) => a.textContent),
    on: () => r.querySelectorAll("li[role=option]").findIndex((li) => li.className === "on"),
  };
}

test("arrow keys move the highlight through the results and wrap; Enter opens the highlighted one", async () => {
  const p = page();
  p.q.fire("focus");
  await p.arrive();
  p.type("prompt");
  assert.ok(p.titles().length >= 2, p.titles().join());
  assert.equal(p.on(), -1);
  assert.ok(p.key("ArrowDown").prevented, "the caret does not move");
  assert.equal(p.on(), 0);
  assert.equal(p.q.getAttribute("aria-activedescendant"), "wk-r0");
  assert.equal(p.r.querySelectorAll("li[role=option]")[0].getAttribute("aria-selected"), "true");
  p.key("ArrowDown");
  assert.equal(p.on(), 1);
  p.key("ArrowUp");
  p.key("ArrowUp");
  assert.equal(p.on(), p.titles().length - 1, "wraps to the last result");
  p.key("ArrowDown");
  assert.equal(p.on(), 0, "and back to the first");
  p.key("ArrowDown");
  const second = p.r.querySelectorAll("a")[1].href;
  assert.ok(p.enter().prevented);
  assert.equal(p.location.href, second);
  // Typing again clears the highlight; Escape clears it too.
  p.type("prompt c");
  assert.equal(p.on(), -1);
  p.key("ArrowDown");
  p.key("Escape");
  assert.equal(p.on(), -1);
  assert.equal(p.q.getAttribute("aria-activedescendant"), null);
});

test("Enter without a highlight opens the first result", async () => {
  const p = page();
  p.q.fire("focus");
  await p.arrive();
  p.type("tokens");
  p.enter();
  assert.equal(p.location.href, "/wiki/tokens/");
});

test("Enter pressed before search.json has arrived runs the search when it arrives", async () => {
  const p = page();
  p.type("system prompt");
  p.enter();
  assert.equal(p.location.href, "/wiki/tokens/", "nothing happens before the data is there");
  assert.equal(p.fetches(), 1, "one request");
  await p.arrive();
  assert.deepEqual(p.titles()[0], "System prompt");
  assert.equal(p.location.href, "/wiki/system-prompt/");
});

test("no match: the message, no navigation; arrow keys do nothing", async () => {
  const p = page();
  p.type("zzzz");
  p.enter();
  await p.arrive();
  assert.equal(p.r.textContent, "No entry matches.");
  assert.equal(p.location.href, "/wiki/tokens/");
  assert.ok(!p.key("ArrowDown").prevented);
});
