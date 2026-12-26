---
title: Usage metering
slug: usage-metering
summary: Usage metering, in an application built on a model API, is the recording of the tokens and other billable units that each of the application's own users consumes, so that cost can be attributed, limited and billed per user.
kind: term
ring: 1
category: Billing and metering
aliases: [per-user token metering, token metering, per-user metering, usage meter, usage ledger]
related: [prompt-caching, agent-loop, plan-caps, rate-limiting, tokens, idempotency]
figure: usage-metering-ledger.svg
figure_caption: Each response's usage is priced and stored as a row tagged with the user.
sources:
  - title: Create a Message (response usage object) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-10
  - title: Streaming messages - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/streaming
    read: 2026-12-10
  - title: Pricing - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/pricing
    read: 2026-12-26
  - title: Prompt caching - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
    read: 2026-12-26
  - title: Usage and Cost API - Claude API Docs
    url: https://platform.claude.com/docs/en/manage-claude/usage-cost-api
    read: 2026-12-10
  - title: Rate limits (spend limits) - Claude API Docs
    url: https://platform.claude.com/docs/en/api/rate-limits
    read: 2026-12-10
updated: 2026-12-26
---

## Overview

A model provider bills the account that owns the API key. An application that serves many people through one key receives one bill for all of them, and the provider's own reports cannot say which of the application's users caused which part of it. Anthropic's Usage and Cost API, for example, groups an organization's usage by API key, workspace, model, service tier and similar dimensions, and its cost data is daily.[^5] Likewise, the spend limits in the Claude Console apply per organization and workspace.[^6] Neither knows about the application's end users.

Usage metering closes that gap inside the application. It is what makes per-user [[plan-caps|plan caps]], usage-based billing, usage pages for customers and the detection of unusually expensive users possible. Because model costs grow with use, one heavy user of an AI product can cost more than a flat subscription brings in; metering is what makes that visible.

## How it works

**The source of truth.** Every Messages API response carries a `usage` object. Its fields on 10 December 2026 included:[^1]

| Field | What it counts | Price basis |
|---|---|---|
| `input_tokens` | input after the last cache breakpoint | base input price |
| `cache_creation_input_tokens` | input written to the prompt cache | cache write price (split by lifetime in `cache_creation`) |
| `cache_read_input_tokens` | input read from the prompt cache | cache read price |
| `output_tokens` | all generated tokens, thinking included | output price |
| `server_tool_use` | counts of web search and web fetch requests | per-use price, where one applies |
| `service_tier`, `speed`, `inference_geo` | how the request was served | can change the price (batch, fast mode, US-only inference) |

The total input of a request is the sum of the three input fields.[^1] `output_tokens` is the billed total, and an optional `output_tokens_details.thinking_tokens` shows how much of it was spent on reasoning.[^1]

**From tokens to money.** Cost is each count multiplied by its price. On the pricing page read on 26 December 2026, a five-minute cache write cost 1.25 times the base input price, a one-hour write 2 times and a cache read 0.1 times on most models (0.05 times on Claude Opus 5.6 and 5.5 and Claude Sonnet 5.6 and 5.5, 0.025 times on Claude Fable 5.2, Fable 5.1, Mythos 5.2 and Mythos 5.1); the Batch API halved input and output prices; and US-only inference through `inference_geo` cost 1.1 times, on Claude 4.6 and later models. These multipliers stack.[^3][^4] Some prices also depend on the request itself: Claude Haiku 5.5, for instance, had a higher price for every token of a request whose prompt exceeded 100,000 tokens, cache reads included.[^3]

**Where to record.** Metering usually sits in the one place through which all model calls pass, so that no call goes unrecorded. Each response becomes one row: user id, a run or request id, model, the token counts, the price used and the computed cost. Totals per user and period are sums over those rows.

![A user request that triggers three model calls produces three usage objects and three ledger rows, summed and checked against a plan cap](figure:usage-metering-run.svg "In an agent loop one user request produces several model calls, and each needs its own row.")

**Streaming.** When responses are streamed, the counts arrive in events. The `usage` in `message_delta` events is cumulative, so the last value is the total for that response; adding up the deltas counts tokens twice.[^2]

**Prices over time.** Prices change and new models arrive with new prices. A ledger that stores the price it applied (or a reference to a dated price row) next to each usage row can still explain old totals after a change; one that recomputes history from today's price list cannot.

## Example

The function below turns one `usage` object into an integer number of micro-dollars (millionths of a US dollar). The prices are Claude Sonnet 5.5's, taken from the pricing page on 10 December 2026 and written per million tokens in micro-dollars.[^3] Run with Node.js 22, it printed `10390`, that is $0.01039:

```js
const SONNET_5_5 = { input: 2_000_000, write5m: 2_500_000, write1h: 4_000_000, read: 100_000, output: 10_000_000 };

function costMicroUsd(usage, price) {
  const w = usage.cache_creation ?? {};
  const write1h = w.ephemeral_1h_input_tokens ?? 0;
  const write5m = w.ephemeral_5m_input_tokens ?? (usage.cache_creation_input_tokens ?? 0) - write1h;
  const sum =
    usage.input_tokens * price.input +
    write5m * price.write5m +
    write1h * price.write1h +
    (usage.cache_read_input_tokens ?? 0) * price.read +
    usage.output_tokens * price.output;
  return Math.round(sum / 1_000_000); // integer micro-USD for this one request
}

console.log(costMicroUsd({
  input_tokens: 120,
  cache_creation_input_tokens: 900,
  cache_read_input_tokens: 14_000,
  cache_creation: { ephemeral_5m_input_tokens: 900, ephemeral_1h_input_tokens: 0 },
  output_tokens: 650,
}, SONNET_5_5)); // 10390
```

Rounding happens once per request, and the totals are integers, so sums over thousands of rows do not drift as sums of floating-point dollar amounts can. The function ignores server-tool charges, batch and regional multipliers, which a complete meter would add.

## Common mistakes

- **Counting only `input_tokens`.** With prompt caching most input can sit in the two cache fields, so a meter that reads only `input_tokens` undercounts heavily.[^4]
- **Summing streaming deltas.** The `message_delta` usage is already cumulative.[^2]
- **Metering one call per user request.** An agent loop makes several model calls per request; every one is billed.
- **Recording after the fact only.** A row written only when a run ends is lost if the run crashes or the user disconnects halfway; recording per model call keeps partial runs counted.
- **Writing the same usage twice.** A retried job or a duplicated request can record the same response twice unless rows carry a unique key, such as the response's message id, and inserts ignore duplicates; see [[idempotency|idempotency]].
- **Using floating-point dollars.** Repeated addition of fractional amounts accumulates rounding error; integer minor units avoid it.
- **Hard-coding today's price.** Without a stored or dated price, a price change silently rewrites past costs.
- **Trusting the provider dashboard for per-user numbers.** Provider reports show the account's totals, delayed; they cannot replace per-user records.[^5]
