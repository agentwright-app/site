// npm test   (no network, no secrets)
import { test } from "node:test";
import assert from "node:assert/strict";
import { noteProblems } from "../workers/cron/alerts.mjs";

test("cron: hourly X/Bluesky problems go to KV alert:<KST date>, not to mail", async () => {
  const kv = new Map();
  const env = { STATE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) }, RESEND_API_KEY: "x" };
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => (fetched++, new Response("{}"));
  try {
    const now = new Date("2026-12-06T14:07:00Z"); // 23:07 KST
    await noteProblems(env, "x", ["one"], now);
    await noteProblems(env, "bsky", ["two"], now);
    await noteProblems(env, "x", [], now);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(fetched, 0);
  const list = JSON.parse(kv.get("alert:2026-12-06"));
  assert.deepEqual(list.map((e) => [e.source, e.text]), [["x", "one"], ["bsky", "two"]]);
});
