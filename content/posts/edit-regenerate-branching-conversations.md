---
title: "Edit and regenerate in an agent chat: branching conversation history in Postgres"
description: "How to support editing a sent message and regenerating an answer in a Claude chat: messages as a tree with a parent id, the active branch as a path, what to do with tool calls that already ran, metering every regeneration, and keeping the prompt cache warm on the shared part of the history."
date: 2027-01-19
slug: edit-regenerate-branching-conversations
tags: [ai, postgres, typescript, nextjs]
---

<p class="lede">Users expect two buttons on a chat: edit my last message, and regenerate this answer. Both look small. Both mean the conversation is no longer a list but a tree, because the old message and the old answer should not disappear. This post stores history as a tree, sends the model one path through it, and deals with the part that makes agents harder than plain chat: tools that already did something.</p>

## A list becomes a tree

With edit and regenerate, one user message can have several answers, and one point in the conversation can have several follow-ups. Store each message as a node with a parent:

```sql
create table messages (
  id              text primary key,
  conversation_id text not null references conversations(id) on delete cascade,
  parent_id       text references messages(id),
  role            text not null check (role in ('user', 'assistant')),
  content         jsonb not null,           -- Claude content blocks, tool_use and tool_result included
  created_at      timestamptz not null default now()
);
create index messages_children on messages (conversation_id, parent_id);

alter table conversations add column active_leaf_id text;
```

- **Regenerate** adds a new assistant message with the same parent as the old one.
- **Edit** adds a new user message with the same parent as the edited one, and its answer below it.
- `active_leaf_id` is the message currently shown at the bottom. The conversation on screen is the path from the root to that leaf.

If you [store conversations append-only](/blog/store-agent-conversations-append-only/), this is the same idea with a parent pointer: nothing is overwritten, so every old version is still there.

## Read the active path

One recursive query walks from the leaf up to the root:

```sql
with recursive path as (
  select * from messages where id = $1             -- active leaf
  union all
  select m.* from messages m join path p on m.id = p.parent_id
)
select * from path order by created_at;
```

That ordered list is what you show and what you send to the model. To show "2 / 3" arrows between versions, count siblings: messages with the same parent and role.

## Tool turns belong together

In an agent, one user message can produce several stored messages: assistant with `tool_use`, user with `tool_result`, assistant with more tool calls, and the final answer. For the tree, treat that whole run as one unit:

- Regenerate replaces the whole run below the user message, not only the final text.
- Store the run's messages as a chain (each the parent of the next), and regenerate from the user message at its top.

Sending the model a path that ends in a `tool_use` without its `tool_result` is an API error, so never cut a branch in the middle of a run.

## Tools that already did something

This is the agent-specific problem. The old answer may have sent an email, created a ticket or updated a record. Regenerating does not undo that.

Rules that keep users from surprises:

- **Read-only tools** (search, lookups): regenerate freely. Running them again is harmless.
- **Acting tools**: before regenerating a run that took an action, show what it did: "The previous answer created ticket #482. Regenerating will not undo it." Better still, require [approval for actions](/blog/approval-gates-for-agent-tool-calls/), so actions happen in a separate confirmed step that regeneration never repeats on its own.
- **Idempotency keys** on acting tools, built from the conversation and the user message, so a regenerated run that tries the same action does not do it twice unless the user confirms. See [idempotent requests](/blog/idempotent-agent-requests-double-submit/).

## Every regeneration costs money

A regenerated answer is a full new run, metered like any other. Two things follow:

- Count regenerations against the user's plan normally; do not make them free, or "regenerate until good" becomes your most expensive feature.
- Track the regenerate rate per route. Frequent regenerations on one kind of question are a quality signal, as useful as a thumbs-down in your [feedback data](/blog/thumbs-feedback-agent-answers-evals/).

## The prompt cache likes this

Regenerating sends the same history as before up to the user message: the system prompt, tools and every earlier turn are an exact repeat. If you place a cache breakpoint near the end of the history, a regeneration reads almost everything from the cache. Editing the last user message is similar: everything before it is unchanged. Editing a message far back is the expensive case, because everything after the edit point is new input.

## The UI

- Show version arrows on messages with siblings.
- Switching version sets `active_leaf_id` to the newest leaf below the chosen sibling.
- New messages always continue from the active leaf.
- Keep editing to user messages; editing the assistant's answer by hand creates a history the model never wrote, which confuses later turns.

## Summary

- With edit and regenerate, history is a tree: each message has a parent.
- The conversation shown and sent is the path from the root to the active leaf.
- Treat a whole agent run as one unit; never cut between `tool_use` and `tool_result`.
- Regenerating does not undo actions: warn, gate actions, and use idempotency keys.
- Meter regenerations normally and watch the regenerate rate.
- Regenerating and editing the last message reuse the cached history.

<!-- site-only -->

*Agentwright Starter stores a conversation as one JSON message history in the `conversations` table and appends each run's messages when the run ends (`app/api/agent/route.ts`), so history is a list. Edit, regenerate and the message tree are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
