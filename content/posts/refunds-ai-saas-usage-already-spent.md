---
title: "Refunds when the tokens are already spent: a refund policy for an AI product"
description: "How to handle refunds for a usage-heavy Claude product: why a subscription refund is different when every request had a real cost, a policy written in numbers, what the refund webhook should change in your database, keeping usage history after a refund, and spotting refund abuse with one SQL query."
date: 2027-01-09
slug: refunds-ai-saas-usage-already-spent
tags: [saas, ai, postgres, billing]
---

<p class="lede">A customer subscribed, used the product for a week, and asks for their money back. For most SaaS that is an easy yes: the marginal cost of their week was close to zero. For an AI product, their week may have cost you real money in model calls, sometimes more than the subscription itself. This post is about deciding the policy before the first request arrives, and making the code follow it.</p>

## Why AI products are different

In classic SaaS, a refund costs you the payment fees and nothing else. In a product built on a model API:

- Every request had a cost you already paid to the model provider.
- A heavy user can spend more in a week than a month's subscription.
- A refund policy that is generous by SaaS standards can be exploited: subscribe, use the full monthly cap, ask for a refund, repeat with a new email.

None of this means "no refunds". Refunds build trust, and most requests come from people who simply found the product was not for them. It means the policy should have numbers in it, and your system should know what each customer actually cost.

## Know the cost of every customer

Before you can decide anything, you need the number: what did this customer cost you since they paid? If you [meter every model call per user](/blog/meter-claude-api-costs-per-user-nextjs/), it is one query:

```sql
select u.email,
       count(e.*)                                as calls,
       round(coalesce(sum(e.cost_micro_usd), 0) / 1e6, 2) as model_cost_usd
from users u
left join usage_events e on e.user_id = u.id and e.created_at >= $2  -- start of the paid period
where u.id = $1
group by u.email;
```

Put this number in front of whoever handles refunds, on an admin page or in the support tool. "Refund $20, model cost $0.40" and "refund $20, model cost $31" are different conversations.

## Write the policy in numbers

A policy that works for a usage-based product usually has three parts:

1. **A time window.** For example, 14 days from the first payment.
2. **A usage condition.** For example, a full refund if usage is under a stated share of the plan's monthly allowance; above it, a refund of the unused part, or none.
3. **A once-per-customer rule.** One refund per person, so subscribe-use-refund loops stop after the first round.

Whatever you choose, state it on the pricing page and in the terms, in plain words. "Full refund within 14 days if you used less than a quarter of your plan" is something a customer can check. "Refunds at our discretion" invites an argument with every request.

If your seller of record (Polar, Lemon Squeezy, Paddle and others act as the merchant) has its own refund rules, yours sit on top of them: check theirs first, because they decide what is technically possible, for example how long after the payment a refund can still be issued.

## What the refund webhook should do

When the refund goes through, your billing provider sends a webhook. Decide what it changes, and make it the only place that changes it:

- **Full refund of a subscription payment:** move the user to the free plan immediately, and cancel the subscription if the provider did not.
- **Partial refund:** usually change nothing automatically. A partial refund is often a goodwill gesture for a bad week, not a cancellation.
- **One-time purchase (credits, a lifetime licence):** revoke what was bought. For [prepaid credits](/blog/prepaid-credits-ai-saas-postgres-ledger/), write a negative ledger entry for the unused part rather than deleting the purchase.

The handler follows the same rules as every webhook handler: verify the signature on the raw body, and give the same result when the event arrives twice or out of order ([how we sync subscriptions](/blog/sync-polar-subscriptions-to-plans/)). A refund event that arrives before the payment event it refers to should not create a paid plan out of nothing.

```ts
case "order.refunded": {
  const full = data.refunded_amount >= data.total_amount;
  if (!full) break; // partial: record it, change nothing else
  await db.transaction(async (tx) => {
    await tx.update(users).set({ plan: "free" }).where(eq(users.billingCustomerId, data.customer_id));
    await tx.insert(refunds).values({ orderId: data.id, userId, amount: data.refunded_amount }).onConflictDoNothing();
  });
  break;
}
```

Field names differ between providers; read the payload of your provider's refund event before writing this.

## Keep the usage history

Do not delete usage rows after a refund. They are the record of what happened: what the model calls cost you, and the evidence for the once-per-customer rule. Usage history is also what lets you answer the customer honestly if they ask why a refund was partial.

What a refund changes is the plan, not the past. If your product shows the user a [usage page](/blog/usage-page-for-ai-saas-customers/), it keeps showing the old months.

## One query for refund abuse

Most refund requests are honest. A small number are not, and they look alike:

```sql
select r.user_id, u.email, r.amount / 100.0 as refunded,
       round(sum(e.cost_micro_usd) / 1e6, 2) as model_cost_usd,
       r.created_at - u.created_at as account_age
from refunds r
join users u on u.id = r.user_id
join usage_events e on e.user_id = r.user_id and e.created_at < r.created_at
group by r.user_id, u.email, r.amount, r.created_at, u.created_at
having sum(e.cost_micro_usd) > r.amount * 10000 * 0.5   -- model cost above half the refund (amount in cents)
order by model_cost_usd desc;
```

Run it monthly. Accounts on that list that are new, used a lot, and refunded quickly deserve a second look, and maybe the same email domain or payment fingerprint as an earlier one. The same signals help against [free-tier abuse](/blog/free-tier-abuse-ai-saas/).

## Summary

- In an AI product, every refunded customer had a real model cost; know it per customer.
- Write the refund policy with numbers: a window, a usage condition, once per customer.
- State it on the pricing page and check your seller of record's rules first.
- Let only the refund webhook change the plan; handle duplicates and out-of-order events.
- Keep usage rows after a refund; change the plan, not the history.
- Review refunds with high model cost once a month.

<!-- site-only -->

*Agentwright Starter records the cost of every model call per user in `usage_events` (`lib/billing/metering.ts`) and moves a user's plan only from verified webhooks (`lib/billing/polar-events.ts` for Polar, with the same result when an event arrives twice or late). A refund policy and an admin view of cost per customer are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
