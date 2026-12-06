// Hourly X/Bluesky problems send NO mail since 2026-12-06 (형 chose this: they need no action from
// him, only a fix by Claude). They go to KV STATE under `alert:<KST date>` (a JSON list of
// { at, source, text }, kept 30 days); the 15:53 KST mail-check run reads them (x-growth README, Bluesky replies step 4b) and reports in the
// project chat. The daily 07:00 blog/dev.to check still mails (index.mjs, alert()).
const todayKST = (now) => now.toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });

export async function noteProblems(env, source, problems, now = new Date()) {
  for (const p of problems) console.log(`${source} problem: ${p}`);
  if (!env.STATE || !problems.length) return;
  const key = `alert:${todayKST(now)}`;
  let list = [];
  try {
    list = JSON.parse((await env.STATE.get(key)) ?? "[]");
  } catch {}
  for (const text of problems) list.push({ at: now.toISOString(), source, text });
  await env.STATE.put(key, JSON.stringify(list), { expirationTtl: 30 * 86400 });
}
