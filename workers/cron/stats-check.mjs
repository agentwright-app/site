// Missing-day check for the visit counter (added in stage 0, 2026-12).
//
// On 2026-12-05 the STATS namespace got no `day:` document at all and nobody noticed for a day.
// The daily 07:00 KST run (22:00 UTC) now reads yesterday's UTC document (`day:<YYYY-MM-DD>`, written
// by functions/api/hit.ts through lib/stats.ts) and reports a problem when it is missing, unreadable
// or holds no visitor. The problem goes into the same "[Agentwright 알림]" mail as the blog and dev.to
// check (index.mjs, run()). One KV read a day, no write.
//
// Binding: STATS, the Pages project's visit-counter namespace, bound to this Worker by
// scripts/deploy-cron-worker.mjs. Without the binding the check is skipped (logged only), so a Worker
// deployed before the binding existed keeps working.

/** The UTC date before `now` (YYYY-MM-DD). At 22:00 UTC that day ended 22 hours ago. */
export const yesterdayUTC = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1)).toISOString().slice(0, 10);

/** Problems (Korean, for the alert mail) with yesterday's counter document; [] when it looks fine. */
export async function checkStatsDay(env, now = new Date()) {
  if (!env.STATS) {
    console.log("stats check: no STATS binding, skipped");
    return [];
  }
  const day = yesterdayUTC(now);
  const raw = await env.STATS.get(`day:${day}`);
  if (raw === null)
    return [`방문 집계: 어제(${day}, UTC) 기록이 없습니다. 방문이 0이었거나 집계(/api/hit)가 멈췄을 수 있습니다. Claude가 확인하겠습니다.`];
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch {
    return [`방문 집계: 어제(${day}, UTC) 기록을 읽을 수 없습니다(JSON 오류).`];
  }
  const uv = Number(doc?.uv) || 0;
  if (uv < 1) return [`방문 집계: 어제(${day}, UTC) 기록은 있지만 방문자가 0명입니다. 집계가 멈췄을 수 있습니다.`];
  console.log(`stats check: ${day} has ${uv} visitor(s)`);
  return [];
}
