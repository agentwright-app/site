---
title: "Database migrations without downtime for a Next.js and Drizzle app"
description: "How to change a Postgres schema under a live Next.js app without errors during the deploy: expand and contract in separate releases, additive migrations first, backfills in batches, indexes built concurrently, lock timeouts, and the order of migration and deploy on platforms that run old and new code side by side."
date: 2027-01-26
slug: zero-downtime-migrations-drizzle-postgres
tags: [postgres, nextjs, typescript, devops]
---

<p class="lede">During a deploy, old and new versions of your app run at the same time for a while: old serverless instances finish their requests, new ones start. If the migration in that deploy renames a column, one of the two versions breaks. For a product with long-running streaming requests, "a while" can be minutes. This post is the routine that makes schema changes boring: every release works with the schema before and after it.</p>

## The one rule

**Every migration must work with the code that is currently running and with the code you are about to deploy.**

That rules out a few common changes in a single step: renaming a column, dropping a column that code still reads, adding a `not null` column without a default, changing a column's type. Each of them is still possible, in several steps.

## Expand, then contract

Split a breaking change into releases:

1. **Expand.** Add the new thing next to the old one. Nothing breaks, because nothing uses it yet.
2. **Migrate code.** Deploy code that writes both and reads the new one, with a fallback to the old.
3. **Backfill.** Copy old data into the new shape.
4. **Contract.** Once no running code uses the old thing, remove it.

Renaming `users.plan` to `users.plan_id` becomes:

```sql
-- release 1: expand
alter table users add column plan_id text;
```

```ts
// release 2: write both, read new with fallback
await db.update(users).set({ plan: next, planId: next }).where(eq(users.id, id));
const plan = row.planId ?? row.plan;
```

```sql
-- release 3: backfill (in batches, below), then
alter table users alter column plan_id set not null;
-- release 4: contract, after release 3 is fully live
alter table users drop column plan;
```

Four small releases instead of one risky one. Each can be rolled back on its own.

## Additive changes are safe in one step

Many changes need no ceremony:

- A new table.
- A new nullable column, or one with a constant default (Postgres adds it without rewriting the table).
- A new index, built concurrently.

Most migrations in a growing product are like this. Save the multi-step routine for the ones that remove or rename.

## Backfill in batches

A single `update ... set plan_id = plan` on a large table holds locks and builds a long transaction. Update in batches instead:

```sql
update users set plan_id = plan
where id in (select id from users where plan_id is null limit 5000);
-- repeat until 0 rows updated
```

Run it from a script, not from the migration file, so the deploy is not blocked by a long backfill and you can pause it.

## Indexes: concurrently

`create index` blocks writes to the table while it builds. `create index concurrently` does not:

```sql
create index concurrently if not exists usage_events_user_month on usage_events (user_id, created_at);
```

It cannot run inside a transaction. Many migration tools wrap each migration in one, so check how yours runs it. With Drizzle Kit, a generated migration is plain SQL you can edit before it is applied; put a concurrent index in its own migration file, and confirm that your migration runner executes it outside a transaction, or run that statement separately.

Usage tables in an AI product grow fast, one row per model call, so this matters sooner than you think.

## Set a lock timeout

Even a quick `alter table` needs a brief exclusive lock. If a long query holds the table, your migration waits, and every new query waits behind it. Fail fast instead:

```sql
set lock_timeout = '5s';
alter table users add column plan_id text;
```

If it times out, retry a moment later. A failed migration is better than an app frozen behind one.

## Order: migrate, then deploy

For expand steps, apply the migration before the new code goes live; the old code ignores the new column. For contract steps, deploy the code that stops using the old column first, wait until no old instances are left, then run the migration.

On serverless platforms, "no old instances left" includes requests that started before the deploy. Long [streaming agent runs](/blog/resume-agent-stream-after-disconnect/) can last minutes, so leave a margin before a contract migration, or run contracts with the next release rather than right after the deploy.

## Never edit an applied migration

Once a migration has run anywhere outside your laptop, it is history. Fixing it means a new migration. Editing an applied file leaves environments with different schemas under the same migration name, which is the hardest kind of bug to find.

## Summary

- Every migration works with the running code and the code about to deploy.
- Expand, migrate code, backfill, contract, in separate releases.
- New tables, nullable columns and concurrent indexes are safe in one step.
- Backfill in batches from a script.
- Build indexes concurrently, outside a transaction.
- Set a `lock_timeout` and retry instead of blocking.
- Migrate before deploying for expands; deploy first and wait for contracts.
- Never edit an applied migration.

<!-- site-only -->

*Agentwright Starter uses Drizzle with SQL migrations in `drizzle/` (`npm run db:generate`, then `npm run db:migrate`), and its `AGENTS.md` tells coding agents never to edit an applied migration but to generate a new one. Migration `drizzle/0004_lemonsqueezy_subscriptions.sql` is an example of a purely additive release. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
