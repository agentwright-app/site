---
title: Context window
slug: context-window
summary: The context window of a language model is the maximum amount of text, measured in tokens, that the model can take into account in one request, counting both the input it receives and the output it generates.
kind: term
ring: 2
category: Language models
aliases: [context windows, context length, context limit]
related: [tokens, prompt-caching, agent-loop, system-prompt, tool-use]
figure: context-window-budget.svg
figure_caption: Everything in a request, and the reply, shares one token budget.
sources:
  - title: Context windows - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/context-windows
    read: 2026-12-26
  - title: Glossary (Context window) - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/glossary
    read: 2026-12-10
  - title: Token counting - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/token-counting
    read: 2026-12-10
  - title: Rate limits - Claude API Docs
    url: https://platform.claude.com/docs/en/api/rate-limits
    read: 2026-12-10
  - title: Create a Message - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-10
  - title: Handle tool calls - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls
    read: 2026-12-10
  - title: Models overview - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/models/overview
    read: 2026-12-26
updated: 2026-12-26
---

## Overview

A model's context window acts as its working memory for one request. Anthropic's documentation distinguishes it from the training data: the window holds only what is sent with the request and what the model writes in reply.[^2] The Messages API receives the earlier turns of a conversation in each request's `messages` parameter,[^5] so a multi-turn conversation is continued by sending the history again, and the input grows with every turn until it approaches the limit.[^1]

Size is not the only concern. The same documentation notes that accuracy and recall decline as the number of tokens grows, an effect it calls *context rot*, so what is placed in the window matters as much as how much room there is.[^1]

## How it works

### What occupies the window

Everything in a request counts towards the window: the system prompt, every message (including tool results, images and documents) and the tool definitions. The output generated for the turn counts as well, including any thinking.[^1] Whether thinking blocks from earlier assistant turns keep occupying space depends on the model: newer Claude models keep them by default, while older ones have them stripped automatically when they are sent back.[^1]

![Three rows for three turns. Each row's input bar is longer than the previous one because it contains all earlier turns; the third row's output bar crosses the window limit line and is cut off.](figure:context-window-turns.svg "Each turn resends the history, so input grows until output no longer fits.")

Prompt caching does not free space. Cached prefixes still occupy the window; caching changes what those tokens cost, not whether they count.[^1]

### Sizes

As of 26 December 2026, the models the documentation lists as latest (Claude Fable 5.2, Opus 5.6, Sonnet 5.6 and Haiku 5.5) have a 1M-token context window on the Claude API, as do the other models from Claude 4.6 on; the Claude 4.5 models have 200k. A single request to a 1M-token model can generate up to 128k output tokens.[^7] Large attachments can hit separate request-size limits before the token limit is reached.[^1]

### What happens at the limit

| Situation | Behaviour on the Claude API[^1] |
|---|---|
| The input alone exceeds the window | 400 `invalid_request_error` ("prompt is too long") |
| Input plus `max_tokens` exceeds the window (Claude 4.5 and newer) | request accepted; if generation reaches the limit it stops with `stop_reason: "model_context_window_exceeded"` |
| Same, on earlier models | validation error, unless a beta header opts in to the newer behaviour |

The token counting endpoint estimates the input size of a request before it is sent, which allows an application to check the fit in advance.[^3]

### Managing a growing context

Common strategies are to drop or summarize older turns, clear old tool results, and keep large reference material outside the window until it is needed. The Claude API documents server-side compaction, which summarizes earlier parts of a conversation so that it can continue past the limit (in beta for Claude 4.6 and later models), and context editing, which can clear old tool results and thinking blocks.[^1]

## Example

The following self-contained Node.js function trims a conversation from the oldest end, one user–assistant exchange at a time, until the system prompt, the remaining turns and the reserved output budget fit. A crude character-based counter stands in for a real one such as a counting endpoint.

```js
function fitToWindow({ system, turns, maxTokens, window, countTokens }) {
  const fixed = countTokens(system) + maxTokens;
  let kept = [...turns];
  const total = () => fixed + kept.reduce((n, t) => n + countTokens(t.content), 0);
  while (total() > window && kept.length > 1) {
    kept = kept.slice(2); // remove one user turn and the assistant reply after it
  }
  if (total() > window) throw new Error("the last message alone does not fit");
  return { kept, used: total() };
}

const fakeCount = (text) => Math.ceil(text.length / 4);
const turns = [];
for (let i = 1; i <= 6; i++) {
  turns.push({ role: "user", content: "q".repeat(4000) });
  turns.push({ role: "assistant", content: "a".repeat(8000) });
}
turns.push({ role: "user", content: "final question" });

const { kept, used } = fitToWindow({
  system: "s".repeat(2000), turns, maxTokens: 4000, window: 12000, countTokens: fakeCount,
});
console.log(turns.length, kept.length, used, kept[0].role);
```

It prints `13 5 10504 user`: of thirteen messages, the last two exchanges and the final question are kept, and the trimmed history still begins with a user turn, as the Messages API's alternating turns expect. In an agent that uses tools, a cut must also keep each `tool_use` block together with its `tool_result`.

## Common mistakes

- **Budgeting only for the input.** The output, including thinking, shares the same window, so a request needs room for `max_tokens` as well.[^1]
- **Assuming caching saves space.** Cached tokens are cheaper but still count towards the window.[^1]
- **Filling the window because it is large.** Long contexts can lower accuracy and recall, and every resent token is paid for again on each turn.[^1]
- **Treating rate limits as the same thing.** Per-minute token limits are separate from the per-request context window, and only uncached input counts towards the input rate limit.[^4]
- **Trimming in the middle of a tool exchange.** Removing a `tool_use` block but keeping its result, or the reverse, produces an invalid conversation; each tool result must answer a tool call in the preceding assistant turn.[^6]
