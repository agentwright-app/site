// Arithmetic tests for pricing.ts. Run with: node --test pricing.test.ts (Node 22.18+),
// or port the cases to the project's test runner. Rates below are the 2026-12-03 snapshot
// from references/prices.md; the expected values are worked out by hand in the comments.
import { test } from "node:test";
import assert from "node:assert/strict";
import { costMicroUsd, priceAt, usageFromApi, usdPerMtok, worstCaseMicroUsd, type PriceRow } from "./pricing.ts";

const src = "platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-03";
const sonnet: PriceRow = {
  id: "claude-sonnet-5-5@2026-12-03", model: "claude-sonnet-5-5", effectiveFrom: "2026-12-03T00:00:00Z",
  input: usdPerMtok(2), output: usdPerMtok(10), cacheWrite5m: usdPerMtok(2.5), cacheWrite1h: usdPerMtok(4),
  cacheRead: usdPerMtok(0.1), webSearchPerRequest: 10_000, source: src,
};
const haiku: PriceRow = {
  id: "claude-haiku-5-5@2026-12-03", model: "claude-haiku-5-5", effectiveFrom: "2026-12-03T00:00:00Z",
  input: usdPerMtok(0.1), output: usdPerMtok(0.5), cacheWrite5m: usdPerMtok(0.125), cacheWrite1h: usdPerMtok(0.2),
  cacheRead: usdPerMtok(0.01), source: src,
  longPrompt: { thresholdTokens: 100_000, input: usdPerMtok(0.5), output: usdPerMtok(2.5),
    cacheWrite5m: usdPerMtok(0.625), cacheWrite1h: usdPerMtok(1), cacheRead: usdPerMtok(0.05) },
};
const zero = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, webSearchRequests: 0 };

test("cache-heavy Sonnet request: 3,000 in + 8,000 cache read + 600 out = $0.0128", () => {
  // 3000*2 + 8000*0.10 + 600*10 = 12,800 $/M -> $0.0128 = 12,800 micro-dollars
  const c = costMicroUsd(sonnet, { ...zero, inputTokens: 3000, cacheReadTokens: 8000, outputTokens: 600 });
  assert.equal(c.costMicroUsd, 12_800);
  assert.equal(c.priceId, sonnet.id);
});

test("usageFromApi splits cache writes by TTL", () => {
  const u = usageFromApi({
    input_tokens: 50, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 3000,
    cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 },
  });
  assert.equal(u.cacheWrite5mTokens, 1000);
  assert.equal(u.cacheWrite1hTokens, 2000);
  // 50*2 + 10*10 + 1000*2.5 + 2000*4 = 100 + 100 + 2500 + 8000 = 10,700 micro-dollars
  assert.equal(costMicroUsd(sonnet, u).costMicroUsd, 10_700);
});

test("usageFromApi without a TTL breakdown treats writes as 5-minute writes", () => {
  const u = usageFromApi({ input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 400 });
  assert.deepEqual([u.cacheWrite5mTokens, u.cacheWrite1hTokens, u.cacheReadTokens], [400, 0, 0]);
});

test("Haiku long-prompt tier: exactly 100,000 prompt tokens is standard, one more is long", () => {
  const at = costMicroUsd(haiku, { ...zero, inputTokens: 40_000, cacheReadTokens: 60_000, outputTokens: 1000 });
  // 40000*0.10 + 60000*0.01 + 1000*0.50 = 4000 + 600 + 500 = 5,100
  assert.equal(at.tier, "standard");
  assert.equal(at.costMicroUsd, 5_100);
  const over = costMicroUsd(haiku, { ...zero, inputTokens: 40_001, cacheReadTokens: 60_000, outputTokens: 1000 });
  // 40001*0.50 + 60000*0.05 + 1000*2.50 = 20000.5 + 3000 + 2500 = 25,500.5 -> rounds half up to 25,501
  assert.equal(over.tier, "long_prompt");
  assert.equal(over.costMicroUsd, 25_501);
});

test("cache writes count toward the long-prompt threshold", () => {
  const c = costMicroUsd(haiku, { ...zero, inputTokens: 10, cacheWrite1hTokens: 100_000 });
  assert.equal(c.tier, "long_prompt");
});

test("Batch API halves token cost; US-only inference is 1.1x; they stack", () => {
  const u = { ...zero, inputTokens: 10_000, outputTokens: 1_000 }; // 20,000 + 10,000 = 30,000
  assert.equal(costMicroUsd(sonnet, u).costMicroUsd, 30_000);
  assert.equal(costMicroUsd(sonnet, u, { batch: true }).costMicroUsd, 15_000);
  assert.equal(costMicroUsd(sonnet, u, { usOnlyInference: true }).costMicroUsd, 33_000);
  assert.equal(costMicroUsd(sonnet, u, { batch: true, usOnlyInference: true }).costMicroUsd, 16_500);
});

test("web search is a per-request fee, not discounted with tokens", () => {
  const c = costMicroUsd(sonnet, { ...zero, webSearchRequests: 3 }, { batch: true });
  assert.equal(c.costMicroUsd, 30_000); // 3 x $0.01
  assert.throws(() => costMicroUsd(haiku, { ...zero, webSearchRequests: 1 }), /no web search price/);
});

test("sub-micro-dollar requests round, they are not truncated to zero", () => {
  // 30 cache-read tokens on Haiku = 0.3 micro-dollars -> 0; 60 = 0.6 -> 1
  assert.equal(costMicroUsd(haiku, { ...zero, cacheReadTokens: 30 }).costMicroUsd, 0);
  assert.equal(costMicroUsd(haiku, { ...zero, cacheReadTokens: 60 }).costMicroUsd, 1);
});

test("priceAt picks the row in effect and refuses unknown models", () => {
  const newer = { ...sonnet, id: "claude-sonnet-5-5@2027-01-15", effectiveFrom: "2027-01-15T00:00:00Z", input: usdPerMtok(1.5) };
  const rows = [sonnet, newer, haiku];
  assert.equal(priceAt(rows, "claude-sonnet-5-5", new Date("2026-12-31T00:00:00Z")).id, sonnet.id);
  assert.equal(priceAt(rows, "claude-sonnet-5-5", new Date("2027-02-01T00:00:00Z")).id, newer.id);
  assert.throws(() => priceAt(rows, "claude-opus-5-5", new Date()), /No price row/);
});

test("worst case assumes no cache and full max_tokens", () => {
  // 12,000 input * 2 + 4,096 output * 10 = 24,000 + 40,960 = 64,960 micro-dollars
  assert.equal(worstCaseMicroUsd(sonnet, 12_000, 4_096), 64_960);
});

test("rejects negative or fractional token counts", () => {
  assert.throws(() => costMicroUsd(sonnet, { ...zero, inputTokens: -1 }));
  assert.throws(() => costMicroUsd(sonnet, { ...zero, outputTokens: 1.5 }));
});
