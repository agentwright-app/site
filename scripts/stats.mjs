// Prints site traffic from the STATS KV namespace (filled by functions/api/hit.ts).
// Usage: node scripts/stats.mjs [since YYYY-MM-DD]   (needs CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
import { formatReport } from "./lib/stats-report.mjs";

const NS = process.env.STATS_KV_ID ?? "3ccc8a8bd1be4b8f90186b90c8a4614b";
const since = process.argv[2] ?? "2000-01-01";
const base = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/storage/kv/namespaces/${NS}`;
const headers = { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` };

async function keys(prefix) {
  const out = [];
  let cursor = "";
  do {
    const r = await (await fetch(`${base}/keys?prefix=${encodeURIComponent(prefix)}&limit=1000${cursor ? `&cursor=${cursor}` : ""}`, { headers })).json();
    if (!r.success) throw new Error(JSON.stringify(r.errors));
    out.push(...r.result.map((k) => k.name));
    cursor = r.result_info?.cursor ?? "";
  } while (cursor);
  return out;
}
async function value(key) {
  return Number(await (await fetch(`${base}/values/${encodeURIComponent(key)}`, { headers })).text()) || 0;
}
async function sum(prefix, group) {
  const totals = {};
  for (const k of await keys(prefix)) {
    const day = k.split(":")[1];
    if (day < since) continue;
    const g = group(k);
    totals[g] = (totals[g] ?? 0) + (await value(k));
  }
  return totals;
}
const uv = await sum("uv:", (k) => k.split(":")[1]);
const pv = await sum("pv:", (k) => k.split(":").slice(2).join(":"));
const ref = await sum("ref:", (k) => k.split(":").slice(2).join(":"));
const utm = await sum("utm:", (k) => k.split(":").slice(2).join(":"));
// ev:<day>:<event>:<path> → "<event>  <path>"
const ev = await sum("ev:", (k) => { const [, , e, ...p] = k.split(":"); return `${e}  ${p.join(":")}`; });
// Since the one-document-a-day counter (lib/stats.ts): day:<day> holds all of the above, plus the
// network operators of new visitors and the number of KV writes the counter used that day; since stage 0
// (2026-12) also landing page × referrer, new visitors per UTC hour, kit_click and price_seen.
const net = {};
const writes = {};
const days = [];
const add = (totals, from, name = (k) => k) => { for (const [k, n] of Object.entries(from ?? {})) totals[name(k)] = (totals[name(k)] ?? 0) + (Number(n) || 0); };
for (const k of await keys("day:")) {
  const day = k.split(":")[1];
  if (day < since) continue;
  let doc = {};
  try { doc = JSON.parse(await (await fetch(`${base}/values/${encodeURIComponent(k)}`, { headers })).text()); } catch {}
  uv[day] = (uv[day] ?? 0) + (Number(doc.uv) || 0);
  writes[day] = Number(doc.w) || 0;
  days.push([day, doc]);
  add(pv, doc.pv); add(ref, doc.ref); add(utm, doc.utm); add(net, doc.net);
  add(ev, doc.ev, (key) => { const i = key.indexOf(":"); return `${key.slice(0, i)}  ${key.slice(i + 1)}`; });
}
console.log(formatReport({ since, uv, pv, ref, utm, ev, net, writes, days }));
