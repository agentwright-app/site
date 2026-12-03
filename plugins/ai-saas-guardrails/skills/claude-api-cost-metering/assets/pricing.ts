// Per-request cost of a Claude API call, in integer micro-dollars (1 = $0.000001).
//
// Pure module: no database, no network, no dependencies. Copy it into the app and
// keep the price rows in the database (see schema.sql); this file only does arithmetic.
// Runs as-is on Node 22.18+ (type stripping) and in any TypeScript project.

/** Rates are integer micro-dollars per million tokens: $2.50 / MTok = 2_500_000. */
export type TokenRates = {
  input: number;
  output: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
};

/**
 * One immutable row of the price table. A price change is a NEW row with a later
 * effectiveFrom; old rows are never edited, so stored costs stay explainable.
 */
export type PriceRow = TokenRates & {
  id: string; // e.g. "claude-sonnet-5-5@2026-11-01"
  model: string; // the model id the API reports in response.model
  effectiveFrom: string; // ISO timestamp
  /** Higher rates for the WHOLE request when its prompt is over the threshold (e.g. Claude Haiku 5.5). */
  longPrompt?: TokenRates & { thresholdTokens: number };
  /** Server web search, micro-dollars per search (not a token price). */
  webSearchPerRequest?: number;
  source: string; // pricing page URL + the date someone checked it
};

/** What one API response used, normalised from response.usage. */
export type MeteredUsage = {
  inputTokens: number; // uncached input only
  outputTokens: number; // includes thinking tokens
  cacheReadTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
  webSearchRequests: number;
};

/** Pricing modifiers that are not visible in the token counts. */
export type Modifiers = {
  batch?: boolean; // Message Batches API: 50% off token prices
  usOnlyInference?: boolean; // inference_geo "us": 1.1x on all token prices
};

type ApiUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_creation?: {
    ephemeral_5m_input_tokens?: number | null;
    ephemeral_1h_input_tokens?: number | null;
  } | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};

/** Map the API's usage object to MeteredUsage. Accepts the SDK's Usage type. */
export function usageFromApi(u: ApiUsage): MeteredUsage {
  const write = u.cache_creation_input_tokens ?? 0;
  const w5 = u.cache_creation?.ephemeral_5m_input_tokens;
  const w1 = u.cache_creation?.ephemeral_1h_input_tokens;
  // Without the TTL breakdown, every write is a 5-minute write (the default TTL).
  const hasBreakdown = w5 != null || w1 != null;
  return {
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWrite5mTokens: hasBreakdown ? (w5 ?? 0) : write,
    cacheWrite1hTokens: hasBreakdown ? (w1 ?? 0) : 0,
    webSearchRequests: u.server_tool_use?.web_search_requests ?? 0,
  };
}

export type Cost = {
  costMicroUsd: number;
  priceId: string;
  tier: "standard" | "long_prompt";
};

const big = (n: number, what: string): bigint => {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${what} must be a non-negative integer, got ${n}`);
  return BigInt(n);
};

/** Integer division rounded half up. */
const divRound = (n: bigint, d: bigint): bigint => (n + d / 2n) / d;

/**
 * Cost of one API response. All arithmetic is exact integer math; the result is
 * rounded once, at the end, to whole micro-dollars.
 */
export function costMicroUsd(price: PriceRow, u: MeteredUsage, mods: Modifiers = {}): Cost {
  const promptTokens = u.inputTokens + u.cacheReadTokens + u.cacheWrite5mTokens + u.cacheWrite1hTokens;
  const long = price.longPrompt && promptTokens > price.longPrompt.thresholdTokens;
  const r: TokenRates = long ? price.longPrompt! : price;

  // sum(tokens x micro-dollars per million tokens) = micro-dollars x 1e6
  const tokenPart =
    big(u.inputTokens, "inputTokens") * big(r.input, "input rate") +
    big(u.outputTokens, "outputTokens") * big(r.output, "output rate") +
    big(u.cacheReadTokens, "cacheReadTokens") * big(r.cacheRead, "cacheRead rate") +
    big(u.cacheWrite5mTokens, "cacheWrite5mTokens") * big(r.cacheWrite5m, "cacheWrite5m rate") +
    big(u.cacheWrite1hTokens, "cacheWrite1hTokens") * big(r.cacheWrite1h, "cacheWrite1h rate");

  // Multipliers as exact fractions: batch 1/2, US-only inference 11/10. They stack.
  let num = 1n;
  let den = 1_000_000n;
  if (mods.batch) den *= 2n;
  if (mods.usOnlyInference) {
    num *= 11n;
    den *= 10n;
  }
  const tokensMicroUsd = divRound(tokenPart * num, den);

  if (u.webSearchRequests > 0 && price.webSearchPerRequest == null) {
    throw new Error(`Price row ${price.id} has no web search price, but the response used web search`);
  }
  const searchMicroUsd = big(u.webSearchRequests, "webSearchRequests") * BigInt(price.webSearchPerRequest ?? 0);

  const total = tokensMicroUsd + searchMicroUsd;
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("cost overflow");
  return { costMicroUsd: Number(total), priceId: price.id, tier: long ? "long_prompt" : "standard" };
}

/** Pick the row in effect at `at` for `model`. Throw rather than meter a request as free. */
export function priceAt(rows: PriceRow[], model: string, at: Date): PriceRow {
  let best: PriceRow | undefined;
  for (const row of rows) {
    if (row.model !== model || Date.parse(row.effectiveFrom) > at.getTime()) continue;
    if (!best || Date.parse(row.effectiveFrom) > Date.parse(best.effectiveFrom)) best = row;
  }
  if (!best) throw new Error(`No price row for ${model} at ${at.toISOString()}`);
  return best;
}

/** Worst case for one request before it is sent: nothing cached, all of max_tokens used. */
export function worstCaseMicroUsd(price: PriceRow, inputTokens: number, maxTokens: number, mods: Modifiers = {}): number {
  // Use the long-prompt rates when the prompt alone is over the threshold.
  return costMicroUsd(
    price,
    { inputTokens, outputTokens: maxTokens, cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, webSearchRequests: 0 },
    mods,
  ).costMicroUsd;
}

export const usdPerMtok = (usd: number): number => Math.round(usd * 1_000_000);
export const formatUsd = (microUsd: number, digits = 4): string => `$${(microUsd / 1e6).toFixed(digits)}`;
