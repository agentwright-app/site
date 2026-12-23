---
title: "Team plans for an AI product: one shared usage pool in Postgres"
description: "How to add team accounts to a per-user metered Claude product: an organizations table, usage rows that record both the user and the team, one monthly cap checked against the team's total, optional per-member limits, seats in billing, and what happens when someone joins or leaves mid-month."
date: 2027-01-04
slug: team-plans-shared-usage-pool-postgres
tags: [postgres, saas, ai, architecture]
---

<p class="lede">The first team customer writes: "Can three of us share one subscription?" If your product meters cost per user, the honest answer today is no. This post adds teams without rewriting metering: usage keeps its user, gains a team, and the cap moves from the person to the pool.</p>

## What a team plan means for an agent product

For a classic SaaS, a team plan is mostly seats and permissions. For a product where every request costs real money on the model side, the important part is the budget:

- **One pool.** The team pays for an amount of usage per month, shared by all members.
- **Per-member visibility.** The admin wants to see who used what.
- **Optional per-member limits.** So one heavy user cannot drain the pool on the second day.
- **Seats.** Usually billed per member, sometimes a flat price with a member limit.

Keep the existing per-user design: every model call already has a user. Teams add one column, not a new system.

## Tables

```sql
create table organizations (
  id            text primary key,
  name          text not null,
  plan          text not null default 'team',
  monthly_cap_micro_usd bigint not null,
  created_at    timestamptz not null default now()
);

create table memberships (
  org_id        text not null references organizations(id) on delete cascade,
  user_id       text not null references users(id) on delete cascade,
  role          text not null check (role in ('owner', 'admin', 'member')),
  member_cap_micro_usd bigint,          -- null = no personal limit inside the pool
  joined_at     timestamptz not null default now(),
  left_at       timestamptz,
  primary key (org_id, user_id)
);

alter table usage_events add column org_id text references organizations(id);
create index usage_events_org_month on usage_events (org_id, created_at);
```

A user can belong to a team and still have a personal account. The question for each request is: whose budget pays? Answer it once, at the start of the request, and store the answer on every usage row.

## Who pays for this request

The simplest rule that users understand: a conversation belongs either to the user or to a team, chosen when it is created. Requests in a team conversation charge the team.

```ts
type Payer = { kind: "user"; userId: string } | { kind: "org"; orgId: string; userId: string };

async function payerFor(userId: string, conversationId: string): Promise<Payer> {
  const conv = await db.query.conversations.findFirst({ where: and(eq(conversations.id, conversationId), eq(conversations.userId, userId)) });
  if (!conv) throw new NotFound();
  if (!conv.orgId) return { kind: "user", userId };
  const m = await activeMembership(conv.orgId, userId);
  if (!m) throw new Forbidden("You are no longer a member of this team.");
  return { kind: "org", orgId: conv.orgId, userId };
}
```

Every query stays [scoped to the signed-in user](/blog/postgres-row-level-security-multi-tenant-agent-saas/), and team access goes through an active membership, checked on each request, so someone removed from the team loses access at once.

Recording usage then writes both ids:

```ts
await db.insert(usageEvents).values({ userId: payer.userId, orgId: payer.kind === "org" ? payer.orgId : null, model, ...tokens, costMicroUsd, priceId });
```

## One cap, checked against the pool

Before each turn, check the payer's budget. For a team, that is the sum over all members this month:

```sql
select coalesce(sum(cost_micro_usd), 0) as used
from usage_events
where org_id = $1
  and created_at >= date_trunc('month', now());
```

With the index on `(org_id, created_at)` this stays fast for a long time. When a team's usage table gets large, keep a running total per org and month, updated in the same transaction as the insert, and read that instead.

If a member cap is set, check it too:

```sql
select coalesce(sum(cost_micro_usd), 0) as used
from usage_events
where org_id = $1 and user_id = $2
  and created_at >= date_trunc('month', now());
```

The request goes ahead only if both are under their limits. Caps in dollars work better than caps in tokens for teams, because members use different models; see [spend limits in dollars](/blog/per-user-spend-limits-in-dollars/).

The check runs before each turn, so a run can go a little over the cap on its last turn. That is the same trade-off as for a single user, and the same fixes apply: a small reserve, or an estimate of the next turn's cost before you send it.

## Who sees what

Give the team admin a usage page per member: the same queries as a personal [usage page](/blog/usage-page-for-ai-saas-customers/), grouped by user. Members see their own usage and the pool's remaining amount, not each other's details. That split avoids most of the awkward conversations.

Notify before the pool runs out, not when it has: an email to owners and admins at 80 percent, built on the same query. A [spend anomaly alert](/blog/spend-anomaly-alerts-llm-costs-sql/) per team catches the member who pasted a 200-page document into every request.

## Seats and billing

Two common models:

- **Per seat.** The subscription quantity equals the number of active members. When someone joins, update the quantity at your billing provider; the provider prorates. The usage pool grows with the seats: cap = seats × per-seat allowance.
- **Flat team price.** A fixed price with a member limit and a fixed pool. Simpler to explain; less fair for teams of very different sizes.

Either way, the plan lives on the organization, not on its members. Webhooks from the billing provider update `organizations.plan` and the cap; [the same rules as for personal plans](/blog/sync-polar-subscriptions-to-plans/) apply: verify, deduplicate, and handle events that arrive out of order.

## Joining and leaving mid-month

- **Joining:** the new member draws from the pool from that moment. Their earlier personal usage stays on their personal account.
- **Leaving:** set `left_at` instead of deleting the membership. Their past usage rows keep the team id, so the team's monthly total and the admin's per-member page stay correct.
- **Team conversations of someone who left:** they stay with the team. Decide whether admins can read them, and write that into your terms before the first team signs up.

## Summary

- Keep usage per user; add the team id to each usage row.
- Decide once per request who pays, from the conversation, and check membership every time.
- Check the team's monthly total before each turn, plus an optional member cap.
- Show admins per-member usage and members their own; alert at 80 percent.
- Put the plan and cap on the organization; seats update the billing quantity.
- Mark members as left instead of deleting them, so history stays correct.

<!-- site-only -->

*Agentwright Starter meters usage per user: every model call is a `usage_events` row with its cost in micro-USD, checked against the user's plan before each turn (`lib/billing/metering.ts`). It has no organizations or memberships; the team pool in this post is what you would add on top. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
