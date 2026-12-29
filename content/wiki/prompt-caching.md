---
title: Prompt caching
slug: prompt-caching
summary: Prompt caching is a feature of the Claude API that stores the processed form of the leading part of a request, so that later requests beginning with the same content are billed at a reduced rate for that part and start faster.
kind: term
ring: 1
category: Claude API
aliases: [prompt cache, cache_control, cache breakpoint, cache breakpoints]
related: [tool-use, agent-loop, usage-metering, tokens, context-window, system-prompt]
figure: prompt-caching-prefix.svg
figure_caption: A cache entry covers the request from its start up to a breakpoint.
sources:
  - title: Prompt caching - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
    read: 2026-12-26
  - title: Pricing - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/pricing
    read: 2026-12-26
  - title: Rate limits - Claude API Docs
    url: https://platform.claude.com/docs/en/api/rate-limits
    read: 2026-12-10
  - title: Create a Message (response usage object) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-10
updated: 2026-12-26
---

## Overview

Many applications send the same material at the start of every request: a long [[system-prompt|system prompt]], a list of tool definitions, a reference document, or the earlier turns of a conversation. Without caching, the model processes that material again on each request and the full input price is charged each time. With prompt caching, one request writes the leading part of the prompt to a cache, and later requests that begin with an identical prefix read it back.[^1]

The feature is opt-in. It matters most for chat applications and for programs built around an agent loop, where each request repeats everything sent before and adds a little at the end.

## How it works

**Prefix order.** The API builds the cached prefix in a fixed order: `tools`, then `system`, then `messages`.[^1] A cache entry covers everything from the start of that sequence up to a marked position, the cache breakpoint. A later request hits the cache only if its content up to that position is identical. Because tools come first, editing a tool definition invalidates the cached system prompt and conversation as well; adding a new message at the end leaves the earlier parts reusable.

**Marking what to cache.** A request asks for caching in one of two ways:[^1]

- *Automatic caching*: a single `cache_control` field at the top level of the request body. The API puts the breakpoint on the last cacheable block, so it moves forward as a conversation grows.
- *Explicit breakpoints*: a `cache_control` field on individual content blocks. A request may carry up to four breakpoints, and automatic caching uses one of those slots.

When a request reaches a breakpoint, the API looks for an entry for that exact prefix. If there is none, it steps backwards one block at a time to find an entry written by an earlier request, checking at most 20 positions per breakpoint.[^1] Entries are written only at breakpoints, so the lookback finds earlier writes, not unmarked content that merely happens to be stable.

![Three consecutive requests: the first writes its prefix, the second reads it and writes turn 2, the third reads up to the end of turn 2 and writes turn 3](figure:prompt-caching-turns.svg "In a growing conversation each request reads what the previous one wrote.")

**Lifetime.** An entry lives for five minutes by default, and each read refreshes it at no extra cost. A one-hour lifetime is requested with `"ttl": "1h"`. The lifetime counts from the start of the request that writes or reads the entry, so time spent generating a long answer uses part of it.[^1]

**Minimum size.** A prefix shorter than a model-specific minimum is processed without caching, and no error is returned. On 26 December 2026 the documentation listed 512 [[tokens|tokens]] for models including Claude Opus 5.6 and 5.5, Sonnet 5.6 and 5.5, Haiku 5.5 and Fable 5.2, and between 1,024 and 4,096 tokens for several older models.[^1]

**Isolation.** Different organizations never share cache entries, even for identical prompts. On the Claude API, entries are also separated by workspace.[^1]

**Price and rate limits.** Cache writes cost more than ordinary input and reads cost less. The pricing page read on 26 December 2026 gave these multipliers of the base input price:[^2]

| Operation | Multiplier |
|---|---|
| Write, 5-minute lifetime | 1.25 × |
| Write, 1-hour lifetime | 2 × |
| Read (hit) | 0.1 × on most models; 0.05 × on Claude Opus 5.6 and 5.5 and Claude Sonnet 5.6 and 5.5; 0.025 × on Claude Fable 5.2, Fable 5.1, Mythos 5.2 and Mythos 5.1 |

By the same page, a five-minute write pays for itself after one read and a one-hour write after two. Under the default rate limits, tokens read from the cache do not count toward the input-tokens-per-minute limit, while tokens written to it do.[^3]

**Measuring it.** The `usage` object of each response reports input in three parts: `cache_creation_input_tokens` (written to the cache), `cache_read_input_tokens` (served from it) and `input_tokens` (the part after the last breakpoint). The total input of a request is the sum of the three.[^4]

## Example

Automatic caching adds one field to an ordinary Messages request. The shape below is abridged from the request examples in the Claude API documentation:[^1]

```json
{
  "model": "claude-opus-5-5",
  "max_tokens": 1024,
  "cache_control": { "type": "ephemeral" },
  "system": "You are a helpful assistant that remembers our conversation.",
  "messages": [{ "role": "user", "content": "..." }]
}
```

The following function computes what share of a request's input came from the cache. It was run with Node.js 22 on three illustrative `usage` objects (a first request that writes the cache, a follow-up that reads it, and a request whose prefix changed) and printed `0.000`, `0.943` and `0.000`:

```js
function cacheReadShare(usage) {
  const read = usage.cache_read_input_tokens ?? 0;
  const written = usage.cache_creation_input_tokens ?? 0;
  const total = usage.input_tokens + read + written;
  return total === 0 ? 0 : read / total;
}
```

A share that stays at zero across repeated requests means that something early in the prefix differs between them.

## What invalidates a cache

Some request settings are part of the cached prefix even though they are not text. The documentation lists, among others:[^1]

| Change between requests | Cached levels lost |
|---|---|
| Tool definitions (names, descriptions, parameters) | tools, system, messages |
| Web search or [[citations|citations]] toggled; speed setting changed | system, messages |
| `tool_choice` changed (for example from `auto` to `any`) | messages |
| Images added or removed anywhere | messages |
| Thinking parameters changed | messages, and on some models tools and system too |
| Effort level changed | possibly messages, and on some models tools and system too |

The table lists what can be lost, not what every change costs. In a test on 22 December 2026, changing `tool_choice` from `auto` to `any` on Claude Haiku 5.5 rewrote the cached messages, while changing it from `auto` to `none` on Claude Haiku 5.5, Opus 5.5 and Opus 5.6 kept the whole cache.

## Common mistakes

- **Volatile text early in the prefix.** A timestamp, request ID or user name in the system prompt changes the prefix on every request, so nothing after it is ever read from the cache.
- **Tool lists that vary.** Tools serialized in a different order, or a tool set assembled per user, produce a different prefix even when the content is the same.
- **A breakpoint on the changing block.** An explicit breakpoint on content that differs every time writes entries that no later request matches.
- **Prefixes below the minimum.** A short system prompt marked for caching is silently processed without it.
- **Long pauses.** With the five-minute lifetime, a user who pauses longer than that causes a fresh write on the next turn.
- **Counting only `input_tokens`.** Records that ignore the two cache fields understate both the tokens processed and the cost; see usage metering.
