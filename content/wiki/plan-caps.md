---
title: Plan caps
slug: plan-caps
summary: A plan cap is a limit, set by an application's subscription plan, on how much model usage or cost one user may consume in a billing period. The application checks it before each model call and refuses or degrades service once the limit is reached.
kind: term
ring: 1
category: Billing and metering
aliases: [plan cap, usage cap, usage caps, per-user spending limit, per-user spending limits, per-user spend limit, per-user spend limits]
related: [usage-metering, rate-limiting, tokens, agent-loop, idempotency]
figure: plan-caps-reserve.svg
figure_caption: Hold the worst case before the call, settle the real cost after it.
sources:
  - title: Rate limits (spend limits, rate limits) - Claude API Docs
    url: https://platform.claude.com/docs/en/api/rate-limits
    read: 2026-12-11
  - title: Pricing - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/pricing
    read: 2026-12-11
  - title: Token counting - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/token-counting
    read: 2026-12-11
  - title: Create a Message (max_tokens, usage) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-11
  - title: Credits - Polar documentation
    url: https://polar.sh/docs/features/usage-based-billing/credits
    read: 2026-12-11
  - title: Usage-based pricing - Polar documentation
    url: https://polar.sh/docs/features/usage-based-billing/billing
    read: 2026-12-11
updated: 2026-12-14
publish: 2026-12-14
---

## Overview

An application built on a model API pays its provider per token, while many of its customers pay a flat monthly price, so a single heavy user can cost more than the subscription brings in. A plan cap ties consumption to the plan: a free plan might allow a few cents of model cost per month and a paid plan a few dollars, with requests beyond the allowance refused, slowed or moved to a cheaper model.

Providers enforce limits of their own, but at a different level. On the Claude API, as documented on 11 December 2026, each of the Start, Build and Scale usage tiers carries a monthly spend cap for the whole organization, and an organization can set a lower limit itself, also for individual workspaces.[^1] These limits know nothing about the application's end users; when they are reached, all of them are cut off together. A plan cap sits inside the application and relies on [[usage-metering|usage metering]] to know what each user has spent.

## How it works

### A cap, a meter and a period

A plan cap combines an allowance stored with the plan (in money, tokens or runs), the user's running total from the usage ledger, and a period, usually the billing cycle. Money follows real cost better than a token count, because output tokens cost more than input tokens; on the pricing page read on 11 December 2026, Claude Sonnet 5.5 cost $2 per million input tokens and $10 per million output tokens.[^2]

### Comparison with other limits

| Limit | Set by | Scope | Unit | Typical effect when reached |
|---|---|---|---|---|
| Rate limit | provider or application | organization, key or user | requests or tokens per minute | wait and retry; the Claude API answers 429, often with `retry-after`[^1] |
| Provider spend cap | provider tier | organization | money per calendar month | Claude API usage pauses until the next month, with a 429 and no `retry-after`[^1] |
| Self-set spend limit | the organization | organization or workspace | money per month | Claude API answers 400 `invalid_request_error`[^1] |
| Plan cap | the application | one end user | money, tokens or runs per billing period | refuse, degrade or offer an upgrade |
| Billing cap | billing system | one customer's invoice | money per period | the charge stops growing; usage does not |

A [[rate-limiting|rate limit]] smooths bursts over seconds or minutes; a plan cap bounds the total for a period. The Claude API itself applies both kinds at the organization level.[^1]

The last row is easily confused with a plan cap. Polar's `cap_amount` limits what a customer pays for a meter in a period, whatever their usage,[^6] and Polar states that it does not block usage when a credit balance runs out: the application has to check the balance and stop serving.[^5]

### Checking before the call

The exact cost of a model call is known only from the `usage` object of its response.[^4] To refuse a call that would cross the cap, the check needs an upper bound in advance. The input can be estimated with a token counting endpoint, which on the Claude API is free, separately rate limited, and returns an estimate rather than an exact count;[^3] the output is bounded by the request's `max_tokens`, with one documented exception: a request that uses server tools can call the model more than once, so its `output_tokens` can exceed `max_tokens`.[^4] Pricing every input token at the highest rate the request can incur, such as a cache-write rate, keeps the bound safe.[^2]

