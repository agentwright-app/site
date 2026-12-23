---
title: "Moving a Claude product to a new model: price rows, evals and a staged rollout"
description: "A checklist for switching a Claude-based product to a newer model without surprises: add the price row first, run your evals on both models, compare cost per request on real traffic, roll out per user with a flag, and keep the old model one switch away."
date: 2027-01-01
slug: move-claude-product-to-new-model
tags: [ai, llm, typescript, saas]
---

<p class="lede">A new model version comes out, the price is the same, and the release notes say it is better. Changing one model id in an environment variable is tempting. For a product with paying users, that one line changes cost, latency, answer length and tool behaviour for everyone at once. This post is the routine we use instead: five steps, each one reversible.</p>

## What actually changes when the model changes

Even when the price per million tokens stays the same, a newer model can change:

- **Tokens per request.** Answer length, how often the model calls tools, and how many turns a task takes. Cost per request is price times tokens, so a model that writes 20% more costs 20% more at the same price.
- **Tool behaviour.** Which tool it picks first, whether it calls several in parallel, how it fills optional fields.
- **Tone and format.** Markdown habits, headings, how it says no.
- **Latency.** Time to first token and total time.

None of this shows up in a pricing table. It shows up in your own numbers, so the routine is built around measuring them.

## Step 1: the price row comes first

If you [meter cost per user](/blog/meter-claude-api-costs-per-user-nextjs/), a model without a price row cannot be metered. Make that a hard failure before the API call, not a zero in the usage table:

```ts
// before the first turn of every run
const price = await priceFor(model, new Date());
if (!price) throw new Error(`MISSING_PRICE: no price row for ${model}`);
```

Add the new row with its own start date, next to the old one, and never edit the old row: past usage keeps the price it was billed at ([why prices are stored as rows](/blog/snapshot-llm-prices-per-request/)). Check the numbers against the official pricing page on the day you add them and write that date into the row's source field.

Now the new model is allowed, but nobody uses it yet.

## Step 2: run your evals on both models

Run the same eval cases against the current model and the new one, side by side. If you have [an eval suite](/blog/evals-for-claude-agents-typescript/), this is the day it pays for itself:

```ts
for (const model of ["claude-sonnet-5-5", "claude-sonnet-5-6"]) {
  const results = await runCases(cases, { model });
  console.table(summarize(model, results)); // pass rate, tokens in/out, turns, tool calls
}
```

Look at more than the pass rate. For each case, compare:

- input and output tokens,
- number of turns and tool calls,
- which tools were called, in which order.

A case that passes on both models but takes three turns instead of two is a cost change you want to see now, not on the invoice.

If you collect [thumbs-up and thumbs-down feedback](/blog/thumbs-feedback-agent-answers-evals/), the answers users marked bad make good extra cases for this comparison.

## Step 3: count the prompt on the new model

Different model generations can count the same text as a different number of tokens. Your system prompt and tool definitions are sent on every request, so a small difference there is multiplied by every call. The token counting endpoint is free and takes the model id:

```ts
for (const model of ["claude-sonnet-5-5", "claude-sonnet-5-6"]) {
  const { input_tokens } = await client.messages.countTokens({ model, system, tools, messages: [{ role: "user", content: "hi" }] });
  console.log(model, input_tokens);
}
```

This also tells you whether your prompt still clears the minimum length for [prompt caching](/blog/prompt-caching-claude-agent-loop/) on the new model. Each model has its own cache, so the first requests after a switch write the cache again; plan the switch for a quiet hour rather than your peak.

## Step 4: roll out per user, not per deploy

Pick the model per request from a small rollout rule, so you can move users in steps and back again without a deploy:

```ts
const ROLLOUT = { model: "claude-sonnet-5-6", percent: 10 } as const;

export function modelFor(userId: string, fallback: string) {
  const bucket = parseInt(createHash("sha256").update(userId).digest("hex").slice(0, 8), 16) % 100;
  return bucket < ROLLOUT.percent ? ROLLOUT.model : fallback;
}
```

Hashing the user id keeps each user on one model for the whole rollout, so a conversation never switches model halfway and the comparison stays clean. Keep the percent in configuration you can change without a deploy (an environment variable or a settings row) and start small: 5 or 10 percent for a few days.

If you already [choose a model per route](/blog/choose-claude-model-per-route/), apply the rollout per route. The cheap summarizer and the main agent do not have to move on the same day.

## Step 5: compare on real traffic

Your usage table already has everything: every model call with its model, tokens and cost. One query compares the two groups:

```sql
select model,
       count(*)                                  as calls,
       round(avg(input_tokens))                  as avg_in,
       round(avg(output_tokens))                 as avg_out,
       round(avg(cost_micro_usd) / 1e6, 5)       as avg_cost_usd,
       round(sum(cost_micro_usd) / 1e6, 2)       as total_usd
from usage_events
where created_at > now() - interval '7 days'
  and model in ('claude-sonnet-5-5', 'claude-sonnet-5-6')
group by model;
```

Per call is not the whole story, because one user request can be several calls. If you store a run id on each row, compare cost per run as well. Add your quality signal next to it: thumbs-down rate, retries, conversations abandoned after one answer.

Move to 50 percent, then 100, only when cost per run and the quality signal look the same or better. If they do not, set the percent back to zero. Nothing else has to change.

## Keep the old model one switch away

After the rollout, keep the old price row and leave the old model allowed for a few weeks. If a problem appears late (a rare kind of request, a customer with an unusual workflow), going back is a configuration change. A [kill switch per model](/blog/kill-switches-ai-agent-models-tools/) does the same job in an emergency.

Old models are retired on a published schedule. Put the retirement date of every model you use in your calendar on the day you add its price row; that date is your deadline for the next rollout, not a surprise.

## Summary

- Add the price row first, with its own start date; the old row stays as it is.
- Run your evals on both models and compare tokens, turns and tool calls, not only pass rates.
- Count your system prompt and tools on the new model; expect the cache to be written again.
- Roll out per user with a hashed bucket and a percent you can change without a deploy.
- Compare cost per run and a quality signal on real traffic, then move in steps.
- Keep the old model allowed until you are sure, and note its retirement date.

<!-- site-only -->

*Agentwright Starter refuses a model without a price row before the API call (`MISSING_PRICE` in `lib/billing/metering.ts`), keeps every price as a dated row in `lib/billing/pricing.ts`, and picks its default model from `AGENT_MODEL`. Version 0.6.3 added rows for Claude Opus 5.6 and Sonnet 5.6; the default stays Sonnet 5.5 until you switch. A per-user rollout is what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
