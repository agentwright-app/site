---
title: "When the agent should hand over to a human: escalation as a tool"
description: "How to let a Claude support agent hand a conversation to a person: an escalate tool with a reason and a summary, rules for when to use it, a ticket in Postgres instead of a lost chat, what the user sees while they wait, and how to measure whether the agent escalates too often or too rarely."
date: 2027-01-05
slug: agent-handoff-to-human-support
tags: [ai, llm, typescript, saas]
---

<p class="lede">An agent that answers every question will, sooner or later, answer one it should not: a refund dispute, a bug report that needs a developer, an angry customer who wants a person. The fix is not a longer system prompt full of "never". It is a way out: a tool that hands the conversation to a human, with enough context that nobody has to ask the user to repeat themselves.</p>

## Escalation is a tool call

Give the model an explicit action for "this needs a person", the same way it has actions for search or lookups. A tool is better than a phrase in the answer ("I'll forward this to our team") because your code can see it, store it and act on it.

```ts
defineTool({
  name: "escalate_to_human",
  description:
    "Hand this conversation to a human on the support team. Use it when the user asks for a person, " +
    "when the request needs an action you cannot take (refunds, account changes, legal or billing disputes), " +
    "when you have tried twice and could not solve the problem, or when the user is upset. " +
    "Do not use it for questions you can answer from the docs.",
  schema: z.object({
    reason: z.enum(["user_asked", "needs_action", "unsolved", "upset_user", "sensitive"]),
    summary: z.string().describe("Two to four sentences for the support person: what the user wants, what was tried, what is still open."),
    urgency: z.enum(["normal", "high"]),
  }),
  run: async (input, ctx) => createTicket(ctx.userId, ctx.conversationId, input),
});
```

The description carries the rules. Writing them as concrete cases ("refunds, account changes") rather than abstractions ("sensitive topics") makes the model's choices much more predictable; see [writing tool descriptions](/blog/write-tool-descriptions-claude-uses-well/).

The `summary` field is the important one. The person who picks up the ticket reads four sentences instead of a forty-message transcript, and the user does not have to explain again.

## Store a ticket, not just a message

```sql
create table support_tickets (
  id              text primary key,
  user_id         text not null references users(id),
  conversation_id text not null,
  reason          text not null,
  urgency         text not null,
  summary         text not null,
  status          text not null default 'open',   -- open | answered | closed
  created_at      timestamptz not null default now(),
  answered_at     timestamptz
);

create unique index one_open_ticket_per_conversation
  on support_tickets (conversation_id) where status = 'open';
```

The partial unique index means a model that calls `escalate_to_human` twice in one conversation creates one ticket, not two. In `createTicket`, insert with `on conflict do nothing` and return the existing ticket, so the second call still gets a useful result.

Then notify someone: an email to the support inbox, a message in your team chat, whatever your team actually reads. Send `high` urgency differently from `normal`.

## What the tool returns

The tool result tells the model what happened, so it can tell the user in its own words:

```ts
return {
  ticket: ticket.id,
  status: "created",
  reply_expected: "within one business day, by email",
  instructions: "Tell the user a person will answer by email. Do not promise a refund or a specific outcome.",
};
```

Put the promise you can keep in the result, not in the system prompt. If your support hours change, you change one string in code, and the model never invents "within the hour".

## What the user sees

After an escalation, the conversation is in a different state, and the UI should show it:

- A clear line under the answer: "A person from our team will answer by email, usually within one business day."
- The conversation stays open. The user can add details, and anything they add is attached to the ticket.
- Optionally the agent keeps helping with other questions, but it should not keep working on the escalated problem in parallel; two answers to one refund question is worse than one.

Do not hide the escalate option behind the model alone. A visible "Talk to a person" link that calls the same `createTicket` function is what users look for when they are already annoyed.

## Things the agent must not do before escalating

Some actions should never be the model's decision, and an escalation path makes it easier to keep them out of its hands:

- Refunds, credits and plan changes go through a person or an [approval gate](/blog/approval-gates-for-agent-tool-calls/), never a tool the model can call on its own.
- Anything that needs identity verification: the model cannot verify who it is talking to.
- Legal, medical or financial advice beyond your docs.

If the model has no tool for these, it cannot do them. The escalate tool gives it something to do instead of improvising.

## Measure both directions

Escalation can be wrong in two ways, and you need numbers for both:

```sql
-- How often, and why
select reason, count(*) as tickets,
       round(100.0 * count(*) / (select count(distinct conversation_id) from conversations_this_month), 1) as pct_of_conversations
from support_tickets
where created_at >= date_trunc('month', now())
group by reason order by tickets desc;
```

- **Too often:** read tickets where support answered with a link to the docs. Each one is a case for your [evals](/blog/evals-for-claude-agents-typescript/) ("this question should be answered, not escalated") and maybe a missing docs page.
- **Too rarely:** look at conversations with a thumbs-down, a long back-and-forth, or words like "refund", "cancel" or "person" and no ticket. Those are the escalations that did not happen.

Ask your support person, once a month, which summaries were useful and which were not. That feedback goes straight into the tool description.

## Summary

- Make escalation a tool with a reason, a summary and an urgency.
- Write the rules for when to escalate as concrete cases in the tool description.
- Store a ticket with one open ticket per conversation, and notify a real inbox.
- Return what the user may be promised from the tool, not from the prompt.
- Show the escalated state in the UI and offer a visible "Talk to a person" link.
- Keep refunds and account changes away from the model entirely.
- Track tickets by reason, and review both unnecessary and missing escalations.

<!-- site-only -->

*Agentwright Starter defines tools with `defineTool` in `lib/agent/tools.ts` (a zod schema checked before `run` is called) and stores conversations per user in Postgres. It ships no support tickets or escalation tool; this post shows how you would add one. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