![Sequence for one call: estimate the worst case, reserve it against the remaining allowance, call the model, then settle by replacing the reservation with the actual cost from usage; if the reservation does not fit, refuse before calling](figure:plan-caps-sequence.svg "The reservation is replaced by the actual cost once usage is known.")

### Concurrency

If the check compares only spent-so-far with the cap, two requests that start together can both pass and together exceed it. A reservation (or hold) prevents this: one atomic step checks spent plus held plus the new estimate against the cap and records the hold; a settlement later replaces the hold with the actual cost. In an agent loop the reservation is made per model call, so a long run stops at the cap rather than after it.

### Periods

Allowances reset each period. Polar's Meter Credits benefit grants credits on every billing cycle, and unused credits expire unless rollover is turned on (off by default);[^5] an application keeping its own allowance makes the same choice.

## Example

The following Node.js script implements a reservation-based cap in memory, using Claude Sonnet 5.5 prices from the pricing page on 11 December 2026, written in micro-dollars (millionths of a US dollar) per token.[^2] The request uses five-minute prompt caching, so the cache-write rate is the highest input rate. Two calls start at the same moment for a user with $0.04 of a $1.00 allowance left.

```js
const PRICE = { input: 2, cacheWrite5m: 2.5, output: 10 }; // micro-USD per token

const worstCase = (inputTokens, maxTokens) =>
  Math.ceil(inputTokens * Math.max(PRICE.input, PRICE.cacheWrite5m) + maxTokens * PRICE.output);

class CapLedger {
  constructor(capMicroUsd) { this.cap = capMicroUsd; this.spent = 0; this.held = 0; }
  reserve(amount) {                        // one atomic step: check and hold
    if (this.spent + this.held + amount > this.cap) return null;
    this.held += amount;
    return amount;
  }
  settle(hold, actual) { this.held -= hold; this.spent += actual; }
}

async function guardedCall(ledger, { inputTokens, maxTokens }, call) {
  const hold = ledger.reserve(worstCase(inputTokens, maxTokens));
  if (hold === null) return "rejected: cap reached";
  try {
    const actual = await call();           // cost computed from the response's usage
    ledger.settle(hold, actual);
    return `ok, cost ${actual}`;
  } catch (err) {
    ledger.settle(hold, 0);                // a failed call releases its hold
    throw err;
  }
}

const slowCall = (cost) => new Promise((r) => setTimeout(() => r(cost), 10));
const ledger = new CapLedger(1_000_000);   // a $1.00 cap for the period
ledger.spent = 960_000;                    // $0.96 already used

console.log("worst case:", worstCase(4_000, 2_048));
const results = await Promise.all([
  guardedCall(ledger, { inputTokens: 4_000, maxTokens: 2_048 }, () => slowCall(14_300)),
  guardedCall(ledger, { inputTokens: 4_000, maxTokens: 2_048 }, () => slowCall(14_300)),
]);
console.log(results.join(" | "));
console.log("spent:", ledger.spent, "held:", ledger.held);
```

Saved as an `.mjs` file and run with Node.js 22, it prints `worst case: 30480`, then `ok, cost 14300 | rejected: cap reached`, then `spent: 974300 held: 0`. The first call holds its worst case of 30,480 micro-dollars, so the second no longer fits. A check without holds would have let both through, since 960,000 + 30,480 is below the cap for each taken alone. The fake call stands for a response with 4,000 input and 630 output tokens; in a real application the ledger is a database row updated in a transaction.

## Common mistakes

- **Relying on the provider's limit.** An organization-wide spend cap stops all users at once, and retries fail until the next month.[^1]
- **Assuming the billing system enforces the cap.** It limits the invoice, not the usage.[^5][^6]
- **Check-then-call without a reservation.** Concurrent requests each see the same remaining allowance.
- **Capping input tokens only.** Output is usually the more expensive side,[^2] and `output_tokens` is the inclusive billed total, thinking included.[^4]
- **Leaking holds.** A reservation never settled, because a call crashed or a stream broke, blocks the user; holds need an expiry.
- **Counting a retried call twice.** Settlements keyed by the response's message id can be made idempotent.
