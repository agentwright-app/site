// npm test   (no network, no secrets)
// The daily 07:00 KST cron run checks that yesterday's (UTC) visit-counter document exists (workers/cron/stats-check.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkStatsDay, yesterdayUTC } from "../workers/cron/stats-check.mjs";

const RUN = new Date("2026-12-06T22:00:00Z"); // the 07:00 KST run on 12-07 → checks day:2026-12-05
const kvWith = (data) => {
  const reads = [];
  return { reads, STATS: { get: async (k) => (reads.push(k), data[k] ?? null), put: async () => { throw new Error("must not write"); } } };
};

test("cron stats check: yesterday is the UTC day before the run", () => {
  assert.equal(yesterdayUTC(RUN), "2026-12-05");
  assert.equal(yesterdayUTC(new Date("2027-01-01T22:00:00Z")), "2026-12-31");
  assert.equal(yesterdayUTC(new Date("2026-03-01T22:00:00Z")), "2026-02-28");
});

test("cron stats check: a missing, unreadable or empty document is a problem; a day with visitors is not", async () => {
  const missing = kvWith({});
  const p1 = await checkStatsDay(missing, RUN);
  assert.equal(p1.length, 1);
  assert.match(p1[0], /2026-12-05.*기록이 없습니다/);
  assert.deepEqual(missing.reads, ["day:2026-12-05"], "one read, of the right key");
  assert.match((await checkStatsDay(kvWith({ "day:2026-12-05": "{oops" }), RUN))[0], /읽을 수 없습니다/);
  assert.match((await checkStatsDay(kvWith({ "day:2026-12-05": JSON.stringify({ w: 0, uv: 0 }) }), RUN))[0], /0명/);
  assert.deepEqual(await checkStatsDay(kvWith({ "day:2026-12-05": JSON.stringify({ w: 12, uv: 5 }) }), RUN), []);
});

test("cron stats check: skipped without the STATS binding (a Worker deployed before it keeps working)", async () => {
  assert.deepEqual(await checkStatsDay({}, RUN), []);
});

test("cron: the daily run mails stats problems, and the deploy script binds STATS and uploads the module", () => {
  const index = readFileSync(new URL("../workers/cron/index.mjs", import.meta.url), "utf8");
  const run = index.slice(index.indexOf("async function run(env)"), index.indexOf("// ---------- X"));
  assert.match(run, /checkStatsDay\(env\)/);
  assert.match(run, /if \(problems\.length\) await alert\(env, today, problems\)/);
  const deploy = readFileSync(new URL("../scripts/deploy-cron-worker.mjs", import.meta.url), "utf8");
  assert.match(deploy, /"stats-check\.mjs": readFileSync/);
  assert.match(deploy, /name: "STATS", namespace_id: STATS_KV/);
  const statsId = readFileSync(new URL("../scripts/stats.mjs", import.meta.url), "utf8").match(/STATS_KV_ID \?\? "([0-9a-f]{32})"/)[1];
  assert.match(deploy, new RegExp(`STATS_KV = "${statsId}"`), "the Worker reads the namespace stats.mjs reads");
});
