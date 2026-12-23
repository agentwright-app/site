---
title: "Free trials for an AI product: time, usage or both, and whether to ask for a card"
description: "How to design a free trial when every request costs real model money: time-limited versus usage-limited trials, a dollar cap that protects you, card-upfront versus no-card trials, what the trial should show in the first session, and handling the end of a trial in code and in billing webhooks."
date: 2027-01-30
slug: free-trials-ai-saas-limits
tags: [saas, ai, billing, growth]
---

<p class="lede">A free trial in classic SaaS costs you almost nothing per trial user. In an AI product a trial user can run up a real model bill in an afternoon, and a hundred trial users who never convert are a line item. Trials still work, and often work better than a permanent free plan. They just need limits measured in money and a first session that shows the product's value quickly.</p>

## Trial or free plan?

- **A free plan** stays forever with small limits. Good for products that spread by use, and the most exposed to [abuse](/blog/free-tier-abuse-ai-saas/).
- **A trial** gives the full product for a while, then asks for payment. Good when the value is clear once people see the real thing, and easier to control.

Many AI products use both: a small free plan plus a trial of the paid plan. Start with one; it is easier to measure.

## Time, usage, or both

| Trial type | User sees | Risk for you |
|---|---|---|
| Time only (14 days) | full product | heavy users can cost a lot |
| Usage only (100 requests) | full product until used up | slow users never decide |
| Both | full product, until either runs out | lowest |

For AI products, both is usually right: a time limit gives people a reason to decide, and a usage limit in dollars caps what one trial can cost you.

```ts
const TRIAL = { days: 14, capMicroUsd: 3_000_000 }; // $3 of model cost

function trialActive(u: User, usedMicroUsd: number) {
  const ageDays = (Date.now() - u.trialStartedAt.getTime()) / 86_400_000;
  return ageDays < TRIAL.days && usedMicroUsd < TRIAL.capMicroUsd;
}
```

Show users the usage part in their own units (requests, documents), but compute it in money, because model costs differ by a lot. Pick the cap from your numbers: what does a paying customer spend in their first two weeks? A trial cap a little above that lets almost everyone see the real product.

## Card upfront or not

- **No card:** many more signups, fewer of them convert, and more of them are people who were never going to pay. Your cost per trial matters more.
- **Card upfront:** fewer signups, a much higher share converts, and abuse drops a lot, because each trial costs the abuser something real to set up.

For an AI product with a meaningful cost per trial, a card upfront is worth testing early. If you start without one, keep the trial cap tight and require email verification before the first model call.

Billing providers support trials on subscriptions, with or without a payment method. When the provider runs the trial, it also tells you when it ends.

## End of trial in code

The trial end must change the user's access in one place, the same place that handles every plan change: your billing webhook handler. A trial with a card turns into a paid subscription or a cancellation; a trial without a card can end with a status that means "no payment method", which should move the user to free. Treat every such status explicitly; an unhandled status is a user who keeps the paid plan for free. Follow the same rules as for any [subscription sync](/blog/sync-polar-subscriptions-to-plans/): verify, deduplicate, handle late events.

If you run the trial yourself (no provider trial), a scheduled job ends trials and moves users to free, and the `trialActive` check above stops access even if the job runs late.

## Make the first session count

Most trial users decide in the first session. For an agent product:

- **Start from an example**, not an empty box. Three buttons with real tasks the product does well.
- **Use the paid plan's model** during the trial. A trial on a cheaper model shows a different product.
- **Show the result's value**, not the model: "Summary of 42 pages ready", not "Claude responded".
- **Send one useful email** after the first session, not a sequence of reminders. See [onboarding emails](/blog/onboarding-emails-ai-saas-resend/).

## Before the trial ends

Tell users before the end, by date: three days before and on the last day. Include what they used ("you summarized 18 documents") and what happens next. When a usage cap ends the trial early, say so at that moment with a clear upgrade path, and never cut off an answer halfway.

## Measure it

Track, per signup week: trial starts, share that ran at least one real task, share that converted, and average model cost per trial. Cost per converted customer (trial costs divided by conversions) is the number to compare with what a customer pays you. If it is too high, lower the cap or ask for a card; if conversions are low but costs are fine, work on the first session.

## Summary

- A trial is easier to control than a free plan; start with one.
- Limit trials by time and by model cost in dollars.
- Card upfront converts better and blocks abuse; without a card, keep the cap tight.
- End trials in the billing webhook handler, handling every trial status explicitly.
- Make the first session start from examples, on the paid model.
- Remind before the end with what they used; measure cost per converted customer.

<!-- site-only -->

*Agentwright Starter maps Polar subscription statuses to plans in `lib/billing/polar-events.ts`; since version 0.6.3 a subscription in status `trial_ended` moves the user to `free` until billing details are added, so a trial set on your own Polar product ends cleanly. A dollar cap for trials is what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
