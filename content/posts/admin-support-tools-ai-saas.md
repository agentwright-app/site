---
title: "Support tools for an AI SaaS admin: look up a user, read a run, adjust a limit"
description: "The small admin panel an AI product needs once customers write in: finding a user and their plan, reading one agent run step by step, the cost of a conversation, granting extra allowance with an expiry, and doing all of it with access checks and a log instead of database queries by hand."
date: 2027-01-21
slug: admin-support-tools-ai-saas
tags: [saas, nextjs, postgres, security]
---

<p class="lede">The first support emails for an AI product are always the same few: "it stopped working", "why did it say that", "I hit my limit, can you help", "I was charged but my plan did not change". Answering them with SQL in a production database works for a week and is a risk every time. This post is the admin panel you need instead: five screens, each answering one of those emails.</p>

## Who may use it

Access first. Keep admins in configuration or a table, check on every admin route on the server, and never rely on a hidden link:

```ts
export async function requireAdmin() {
  const user = await requireUser();
  const admins = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!admins.includes(user.email.toLowerCase())) throw new Forbidden();
  return user;
}
```

Every admin action that changes something writes a log entry with the admin, the target user and what changed. That log is how you answer "who gave this account free usage?" a month later, and it works like an [audit log for agent actions](/blog/audit-log-agent-tool-actions/), only for people.

## Screen 1: find a user

Search by email or id and show one summary:

- plan and its status at the billing provider (active, past due, cancelled),
- usage this month against the cap, in tokens and dollars,
- the last 10 conversations with date, model and cost,
- the last billing webhooks for this customer and how each was processed.

Most "it stopped working" emails are answered here: the cap was reached, or a payment failed and the plan dropped to free. The webhook list answers "I paid but nothing changed": you see whether the event arrived, and whether it was processed or rejected.

## Screen 2: read one run

"Why did it say that?" needs the run, not only the final answer. Show it as a timeline:

1. The user's message.
2. Each model turn: model, input and output tokens, cache reads, stop reason, duration.
3. Each tool call: name, input, result (truncated), duration, error if any.
4. The final answer.

If you [trace agent runs](/blog/trace-claude-agent-runs-postgres/), this screen is a view over the trace tables. It answers most quality questions in a minute: the search tool returned nothing, the model hit `max_tokens`, the document was too long and got cut.

Reading a customer's conversations is sensitive. Show content only when a support case needs it, log each view, and say in your privacy policy that support may read conversations to answer a request.

## Screen 3: cost of a conversation

For billing questions and for your own curiosity, show the sum per conversation and per run, from the usage table. Sorting a user's conversations by cost often reveals the problem directly: one conversation with a 300-page document pasted into every turn. The same query across all users finds [your most expensive users](/blog/find-most-expensive-users-sql/).

## Screen 4: grant extra allowance

The most common kind gesture: "you hit the cap during a demo, here is extra for this month". Do not edit the plan or delete usage rows. Add a grant:

```sql
create table allowance_grants (
  id          bigint generated always as identity primary key,
  user_id     text not null references users(id),
  extra_micro_usd bigint not null,
  reason      text not null,
  granted_by  text not null,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
```

The cap check adds active grants to the plan's limit. Grants expire on their own, so nobody has to remember to take free usage back, and the reason field makes the log readable.

## Screen 5: resend and resync

Two buttons save a lot of email:

- **Resend** the sign-in link or the receipt or licence email, to the address on file only.
- **Resync from the billing provider:** fetch the customer's current subscription through the provider's API and run it through the same code your webhook uses. If a webhook was missed, this repairs the plan with the same rules, instead of you setting the plan by hand. See [how subscriptions map to plans](/blog/sync-polar-subscriptions-to-plans/).

## What not to build

- **Impersonation** ("log in as this user"). It is powerful and risky; reading a run and a summary covers most cases. If you add it later, make it read-only, time-limited and logged.
- **Editing usage rows.** Usage is history; corrections are grants or refunds.
- **Setting a plan by hand** without the billing provider. The next webhook will undo it, and then nobody knows which is right.

## Summary

- Check admin access on the server for every route; log every change.
- One user summary: plan, billing status, usage, recent conversations, recent webhooks.
- A run timeline with tokens, tool calls and stop reasons; log content views.
- Cost per conversation, sortable.
- Extra allowance as expiring grants, not edits.
- Resend emails and resync from the billing provider through the webhook code path.

<!-- site-only -->

*Agentwright Starter has an admin page for licences (`app/admin/licenses/page.tsx`) protected by `ADMIN_EMAILS` (`lib/auth/admin.ts`), and a usage page per user (`app/usage/page.tsx`). The user, run and grant screens in this post are what you would add on the same access check. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
