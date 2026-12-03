---
name: claude-api-cost-metering
description: Implement or review per-user cost metering for an app that calls the Claude (Anthropic) API - recording what each user's requests cost in dollars, plan caps and spend limits, usage pages, and price tables. Covers the usage fields (input, output, cache reads, 5-minute and 1-hour cache writes, web search), integer micro-dollar costs, versioned price rows with a price id on every usage row, long-prompt, Batch API and US-only pricing, idempotent recording, and caps checked atomically before each model turn. Use this whenever someone builds billing, credits, quotas, usage limits, a free tier, a usage dashboard or cost tracking on top of the Claude API or the Anthropic SDK, or asks why their computed Claude costs do not match the invoice, even if they do not say "metering".
license: MIT (see LICENSE in this folder)
metadata:
  version: "1.0.0"
  prices-checked: "2026-12-03"
---

# Claude API cost metering

Goal: every billed Claude API response becomes one usage row with the raw token counts, the cost
in integer micro-dollars, and the id of the price row that produced it; and a user who is out of
budget is stopped *before* the next model call, even when they send requests in parallel.

This skill is about the app's own users (multi-tenant SaaS, internal chargeback). It is not about
tracking the developer's personal Claude Code spend.

## Ground rules for the agent

- Work only in the user's codebase. Do not install packages, call the Claude API, or fetch web
  pages to follow this skill; everything it needs is in this folder. Running the project's own
  tests is fine.
- Prices in this folder are a dated snapshot (`references/prices.md`, checked 2026-12-03). Do not
  present them as current. Tell the user to verify each number on
  https://platform.claude.com/docs/en/about-claude/pricing and to put the date they checked into
  the `source` column of each price row. If the app runs on Amazon Bedrock or Google Vertex AI,
  prices come from those providers' pages instead.
- Prefer the project's existing stack (ORM, migrations, test runner). The files in `assets/` are
  plain TypeScript and Postgres SQL meant to be adapted, not imported as a library.

## Step 1: find every place the app calls Claude

Search for `messages.create`, `messages.stream`, `messages.batches`, `beta.messages`,
`countTokens`, the `@anthropic-ai/sdk` / `anthropic` imports and raw `fetch` calls to
`api.anthropic.com`. List them for the user. Metering only works if all model calls go through
one function that records usage; if calls are scattered, propose a single wrapper first and route
every call through it (otherwise one forgotten route is free for users and paid by the app).

## Step 2: meter per API response, not per user message

An agent turn that calls three tools is four API requests, each with its own `usage`. Record one
row per response. For streams, take usage from the final message (`stream.finalMessage()` in the
TypeScript SDK, `get_final_message()` in Python). If a stream is aborted, assume the input of
the started request and the output already received are billed: record the last usage the stream
reported (`message_start` carries the input usage; the `usage` in `message_delta` events is
cumulative) instead of dropping the row.

What `response.usage` means:

| Field | Billed at |
|---|---|
| `input_tokens` | base input price. This is the *uncached remainder only* |
| `cache_read_input_tokens` | cache-read price (per model; not always 10% of input) |
| `cache_creation_input_tokens` | cache-write price; split by TTL in `cache_creation.ephemeral_5m_input_tokens` (1.25x input) and `cache_creation.ephemeral_1h_input_tokens` (2x input) |
| `output_tokens` | output price; includes thinking tokens, even when thinking is not displayed |
| `server_tool_use.web_search_requests` | per-search fee, on top of tokens |

Total prompt size is `input_tokens + cache_read_input_tokens + cache_creation_input_tokens`.
Summing only input and output is the most common metering bug: it ignores cache tokens entirely,
so costs are wrong the moment caching is on.

Price by `response.model` (the model that served the request), not by the model the code asked
for. If the app uses server-side refusal fallbacks, a response can contain more than one billed
attempt: the Claude docs describe `usage.iterations` as the per-attempt source of truth, with the
top-level `usage` covering only the attempt that produced the message. Ask the user to read
"How refusals are billed" in the Claude docs and meter each billed attempt at its own model's
price row.

`assets/pricing.ts` has `usageFromApi()` (normalises the usage object, including the TTL split)
and `costMicroUsd()` (exact integer arithmetic).

## Step 3: store money as integers, and snapshot the price

- **Integer micro-dollars** (`bigint`, 1 = $0.000001). Floating-point dollars drift when summed,
  and a cache read on a small model costs a fraction of a micro-dollar per token, so compute the
  request total in integers and round once at the end, as `costMicroUsd()` does.
- **Versioned price rows.** Keep prices in a `model_prices` table with `effective_from`, one row
  per model per price period, rates as integer micro-dollars per million tokens. A price change is
  a new row; never `UPDATE` an old one.
- **Snapshot on write.** Each usage row stores the raw token counts, `cost_micro_usd` computed at
  write time, and `price_id`. Totals are a `SUM()` that never changes when prices change; each
  charge can be explained; and because raw counts are kept, a correction is a deliberate,
  reviewable re-pricing migration instead of a silent rewrite of history.
- **Load bigint columns as numbers.** Many Postgres drivers (node-postgres among them) return
  `bigint` and `sum()` as strings. Convert rates with `Number()` when loading price rows;
  `costMicroUsd()` throws on a non-integer rate rather than computing nonsense.
