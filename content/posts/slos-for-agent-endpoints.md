---
title: "Service levels for an agent endpoint: what to measure and when to alert"
description: "How to define and watch service levels for a streaming Claude agent: time to first token, successful runs, runs that finish within a time limit, separating your errors from the model provider's and from expected stops, error budgets, and alerts that wake you only when users are affected."
date: 2027-01-28
slug: slos-for-agent-endpoints
tags: [ai, devops, performance, sre]
---

<p class="lede">"Is the product working?" is harder to answer for an agent than for a normal API. A request that takes 40 seconds can be perfectly healthy, a 200 response can carry an error halfway through the stream, and a run that stops at the user's plan cap is a success for your billing and a failure for the user. This post defines a few service levels that match what users actually experience, and the alerts built on them.</p>

## Why request metrics mislead

Standard HTTP dashboards show status codes and response times. For a streaming agent route:

- **Status is 200** as soon as the stream starts. An error after the first token does not change it.
- **Duration** is the length of the whole run, which depends on the question. A long answer is not slow.
- **Errors** mix your bugs, the model provider's incidents and expected stops like caps and rate limits.

So measure runs, not requests, and record their outcome yourself.

## Record the outcome of every run

At the end of every run, write one row (or one structured log line):

```ts
type RunOutcome =
  | "ok"             // answer completed
  | "user_cancelled" // user stopped it or left
  | "cap_reached"    // plan cap or rate limit: expected
  | "refused"        // the model declined
  | "provider_error" // 5xx, 529 after retries
  | "timeout"        // our run deadline
  | "app_error";     // our bug

await logRun({ runId, route, model, outcome, ttftMs, totalMs, turns });
```

`ttftMs` is the time from receiving the request to sending the first text to the browser, measured on your server. If you already [trace runs](/blog/trace-claude-agent-runs-postgres/), add the outcome to the run row.

## Three service levels

**1. Time to first token.** What users feel as speed. For example: 95% of runs send their first text within 5 seconds. Include your own work before the model call (auth, loading the conversation, cap checks); it is part of what the user waits for.

**2. Run success.** Of all runs, the share that ended `ok` or with an expected stop. Exclude `user_cancelled`, `cap_reached` and `refused` from failures; they are the product working as designed. Count `app_error`, `timeout` and `provider_error`. For example: 99% of runs succeed over 30 days.

**3. Completion within a limit.** The share of `ok` runs that finished within your run deadline, per route. This catches slow tools and runs that loop. For example: 99% of runs on the chat route finish within 90 seconds.

Pick numbers from your current data, slightly better than what you have now. A target nobody can meet gets ignored.

## Separate provider errors

Report `provider_error` separately from `app_error`, but keep both in the success level. Users do not care whose fault it was. The split tells you what to do: an app error is a bug to fix, a provider error is a moment to use your [fallback plan](/blog/claude-outage-fallback-plan/). A steady background of provider errors may also mean your retries are too few or your [error handling](/blog/claude-api-errors-retries-agent-loop/) misclassifies something.

## Error budgets

With a 99% success target over 30 days, 1% of runs may fail: that is the error budget. Watch how fast it is spent:

```sql
select date_trunc('hour', created_at) as hour,
       count(*) filter (where outcome in ('app_error', 'timeout', 'provider_error'))::float
         / nullif(count(*) filter (where outcome not in ('user_cancelled', 'cap_reached', 'refused')), 0) as failure_rate
from agent_runs
where created_at > now() - interval '24 hours'
group by 1 order by 1;
```

A failure rate of 1% for a month uses the budget exactly. A failure rate of 15% for an hour uses about a fifth of it in that hour, and that is worth waking up for.

## Alerts that mean something

Alert on how fast the budget burns, not on single errors:

- **Page now:** failure rate over the last 5 minutes above 10%, and over the last hour above 5%. Both conditions together avoid alerts from one bad minute.
- **Ticket for tomorrow:** the budget for the month is half spent before mid-month.
- **TTFT:** the 95th percentile over 15 minutes above twice its target.

Require a minimum number of runs in the window before alerting. At 3 a.m. with four runs an hour, one failure is 25% and means nothing.

## Show it to yourself every day

Add the three numbers to your [daily cost email](/blog/daily-cost-report-ai-saas-sql/): success rate, TTFT p95 and the share of the month's error budget used. Cost and reliability on one screen, every morning.

## Summary

- Measure runs, not HTTP requests; record each run's outcome.
- Expected stops (cancel, cap, refusal) are not failures.
- Three levels: time to first token, run success, completion within a limit.
- Report provider and app errors separately, count both.
- Use an error budget and alert on burn rate with a minimum run count.
- Put the numbers in the daily email.

<!-- site-only -->

*Agentwright Starter's agent route sends `error` events with a code (for example `CAP_REACHED`) and a `done` event at the end of each run (`app/api/agent/route.ts`), and `lib/agent/loop.ts` raises `AgentRefusedError` for refusals, so the outcomes in this post map onto events that already exist. Storing outcomes and alerting on them are not included. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
