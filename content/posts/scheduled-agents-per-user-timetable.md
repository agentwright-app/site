---
title: "Scheduled agents: running a Claude task for every user on a timetable"
description: "How to run a Claude agent on a schedule for each user (daily digests, weekly reports, monitors): a schedules table with the next run time, a worker that claims due rows, spreading runs over the hour, a cost cap per scheduled run, skipping when nothing changed, and telling the user when a run failed."
date: 2027-01-07
slug: scheduled-agents-per-user-timetable
tags: [ai, postgres, typescript, architecture]
---

<p class="lede">"Every Monday at 9, summarize what changed in my repositories." "Each morning, check these five pages and tell me if a price moved." Scheduled agents are a feature users pay for, because the value arrives without them asking. They are also the feature most likely to burn money while nobody is watching. This post builds them with that in mind.</p>

## What is different about a scheduled run

A chat request has a user waiting, a browser that can disconnect, and a person who notices when the answer is wrong. A scheduled run has none of that:

- Nobody watches it, so a loop that goes wrong keeps going until a limit stops it.
- It runs for many users at the same moment unless you spread it.
- Most runs find nothing new. Running the full agent anyway is pure cost.
- When it fails, the user only notices that the email did not come.

Each point below answers one of these.

## A schedules table

```sql
create table agent_schedules (
  id            text primary key,
  user_id       text not null references users(id) on delete cascade,
  task          text not null,            -- 'weekly_repo_digest', 'price_watch', ...
  config        jsonb not null,           -- what to watch, where to send it
  timezone      text not null,            -- 'Asia/Seoul', from the user's settings
  cron          text not null,            -- '0 9 * * 1'
  next_run_at   timestamptz not null,
  last_run_at   timestamptz,
  last_status   text,                     -- ok | skipped | failed
  fail_count    integer not null default 0,
  paused        boolean not null default false
);
create index due_schedules on agent_schedules (next_run_at) where not paused;
```

Store the user's time zone and compute `next_run_at` in it. "Monday 9:00" means 9:00 where the user is, including after a daylight saving change. Use a cron library that supports time zones rather than adding hours by hand.

`task` names a fixed kind of job, and `config` holds its parameters. Do not store a free-form prompt as the schedule: a fixed task type means a reviewed system prompt, a known tool list and a known cost range.

## A worker that claims due rows

Run a worker every minute (a cron job, a queue consumer, a platform scheduler) that claims what is due:

```sql
with due as (
  select id from agent_schedules
  where not paused and next_run_at <= now()
  order by next_run_at
  limit 20
  for update skip locked
)
update agent_schedules s
set next_run_at = now() + interval '10 minutes'   -- lease: if this worker dies, the row comes back
from due where s.id = due.id
returning s.*;
```

`for update skip locked` lets several workers run side by side without taking the same row, the same pattern as [background agent jobs](/blog/background-agent-jobs-postgres-skip-locked/). The ten-minute lease means a crashed worker does not lose the run: the row becomes due again. When the run finishes, set the real next time from the cron expression and the time zone.

## Spread the load

If a thousand users pick "Monday 9:00", a thousand runs start in the same minute. That hits your rate limits at Anthropic, your database, and every external API your tools call.

Add a stable offset per schedule:

```ts
function jitterMinutes(scheduleId: string, spread = 30) {
  return parseInt(createHash("sha256").update(scheduleId).digest("hex").slice(0, 6), 16) % spread;
}
// next_run_at = nextCronTime(cron, timezone) + jitterMinutes(id) minutes
```

Tell users the truth in the UI: "around 9:00". Hardly anyone needs a digest at exactly 9:00:00, and the same user always gets it at the same minute.

If the results do not need to arrive within minutes, consider the [Message Batches API](/blog/message-batches-claude-background-jobs/) for the model calls: half the price in exchange for asynchronous results.

## Skip when nothing changed

Most scheduled runs should end before the model is called. Do the cheap check in code first:

```ts
async function runPriceWatch(s: Schedule) {
  const pages = await fetchAll(s.config.urls);
  const hash = hashContent(pages.map(extractPrices));
  if (hash === s.config.lastHash) return { status: "skipped" as const };  // no model call
  const report = await runAgent({ userId: s.userId, system: PRICE_WATCH_PROMPT, messages: [diffMessage(s, pages)] });
  return { status: "ok" as const, report, hash };
}
```

For a digest, "nothing changed" might be "no new commits since the last run". A skipped run costs a database query instead of a model call; for many products that is the majority of runs.

## A cost cap per run

Scheduled runs need a tighter budget than chat, because nobody is there to press stop:

- **Fewer turns.** A digest needs maybe four, not twelve.
- **A dollar cap per run.** Sum the cost of each turn as you go and stop when it passes the cap. A run that hits the cap is a failed run, reported as one.
- **The user's plan cap still applies.** Scheduled runs draw from the same monthly budget as chat, checked before each turn like any request. A user should never find their chat blocked on the 20th because of a monitor they forgot.
- **A cheaper model by default.** Summaries and change reports often work well on a small model; [pick the model per task](/blog/choose-claude-model-per-route/).

Limit the number of schedules per plan too. Five monitors on the free plan is a real cost per month per user; decide that number on purpose.

## Failures the user can see

When a run fails, three things should happen:

1. `last_status = 'failed'` and `fail_count + 1`, with the error stored for you.
2. The next run happens at the normal time. Do not retry a failing run every minute.
3. After three failures in a row, pause the schedule and tell the user why, by email and in the UI: "We paused your weekly digest because we could not reach your repository. Reconnect it to continue."

Also pause schedules for users whose plan lapsed or who have not opened the product in months. A digest nobody opens is a cost with no value; an "is this still useful?" email after eight unopened digests is kinder than charging for them.

## Summary

- Fixed task types with a config, not free-form prompts.
- Store the user's time zone; compute next runs with a time-zone-aware cron library.
- Claim due rows with `skip locked` and a lease, so crashed workers lose nothing.
- Spread runs with a stable per-schedule offset; consider batches for slow results.
- Check for changes in code before calling the model.
- Cap turns and dollars per run, and keep the plan cap in force.
- Pause after repeated failures and tell the user why.

<!-- site-only -->

*Agentwright Starter checks the user's plan cap before every agent turn and records each model call in `usage_events` (`lib/billing/metering.ts`), so a scheduled run built on its `runAgent` would be metered and capped like a chat request. It has no scheduler or schedules table; that is what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