- **Unknown model = error.** If there is no price row for the model, fail loudly in development
  and alert in production. A default of zero records requests as free.
- **Idempotent recording.** Use the API response id (`msg_...`) as a unique key so a retried
  write cannot count the same response twice.

Schema and SQL functions: `assets/schema.sql`. Seed rows and the pricing rules that a table alone
does not show (long prompts, batch, US-only inference, fast mode, web search):
`references/prices.md`. Read that file before writing any price row.

Modifiers the token counts do not reveal, so the code must pass them in:
- Message Batches API: 50% off tokens; stacks with caching. Mark batch rows (`batch = true`).
- `inference_geo: "us"`: 1.1x on all token categories.
- Fast mode: a separate price list; give it its own price rows.
- Long prompts (Claude Haiku 5.5 over 100,000 prompt tokens, on 2026-12-03): the whole request,
  output included, uses the higher rates. `costMicroUsd()` handles this from the row.

## Step 4: caps in dollars, checked before every model turn

- Put the budget on the plan as micro-dollars per month (`plans.monthly_budget_micro_usd`), not as
  tokens. One model can have a 100x price spread between cache reads and output, so a token cap
  protects nothing.
- Check before *each* API request of an agent loop, not once per user message, because a run's
  cost is only known as it goes.
- Check the worst case of the next request, not only what was already spent:
  `input tokens x input price + max_tokens x output price` (`worstCaseMicroUsd()`), plus
  `max_uses x search price` if web search is enabled. Get input tokens from the token counting
  endpoint, or estimate from the previous turn's usage plus the new message. Do not estimate
  with another vendor's tokenizer; it undercounts Claude tokens. Set `max_tokens` per route: it is
  the lever that bounds the worst case.
- Make the check atomic. `SELECT sum(...)` then call the model then `INSERT` lets five parallel
  requests all pass the same check. Reserve the worst case in a transaction under a per-user
  advisory lock, call the model, then write the real cost and delete the reservation in one
  transaction (`reserve_spend()` / `settle_spend()` / `release_spend()` in `assets/schema.sql`).
  Run each of those in its own short transaction; a transaction held open across the model call
  would make the lock block all of that user's other requests. Give reservations an expiry longer
  than the longest request so a crash releases the hold.
- When a reservation fails mid-run, stop cleanly: keep the completed turns and send the client a
  specific error (for example `BUDGET_REACHED` with the reset date), not a generic failure.
- Keep a provider-side backstop: a monthly spend limit on the Claude Console workspace that owns
  the production key. It still works when the app's own metering has a bug.

Minimal flow per model turn:

```ts
// db.* are thin wrappers over the SQL functions in assets/schema.sql.
const price = priceAt(priceRows, model, new Date());
const hold = await db.reserveSpend(userId, worstCaseMicroUsd(price, estInputTokens, maxTokens), budget);
if (!hold) throw new BudgetReachedError(); // the route turns this into a clear client event
let settled = false;
try {
  const msg = await client.messages.stream({ model, max_tokens: maxTokens /* , system, tools, messages */ }).finalMessage();
  const usage = usageFromApi(msg.usage);
  const cost = costMicroUsd(priceAt(priceRows, msg.model, new Date()), usage); // price what served it
  await db.settleSpend(hold, userId, msg.id, msg.model, cost, usage);
  settled = true;
  return msg;
} finally {
  // On an abort or error, record a row first if the stream reported usage (Step 2);
  // then release the hold so the user is not blocked until it expires.
  if (!settled) await db.releaseSpend(hold, userId);
}
```

## Step 5: show it, and reconcile it

- Usage page: month-to-date spend, the plan budget, the reset date, cost by model. Sum the stored
  `cost_micro_usd`; never recompute history from today's prices. Postgres returns `sum(bigint)`
  as `numeric`, which many drivers hand back as a string; convert explicitly.
- Warn at about 80% of budget, block at 100% with the upgrade path.
- Once a month, compare the sum of all usage rows with the cost shown in the Claude Console for the
  same period. A small gap is normal (test traffic, rounding). A large gap usually means a call
  path that is not metered, a missing cache column, a missing price row, or an outdated price.

## Checklist before calling it done

- [ ] Every Claude call goes through one metered function (list the call sites you checked).
- [ ] One usage row per API response, including tool-loop turns, aborted streams and batch results.
- [ ] Cache reads, 5-minute writes and 1-hour writes are separate columns with separate prices.
- [ ] Cost is an integer number of micro-dollars, computed at write time, with `price_id`.
- [ ] Price rows are append-only, have a `source` with a check date, and the user was told to verify them.
- [ ] An unknown model raises instead of metering as free.
- [ ] Recording is idempotent on the response id.
- [ ] The budget check runs before every model turn, uses the worst case, and is atomic.
- [ ] Batch, US-only inference, fast mode and long-prompt pricing are handled or explicitly out of scope.
- [ ] Tests cover: cache-heavy request, 1-hour writes, long-prompt tier boundary (exactly at and one
      over the threshold), batch discount, unknown model, two concurrent reservations near the limit.
      `assets/pricing.test.ts` has the arithmetic cases.

---

Maintained by Agentwright, which sells a Next.js starter kit that implements this: https://agentwright.app/inside/
