---
title: "Soft limits and overage for AI plans: what happens when a customer hits the cap"
description: "Options for the moment a paying customer of an AI product reaches the plan's monthly allowance: a hard stop, a slower or smaller model, overage billed per unit, or a top-up. How each one works in code, how to warn before the limit, and how to report overage to the billing provider without double charging."
date: 2027-01-16
slug: overage-billing-soft-limits-ai-saas
tags: [saas, billing, ai, postgres]
---

<p class="lede">A paying customer reaches 100% of the monthly allowance on the 22nd. What happens next is a product decision, and it decides whether that customer feels cheated or well served. A hard stop protects your margin and annoys your best users. Unlimited use protects the user and can wreck your margin. Between the two are three designs that work, each with a few lines of code behind it.</p>

## Option 1: hard stop

The request is refused with a clear message and an upgrade link. This is the simplest and right for free plans and for cheap entry plans where one heavy user could cost more than the subscription.

Make the stop humane:

- Warn at 80% and 95%, in the UI and by email, not only at 100%.
- Never cut off an answer halfway. Check before each turn, so a running answer finishes ([how the check works](/blog/per-user-spend-limits-in-dollars/)).
- Say when the allowance resets, as a date.

## Option 2: degrade instead of stopping

Past the allowance, keep serving, but on a cheaper model or with lower limits:

```ts
const over = usedThisMonth >= plan.allowance;
const model = over ? plan.fallbackModel : requestedModel;      // e.g. Haiku instead of Sonnet
const maxTurns = over ? 4 : plan.maxTurns;
```

Users can keep working, your cost per request drops sharply, and the upgrade still has a clear reason. Tell the user which mode they are in ("you're on the lighter model until 1 February"), or the change in quality looks like a bug. Run your [evals](/blog/evals-for-claude-agents-typescript/) on the fallback model first; it must be good enough for the common requests.

## Option 3: overage billed per unit

Usage beyond the allowance is billed: for example $2 per additional million tokens, or per 100 requests. This suits business customers, who often prefer a predictable process ("it keeps working and shows up on the invoice") over an interruption.

Three parts in code:

1. **Let the request through** when the plan allows overage.
2. **Count the overage** per billing period from your usage table.
3. **Report it** to the billing provider so it is charged.

```sql
select user_id,
       greatest(sum(input_tokens + output_tokens) - $2, 0) as overage_tokens
from usage_events
where created_at >= $1 and created_at < $1 + interval '1 month'
group by user_id;
```

Most billing providers support usage-based prices, where you send usage events or a quantity and they compute the charge. Report once per period from a job, with an idempotency key made of the user and the period, so a retry never charges twice. Keep your own record of what you reported; it is what you check against the invoice.

Always add a ceiling: a maximum overage per month, after which the customer must confirm. Nobody should get a surprise invoice because a script looped over the weekend; a [spend anomaly alert](/blog/spend-anomaly-alerts-llm-costs-sql/) catches that too.

## Option 4: top-ups

The customer buys extra allowance when they need it, paid up front: a "add 5 million tokens for $10" button. That is [prepaid credits](/blog/prepaid-credits-ai-saas-postgres-ledger/) on top of a subscription. No surprise invoices and no risk of unpaid overage, at the cost of a manual step for the user.

## Which one to choose

| | Hard stop | Degrade | Overage | Top-up |
|---|---|---|---|---|
| Margin risk | none | low | low with a ceiling | none |
| User friction | high | low | none | medium |
| Build effort | small | small | medium | medium |
| Good for | free, entry plans | consumer plans | business plans | users with uneven usage |

Many products combine them: free plans stop, consumer plans degrade, business plans have overage with a ceiling.

## Count in money, show in units

Whatever you charge for, compute the limit in dollars on your side, because tokens on different models cost very different amounts. Show users a unit they understand: requests, documents, or a percentage of the month's allowance on their [usage page](/blog/usage-page-for-ai-saas-customers/).

## Summary

- Decide what happens at 100% before the first customer gets there.
- Hard stop: warn at 80% and 95%, check before each turn, show the reset date.
- Degrade: a cheaper model or lower limits past the allowance, clearly labelled.
- Overage: count from usage rows, report once per period with an idempotency key, set a ceiling.
- Top-ups: prepaid credits on top of the plan.
- Compute limits in money; show users simple units.

<!-- site-only -->

*Agentwright Starter checks the monthly token cap of the user's plan before every turn and refuses with `CAP_REACHED` unless the plan allows overage (`overage_allowed` in the `plans` table, set for the team plan in `scripts/seed.ts`; see `lib/billing/metering.ts`). Its usage page warns at 90%. Charging for the overage at the billing provider is not included. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
