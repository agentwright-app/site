---
title: "A daily cost and usage email for an AI product, from five SQL queries"
description: "The one email a founder of a Claude-based product should get every morning: yesterday's model cost against revenue, cost per active user, the top users and conversations, cache hit rate, errors and cap hits. Five queries over the usage table, a cron job and a plain-text email, with thresholds that make it worth reading."
date: 2027-01-23
slug: daily-cost-report-ai-saas-sql
tags: [postgres, saas, ai, sql]
---

<p class="lede">Dashboards are for when you remember to look. An AI product has a cost that moves every day with usage, and the first sign of a problem is usually a number you were not watching. A short email every morning, built from the usage table you already have, catches most of it. Five queries, one cron job, five minutes of reading with coffee.</p>

## What the email answers

1. What did the model cost yesterday, and how does that compare with revenue?
2. What does an active user cost?
3. Who and what was most expensive?
4. Is the prompt cache working?
5. What failed or got blocked?

Everything comes from the usage rows written for [per-user metering](/blog/meter-claude-api-costs-per-user-nextjs/), plus your plans and error logs.

## Query 1: cost yesterday, by model

```sql
select model,
       count(*)                                   as calls,
       round(sum(cost_micro_usd) / 1e6, 2)        as cost_usd
from usage_events
where created_at >= date_trunc('day', now() - interval '1 day')
  and created_at <  date_trunc('day', now())
group by model order by cost_usd desc;
```

Put the total next to the same day last week. Week-over-week on the same weekday avoids false alarms from weekends.

For revenue, use monthly recurring revenue divided by the days in the month. Model cost per day over revenue per day is your gross margin on model spend. If it rises steadily, a plan is priced too low or a feature got more expensive; see [plan margins](/blog/price-ai-saas-plan-margins/).

## Query 2: cost per active user, by plan

```sql
select u.plan,
       count(distinct e.user_id)                                  as active_users,
       round(sum(e.cost_micro_usd) / 1e6 / nullif(count(distinct e.user_id), 0), 4) as cost_per_user_usd
from usage_events e join users u on u.id = e.user_id
where e.created_at >= date_trunc('day', now() - interval '1 day')
  and e.created_at <  date_trunc('day', now())
group by u.plan;
```

The free plan's cost per active user times its number of users is your daily acquisition cost through the free tier. Watch it when [free-tier abuse](/blog/free-tier-abuse-ai-saas/) is a risk.

## Query 3: top five users and conversations

```sql
select user_id, round(sum(cost_micro_usd) / 1e6, 2) as cost_usd, count(*) as calls
from usage_events
where created_at >= now() - interval '1 day'
group by user_id order by cost_usd desc limit 5;
```

Do the same grouped by conversation if you store a conversation id on usage rows. The top conversation is often the clearest single sign of a problem: a document pasted into every turn, a loop, a tool returning a huge result.

Show user ids or emails only in your own email, never in anything shared.

## Query 4: cache read share

```sql
select model,
       round(100.0 * sum(cache_read_tokens) / nullif(sum(input_tokens + cache_read_tokens + cache_write_tokens), 0), 1) as cache_read_pct
from usage_events
where created_at >= now() - interval '1 day'
group by model;
```

`input_tokens` in the API's usage counts only uncached input, so total input is the sum of the three. A sudden drop in the cached share almost always means something per request crept into the prefix: a timestamp in the system prompt, tools in a different order. That is money; see [prompt caching](/blog/prompt-caching-claude-agent-loop/).

## Query 5: errors and blocks

Count from wherever you record them: API errors by type, runs that hit the turn limit, requests refused by the plan cap, rate-limit refusals. A jump in cap refusals is a sales signal (users want more), and a jump in API errors may be an incident you slept through.

## Send it

A scheduled job at a fixed time runs the queries and sends plain text. Formatting can wait; numbers cannot.

```text
Model cost yesterday: $14.82 (same day last week $11.40, +30%)
Revenue per day: $96.00 · model cost share 15%
Active users: free 212 ($0.012 each) · pro 41 ($0.21 each)
Top user: u_8f2… $3.10 in 46 calls
Cache read share: sonnet 71% · haiku 64%
Cap refusals 9 · API errors 3 (529) · turn limit 1
```

Add simple thresholds, and put a marker on any line that crosses one: cost up more than 50% week over week, cache share below 50%, a single user above 20% of the day's cost. The email is only useful if the unusual line stands out.

Run the job from your own scheduler, not a long-running agent: it is SQL and an email, with no model call needed. A short [spend anomaly alert](/blog/spend-anomaly-alerts-llm-costs-sql/) during the day complements it for problems that cannot wait until morning.

## Summary

- One plain-text email each morning beats a dashboard you forget.
- Cost by model, against the same day last week and against revenue per day.
- Cost per active user by plan.
- Top users and conversations, for problems you can see at once.
- Cache read share per model; a drop means a changed prefix.
- Errors, cap refusals and turn limits.
- Mark lines that cross a threshold so they stand out.

<!-- site-only -->

*Agentwright Starter writes one `usage_events` row per model call with input, output, cache-read and cache-write tokens and the cost in micro-USD (`lib/db/schema.ts`, `lib/billing/metering.ts`), which is all these queries need. The daily email itself is not included. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
