// Wiki entries that are asked for but not written yet, most-wanted first:
//
//   node scripts/wiki-wanted.mjs             (WIKI_DIR=<folder> reads another folder)
//   node scripts/wiki-wanted.mjs --schedule  entries written but not open yet, by publish date
//
// A term is wanted when an entry links to a missing slug with [[slug]] / [[slug|text]] or names it in
// `related`. The count is the number of entries that ask for it. An entry with a future `publish` date
// counts as written (it is not proposed again), and what it links to counts as asked for. "Today" is the
// date in Korea, as for the build (BLOG_TODAY=YYYY-MM-DD overrides it). Only prints; the list is not
// published on the site.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadWiki, buildWikiModel, wikiDir, upcoming } from "./lib/wiki.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = wikiDir(root);
const today = process.env.BLOG_TODAY ?? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const entries = loadWiki(root, { dir });
const n = (k) => `${k} entr${k === 1 ? "y" : "ies"}`;

if (process.argv.includes("--schedule")) {
  const up = upcoming(entries, today);
  if (!up.length) {
    console.log(`No upcoming entries (today ${today}; ${n(entries.length)}, all open).`);
  } else {
    console.log(`${n(up.length)} not open yet (today ${today}; ${entries.length - up.length} open):`);
    const w = Math.max(...up.map((e) => e.slug.length));
    let last = "";
    for (const e of up) {
      const days = Math.round((Date.parse(e.publish) - Date.parse(today)) / 86400000);
      console.log(`${e.publish === last ? " ".repeat(10) : e.publish}  ${`+${days}d`.padStart(5)}  ${e.slug.padEnd(w)}  ${e.title} (${e.category})`);
      last = e.publish;
    }
  }
} else {
  const { wanted } = buildWikiModel(entries, { dir, warn: () => {} });
  const waiting = upcoming(entries, today).length;
  const of = `${n(entries.length)}${waiting ? `, ${waiting} not open yet` : ""}`;
  if (!wanted.length) {
    console.log(`No wanted terms (${of}).`);
  } else {
    const w = Math.max(...wanted.map((x) => x.slug.length));
    console.log(`${wanted.length} wanted term(s) from ${of}:`);
    for (const x of wanted) console.log(`${String(x.count).padStart(3)}  ${x.slug.padEnd(w)}  ← ${x.from.join(", ")}`);
  }
}
