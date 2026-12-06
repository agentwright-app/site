// The text that `node scripts/stats.mjs` prints, from counters already read out of KV.
// Kept apart from the KV reads so tests/stats-counter.test.mjs can feed it a made-up day.
//
// Input: the totals over all days (uv by day, pv/ref/utm/ev/net by key, writes by day) and `days`,
// the `day:<date>` documents themselves ([date, doc] pairs) for the sections that only exist there:
// landing page × referrer (`land`), new visitors per UTC hour (`hr`), kit_click and price_seen.

// Days whose numbers are known to be wrong. Take these into account in any report.
export const NOTES = {
  "2026-11-13": "one crawler loaded the whole site in a minute (08:07 UTC): about 45 of the visitors, 100 of the page views and 45 of the google.com referrals that day are not people",
};

/** A day's new visitors are flagged when one UTC hour holds more than this share of them... */
export const BURST_SHARE = 0.5;
/** ...and the day has at least this many new visitors (one visitor in one hour is not a burst). */
export const BURST_MIN = 5;

const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const sorted = (o) => Object.entries(o).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
const pad = (n) => String(n).padStart(5);
const add = (totals, from) => {
  for (const [k, n] of Object.entries(from ?? {})) totals[k] = (totals[k] ?? 0) + (Number(n) || 0);
};

/** Days on which one UTC hour holds most of the new visitors: [{ day, hour, n, of }]. */
export function bursts(days) {
  const out = [];
  for (const [day, doc] of days) {
    if (!Array.isArray(doc.hr) || doc.hr.length !== 24) continue;
    const of = doc.hr.reduce((a, b) => a + (Number(b) || 0), 0);
    const n = Math.max(...doc.hr.map((x) => Number(x) || 0));
    if (of >= BURST_MIN && n / of > BURST_SHARE) out.push({ day, hour: doc.hr.findIndex((x) => Number(x) === n), n, of });
  }
  return out;
}

export function formatReport({ since, uv = {}, pv = {}, ref = {}, utm = {}, ev = {}, net = {}, writes = {}, days = [] }) {
  const L = [];
  const log = (s = "") => L.push(s);
  log(`Since ${since}: ${total(uv)} visitors (unique per day), ${total(pv)} page views`);
  log("\nVisitors by day:");
  for (const [d, n] of Object.entries(uv).sort()) log(`  ${d}  ${n}${d in writes ? `   (counter writes ${writes[d]} of 400)` : ""}${NOTES[d] ? `   NOTE: ${NOTES[d]}` : ""}`);
  log("\nTop pages:");
  for (const [p, n] of sorted(pv).slice(0, 15)) log(`${pad(n)}  ${p}`);
  log("\nWhere new visitors came from:");
  for (const [h, n] of sorted(ref).slice(0, 15)) log(`${pad(n)}  ${h}`);
  if (Object.keys(utm).length) {
    log("\nNew visitors by utm_source:");
    for (const [h, n] of sorted(utm).slice(0, 15)) log(`${pad(n)}  ${h}`);
  }
  log("\nClicks (buy_click = opened the checkout, preview_click = opened the code preview, kit_click = from another page to / or /#pricing or a kit-box button, price_seen = the pricing block on / came into view):");
  if (!Object.keys(ev).length) log("      0");
  for (const [h, n] of sorted(ev).slice(0, 20)) log(`${pad(n)}  ${h}`);
  if (Object.keys(net).length) {
    log("\nNew visitors by network operator (many from one unfamiliar network in a day = probably a crawler):");
    for (const [h, n] of sorted(net).slice(0, 15)) log(`${pad(n)}  ${h}`);
  }

  // ---- Sections that exist only in day documents written since stage 0 (they carry `hr`). ----
  const fresh = days.filter(([, doc]) => Array.isArray(doc.hr) && doc.hr.length === 24);
  if (!fresh.length) {
    log("\nLanding pages, hours, kit_click and price_seen: no day with these counters yet (they start with the stage 0 deploy).");
    return L.join("\n");
  }
  const first = fresh.map(([d]) => d).sort()[0];
  const land = {};
  const hr = new Array(24).fill(0);
  const kit = {};
  let seen = 0;
  let home = 0;
  for (const [, doc] of fresh) {
    add(land, doc.land);
    doc.hr.forEach((n, h) => (hr[h] += Number(n) || 0));
    for (const [k, n] of Object.entries(doc.ev ?? {})) {
      if (k.startsWith("kit_click:")) kit[k.slice(10)] = (kit[k.slice(10)] ?? 0) + (Number(n) || 0);
      if (k === "price_seen:/") seen += Number(n) || 0;
    }
    home += Number(doc.pv?.["/"]) || 0;
  }

  log(`\nLanding page ← referring site, new visitors (${fresh.length} day(s) since ${first}):`);
  if (!Object.keys(land).length) log("      0");
  for (const [k, n] of sorted(land).slice(0, 20)) {
    const i = k.lastIndexOf("|");
    log(i < 0 ? `${pad(n)}  ${k}` : `${pad(n)}  ${k.slice(0, i)}  ← ${k.slice(i + 1)}`);
  }

  const top = Math.max(1, ...hr);
  log(`\nNew visitors per UTC hour (KST = UTC+9), ${fresh.length} day(s) since ${first}:`);
  for (let h = 0; h < 24; h++) log(`  ${String(h).padStart(2, "0")}h ${String(hr[h]).padStart(4)}  ${"#".repeat(Math.round((hr[h] / top) * 40))}`);
  for (const b of bursts(fresh))
    log(`  NOTE: ${b.day}: ${b.n} of ${b.of} new visitors arrived in one hour (${String(b.hour).padStart(2, "0")}:00 UTC). Check land and net for that day before counting them as people.`);

  log("\nkit_click by page (a click from that page to / or /#pricing, or on a kit-box button):");
  if (!Object.keys(kit).length) log("      0");
  for (const [p, n] of sorted(kit).slice(0, 20)) log(`${pad(n)}  ${p}`);

  log(`\nprice_seen vs views of /: ${seen} of ${home} views of / scrolled the pricing block into view${home ? ` (${Math.round((seen / home) * 100)}%)` : ""}.`);
  return L.join("\n");
}
