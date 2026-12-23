---
title: "Sharing an agent conversation by link: snapshots, unguessable ids and what to leave out"
description: "How to let users share a Claude conversation with a public link without leaking anything: a frozen snapshot instead of a live view, random share ids, stripping tool results and internal data, noindex by default, revoking links, and continuing a shared conversation as your own."
date: 2027-01-18
slug: share-agent-conversations-public-links
tags: [ai, nextjs, security, saas]
---

<p class="lede">"Share this chat" is one of the cheapest growth features an AI product can have: every shared link shows a real answer to someone who has never seen the product. It is also a way to publish data that was never meant to leave the account: tool results with customer records, file contents, internal ids. This post builds sharing that shows the conversation and nothing else.</p>

## Share a snapshot, not the conversation

A shared link should show the conversation as it was when the user clicked Share. Not a live view of a conversation that keeps growing, where later private messages would appear on a public page.

```sql
create table shared_conversations (
  id              text primary key,             -- random, unguessable
  conversation_id text not null,
  user_id         text not null references users(id) on delete cascade,
  title           text not null,
  messages        jsonb not null,               -- the cleaned snapshot
  created_at      timestamptz not null default now(),
  revoked_at      timestamptz
);
```

Sharing again later creates a new snapshot (or replaces the old one, if you prefer one link per conversation). The original conversation stays private and unchanged.

## Unguessable ids

The share id is the only thing protecting the page, so it must not be guessable. Not the conversation id, not a sequence number:

```ts
import { randomBytes } from "node:crypto";
const shareId = randomBytes(16).toString("base64url"); // 128 bits
```

## Clean the snapshot

Copy only what a reader needs to understand the exchange:

```ts
function snapshot(messages: Anthropic.MessageParam[]) {
  return messages.flatMap((m) => {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    const text = blocks.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n\n");
    const tools = blocks.filter((b) => b.type === "tool_use").map((b) => (b as Anthropic.ToolUseBlockParam).name);
    if (!text && !tools.length) return [];          // a user turn that only carried tool results
    return [{ role: m.role, text, tools: m.role === "assistant" ? tools : undefined }];
  });
}
```

What is left out, and why:

- **Tool results.** They hold raw data from the user's account: database rows, documents, search hits. The answer that quotes what matters is enough.
- **Tool inputs.** They can contain ids, emails or queries over private data. Show "Used: search_docs" as a label instead.
- **Attachments.** Files and images stay private unless the user explicitly includes them.
- **System prompt and hidden context.** Never part of a share.
- **Thinking blocks**, if you use extended thinking.

Then show the user a preview of exactly what the page will contain before the link is created. If you [redact personal data](/blog/redact-personal-data-before-claude/) before it reaches the model, run the same redaction over the snapshot text; an email address the user typed is still in their own message.

## The public page

- **`noindex` by default.** Add `<meta name="robots" content="noindex">` unless the user chooses to make the page discoverable. Most people sharing a chat with a colleague do not want it in search results.
- **No account data on the page.** Show the conversation title, the date and the product name; not the user's name or email unless they opt in.
- **Static and cacheable.** A snapshot does not change, so the page can be cached; check `revoked_at` on each request or purge the cache on revoke.
- **A clear call to action.** "Try it yourself" with a link to sign up. This is the growth part, so make it visible but not pushy.

## Revoking

Users must be able to list their shared links and turn each one off. Set `revoked_at` and return 404 for revoked or unknown ids, the same response for both, so nobody can probe which links once existed. Delete shares when the user deletes the conversation or their account, together with the rest of their [exported and deleted data](/blog/export-delete-user-data-ai-saas/).

## Continue from a shared conversation

A reader who signs up may want to continue the conversation. Copy the snapshot's text messages into a new conversation in their account. Only the text was shared, so only the text comes along: no tool results, no files, nothing from the original user's account. The model gets the visible exchange as context, which is usually enough.

## Abuse

Public pages with model output can be used to host spam or harmful content under your domain. Rate-limit share creation per user, let readers report a page, and keep the ability to revoke any share as an admin. A `noindex` default also takes away most of the reason to abuse it for search spam.

## Summary

- Share a frozen snapshot, never a live conversation.
- Use random 128-bit share ids.
- Keep only text and tool names; leave out tool results, inputs, files and system prompts.
- Show a preview before the link is created, and redact the snapshot.
- `noindex` by default, no account data, a clear "try it" link.
- Let users revoke; return 404 for revoked and unknown ids alike.
- A reader who continues gets only the shared text.

<!-- site-only -->

*Agentwright Starter stores each conversation per user as a JSON message history in the `conversations` table (`lib/db/schema.ts`), loaded only for the signed-in user in `app/api/agent/route.ts`. It has no sharing; the snapshot table and public page are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
