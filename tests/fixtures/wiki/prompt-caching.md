---
title: Prompt caching
slug: prompt-caching
summary: Prompt caching is a feature of the Claude API that stores the processed form of a request's leading content, so that later requests starting with the same content are billed at a reduced rate for that part and start faster.
kind: term            # term | code
ring: 1
category: Claude API
aliases: [prompt cache, cache breakpoint]
related: [system-prompt, tokens, agent-loop, cache-read-share]
figure: prompt-caching-prefix.svg
figure_caption: A cache entry covers the request from the start up to a breakpoint.
sources:
  - title: Prompt caching
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
    read: 2026-12-10
  - title: Pricing
    url: https://platform.claude.com/docs/en/about-claude/pricing
    read: 2026-12-10
updated: 2026-12-10
---
## Overview

Many applications send the same material at the start of every request: a long system prompt, tool definitions or the earlier turns of a conversation. With prompt caching, the first request writes this prefix to a cache and later requests that begin with an identical prefix read it back.[^1]

It matters most for programs built around an [[agent-loop|agent loop]], where each request repeats everything sent before. Counting is done in tokens, and a second mention of the system prompt stays plain text.

## How it works

![A request in three parts, tools, system and messages, with the cached part bracketed up to the breakpoint](figure:request-flow.svg "One request: the app sends it, the API answers with usage figures.")

A cache write costs 1.25 times the base input price; a read costs 0.1 times.[^2]

| Figure | Meaning |
|---|---|
| `cache_creation_input_tokens` | Tokens written to the cache |
| `cache_read_input_tokens` | Tokens read from the cache, see [[usage-metering|usage metering]] |

![The client sends a request, the server calls a tool and returns the result](figure:cache-sequence.svg "Sequence of one request with a tool call.")

## Example

```ts
const share = usage.cache_read_input_tokens / (usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens + usage.output_tokens_that_make_this_line_long_on_purpose);
```

The words prompt cache inside `prompt cache` code stay plain.

## Common mistakes

- **Volatile content early in the prefix.** A timestamp in the system prompt changes the prefix on every request.
- Ignoring the [[cache-read-share]] of each request.
