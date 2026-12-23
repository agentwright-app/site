---
title: "An audit log for agent actions: who asked, which tool ran, what changed"
description: "How to keep an audit log for a Claude agent that takes actions in a customer's account: what belongs in it (and what does not), one append-only table, writing the entry in the same transaction as the action, showing it to customers, retention, and why a debug trace is not an audit log."
date: 2027-01-13
slug: audit-log-agent-tool-actions
tags: [ai, postgres, security, saas]
---

<p class="lede">The first business customer asks a question your chat history cannot answer: "Which actions did the agent take in our account last month, and who asked for them?" Once an agent can change things (send an email, update a record, create an issue), you need a record of every change that is complete, readable by the customer, and impossible to edit quietly. That is an audit log, and it is a different thing from your debug traces.</p>

## Audit log versus trace

You may already [trace agent runs](/blog/trace-claude-agent-runs-postgres/): every model call, tool call, timing and token count, for debugging. An audit log has a different reader and different rules:

| | Trace | Audit log |
|---|---|---|
| Reader | Your team | The customer, and their auditor |
| Contents | Everything, including prompts | Actions with effects, in plain terms |
| Retention | Days to weeks | Months to years, by contract |
| Changes | Can be sampled, trimmed, deleted | Append only |

Keep them separate. A trace full of prompts and model output is too noisy for a customer and may hold data you do not want to keep for years. The audit log holds only what was done.

## What goes in

An entry for every tool call that changes something outside the conversation. Reads usually do not need an entry; a search over the customer's documents changes nothing. Writes always do: sending, creating, updating, deleting, inviting, paying.

Each entry answers five questions:

- **Who asked?** The signed-in user whose request started the run, or the integration or schedule for runs nobody started by hand.
- **What happened?** The action in plain words and the tool name.
- **On what?** The object: its type and id, and a readable label.
- **Was it approved?** If an [approval gate](/blog/approval-gates-for-agent-tool-calls/) applied, who approved and when.
- **Did it work?** Success or failure, with a short reason.

And one link: the conversation and run id, so you can go from the entry to the full trace when you need to.

## One append-only table

```sql
create table audit_log (
  id            bigint generated always as identity primary key,
  org_id        text,
  user_id       text not null,
  actor         text not null,         -- 'user' | 'agent' | 'schedule' | 'integration'
  action        text not null,         -- 'email.sent', 'issue.created', 'record.updated'
  tool          text,                  -- the tool that did it, when the agent did
  object_type   text not null,
  object_id     text not null,
  object_label  text,
  approved_by   text,
  outcome       text not null check (outcome in ('success', 'failure')),
  detail        jsonb not null default '{}',   -- small: changed fields, not whole documents
  run_id        text,
  created_at    timestamptz not null default now()
);
create index audit_log_by_owner on audit_log (coalesce(org_id, user_id), created_at desc);

revoke update, delete on audit_log from app_user;
```

The last line matters most. Your application's database role can insert and read, but not change or delete. A bug, or someone with access to the app, cannot rewrite history. Retention cleanup runs as a separate role with its own job.

Keep `detail` small: which fields changed and their new values, the recipient of an email, the title of a created issue. Not the full email body or document. If the customer needs the full content, it lives in their own system, where the action put it.

## Write the entry with the action

An audit entry that can be missing is not an audit log. For actions in your own database, write the entry in the same transaction as the change:

```ts
async function updateRecord(ctx: ToolContext, input: UpdateInput) {
  return db.transaction(async (tx) => {
    const before = await tx.query.records.findFirst({ where: and(eq(records.id, input.id), eq(records.ownerId, ctx.ownerId)) });
    if (!before) throw new ToolError("Record not found.");
    await tx.update(records).set(input.fields).where(eq(records.id, input.id));
    await tx.insert(auditLog).values({
      userId: ctx.userId, orgId: ctx.orgId, actor: "agent", action: "record.updated", tool: "update_record",
      objectType: "record", objectId: input.id, objectLabel: before.title,
      outcome: "success", detail: { fields: Object.keys(input.fields) }, runId: ctx.runId,
    });
  });
}
```

Either both happen or neither does.

For actions in an outside system (sending an email, creating a GitHub issue), there is no shared transaction. Write the entry right after the call returns, with the outcome, and record failures too. If your process can die between the call and the entry, write a `pending` entry before the call and complete it after; a pending entry that never completes is itself useful information.

## Wrap it once, in the tool layer

Do not rely on each tool remembering to write its entry. Mark tools that act, and let the tool runner write the entry for every call:

```ts
defineTool({
  name: "send_email",
  audit: { action: "email.sent", object: (input) => ({ type: "email", id: input.to, label: input.subject }) },
  // ...
});
```

The runner writes the success or failure entry around `run`. New tools that act cannot be added without an `audit` field if your tests check that every tool is either marked read-only or has one, in the same way you might test that [tool definitions stay sorted](/blog/write-tool-descriptions-claude-uses-well/).

## Show it to the customer

An audit log nobody can see only helps you. Give account owners a page: newest first, filter by user, action and date, and export to CSV. Write each row as a sentence:

> 12 Jan 14:03 · Agent, asked by Mina Park · Created issue "Login fails on Safari" in acme/web · Approved by Mina Park

That sentence is what customers paste into their own reports. It is also the fastest way for your support team to answer "did the agent do that?"

## Retention and deletion

Decide retention up front and write it down: for example 12 months by default, longer on a plan that needs it. A nightly job, under the separate cleanup role, deletes older rows.

When a user asks for their data to be deleted, the audit log is a special case: it may record actions in an organization's account that the organization needs to keep. A common approach is to keep the entries and replace personal fields (name, email) with a stable pseudonym. Check what your own terms and the applicable law require, and handle it in the same place as your [data export and deletion](/blog/export-delete-user-data-ai-saas/).

## Summary

- An audit log is for customers and auditors; keep it separate from debug traces.
- Log every tool call that changes something: who asked, what, on what, approval, outcome.
- One append-only table; the app's role cannot update or delete it.
- Write the entry in the same transaction as the change, or right after an outside call.
- Wrap logging in the tool runner, and test that every acting tool is marked.
- Show a readable, exportable log to account owners.
- Set retention up front and pseudonymize instead of deleting where the log must stay.

<!-- site-only -->

*Agentwright Starter's tools are registered in one place (`defineTool` in `lib/agent/tools.ts`) and run by one loop (`lib/agent/loop.ts`), which is where an audit wrapper would go. Its one example tool, `get_time`, only reads, and it ships no audit log table. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
