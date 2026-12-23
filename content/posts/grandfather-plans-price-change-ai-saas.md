---
title: "Changing prices without breaking promises: grandfathered plans in an AI product"
description: "How to raise or restructure prices for an AI SaaS when model costs and your plans change: versioned plans instead of edited ones, existing customers kept on their terms with a date, limits that follow the plan version, telling customers early, and checking each plan version's margin with SQL."
date: 2027-01-14
slug: grandfather-plans-price-change-ai-saas
tags: [saas, postgres, billing, ai]
---

<p class="lede">Your Pro plan was priced when a cheaper model handled most requests. Now users want the larger model, your margin on heavy users is thin, and the plan needs to change. Editing the plan row changes it for everyone at once, including customers who signed up for the old terms last week. This post changes prices the way price tables should change: new versions, with old ones kept for the people who bought them.</p>

## Why AI products reprice more often

A classic SaaS can keep the same price for years. An AI product has a cost per request that moves:

- New models arrive at different prices, and users want the newest one.
- Your product's average request grows as features are added (more tools, longer context).
- What users consider a normal amount of usage drifts upwards.

So you will change plans: the price, the monthly allowance, which models are included. Plan for it in the data model now, while there is one plan version.

## Versioned plans, never edited ones

Treat a plan like a price row: once a customer is on it, it does not change. A new set of terms is a new row.

```sql
create table plan_versions (
  id                    text primary key,          -- 'pro@2026-11', 'pro@2027-02'
  plan                  text not null,             -- 'pro'
  price_cents           integer not null,
  monthly_cap_micro_usd bigint not null,
  models                text[] not null,
  available_from        date not null,
  available_until       date,                      -- null: still sold
  honored_until         date                       -- null: kept for existing customers indefinitely
);

alter table users add column plan_version_id text references plan_versions(id);
```

New signups get the version that is currently on sale. Existing customers keep theirs. Every limit check reads the user's own version, not "the Pro plan":

```ts
const v = await planVersionFor(user);          // e.g. pro@2026-11
await assertWithinCap(user.id, v.monthlyCapMicroUsd);
if (!v.models.includes(model)) throw new PlanError("This model is not included in your plan.");
```

This is the same idea as [storing a price snapshot on every usage row](/blog/snapshot-llm-prices-per-request/): the past keeps the terms it had.

## Decide what grandfathering means

"Existing customers keep their price" is a promise with several parts. Decide each, and write it down:

- **For how long.** Forever is generous and simple. A fixed date ("your current price stays until 31 July") is common and fair if announced early. Store it in `honored_until`.
- **Price only, or limits too.** Usually both: the old price with the old allowance. Keeping the old price but cutting the allowance is a price increase in disguise, and customers notice.
- **New features.** Does a grandfathered customer get features added later? Most products give them features but not new expensive models; a new model is often the reason the price changed.
- **Upgrades and downgrades.** A customer who changes plan moves to the current version of the new plan and loses the old terms. Say so on the confirmation screen.

## The billing side

Your billing provider holds the price the customer pays. With most providers (Polar, Lemon Squeezy, Stripe and others), existing subscriptions keep the price they were created with when you add a new price or a new product for new signups. Check your provider's docs before you edit an existing price in place, because that is where behaviour differs. In practice:

- Create the new price (or a new product) for new signups.
- Point your pricing page and checkout at the new one.
- Map each provider price or product id to a plan version, so the [subscription webhook](/blog/sync-polar-subscriptions-to-plans/) sets the right `plan_version_id`.

When grandfathering ends, moving a customer to the new price is a change to their subscription at the provider. Do it only after the notice period you promised, and let the webhook update your database as for any other plan change.

## Tell customers early and plainly

For a price increase on existing customers, give real notice, at least one full billing period. The email says four things:

1. What changes, in numbers: the old and new price, the old and new allowance.
2. When: the exact date.
3. Why, in one honest sentence ("the models most of you now use cost us more per request").
4. What they can do: keep the plan, change plan, or cancel, with links.

If nothing changes for existing customers (new prices only for new signups), say that too, briefly. Customers who hear about a price change from a pricing page screenshot assume the worst.

## Check the margin of each version

Before and after the change, look at margin per plan version, not per plan name. With cost per user from your usage table:

```sql
select u.plan_version_id,
       count(distinct u.id)                                   as customers,
       pv.price_cents / 100.0                                  as price,
       round(avg(m.cost) / 1e6, 2)                             as avg_model_cost,
       round(percentile_cont(0.9) within group (order by m.cost) / 1e6, 2) as p90_model_cost
from users u
join plan_versions pv on pv.id = u.plan_version_id
join lateral (
  select coalesce(sum(cost_micro_usd), 0) as cost from usage_events e
  where e.user_id = u.id and e.created_at >= date_trunc('month', now()) - interval '1 month'
    and e.created_at < date_trunc('month', now())
) m on true
where pv.price_cents > 0
group by u.plan_version_id, pv.price_cents
order by u.plan_version_id;
```

The 90th percentile shows what heavy users cost you. If it is above the price on an old version, that version loses money on its heaviest customers, and you know how many customers that is before you decide how long to honor it. For the wider question of setting plan prices, see [pricing plans with margins](/blog/price-ai-saas-plan-margins/).

## Summary

- AI products reprice more often because the cost per request moves.
- Version plans; never edit a version a customer is on.
- Every limit check reads the user's own plan version.
- Decide what grandfathering covers: duration, price and limits, features, plan changes.
- New prices at the billing provider for new signups; existing subscriptions keep theirs.
- Give at least one billing period of notice, with numbers and a date.
- Check average and 90th-percentile model cost per plan version.

<!-- site-only -->

*Agentwright Starter keeps plans in a `plans` table with a monthly token cap and a per-minute request limit (`lib/db/schema.ts`), changed by `npm run db:seed`, and its model prices are dated rows that are never edited (`lib/billing/pricing.ts`, `docs/pricing.md`). Versioned plans with grandfathering are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
