// Wiki entries that are asked for but not written yet, most-wanted first:
//
//   node scripts/wiki-wanted.mjs            (WIKI_DIR=<folder> reads another folder)
//
// A term is wanted when an entry links to a missing slug with [[slug]] / [[slug|text]] or names it in
// `related`. The count is the number of entries that ask for it. Only prints; the list is not
// published on the site.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadWiki, buildWikiModel, wikiDir } from "./lib/wiki.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = wikiDir(root);
const entries = loadWiki(root, { dir });
const { wanted } = buildWikiModel(entries, { dir, warn: () => {} });

if (!wanted.length) {
  console.log(`No wanted terms (${entries.length} entr${entries.length === 1 ? "y" : "ies"}).`);
} else {
  const w = Math.max(...wanted.map((x) => x.slug.length));
  console.log(`${wanted.length} wanted term(s) from ${entries.length} entr${entries.length === 1 ? "y" : "ies"}:`);
  for (const x of wanted) console.log(`${String(x.count).padStart(3)}  ${x.slug.padEnd(w)}  ← ${x.from.join(", ")}`);
}
