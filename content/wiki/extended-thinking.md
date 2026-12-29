---
title: Extended thinking
slug: extended-thinking
summary: Extended thinking is a Claude API feature in which the model reasons in separate thinking blocks before its answer. The reasoning is billed as output tokens, may be hidden from the response, and must be passed back unchanged during tool use.
kind: term
ring: 1
category: Claude API
aliases: [adaptive thinking, thinking block, thinking blocks, thinking tokens, budget_tokens, interleaved thinking]
related: [tool-use, agent-loop, prompt-caching, usage-metering, streaming-responses, context-window]
figure: extended-thinking-blocks.svg
figure_caption: Thinking arrives as its own block, ahead of the answer or tool call it led to.
sources:
  - title: Thinking - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking
    read: 2026-12-29
  - title: Adaptive thinking - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/adaptive
    read: 2026-12-29
  - title: Extended thinking reference (manual mode) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/extended-thinking/reference
    read: 2026-12-29
  - title: Claude 3.7 Sonnet and Claude Code - Anthropic (24 February 2025)
    url: https://www.anthropic.com/news/claude-3-7-sonnet
    read: 2026-12-15
  - title: Claude Developer Platform release notes - Claude API Docs
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-29
  - title: "Chain-of-Thought Prompting Elicits Reasoning in Large Language Models (Wei and others, arXiv:2201.11903)"
    url: https://arxiv.org/abs/2201.11903
    read: 2026-12-15
  - title: Thinking blocks (send thinking blocks back) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/reference/blocks
    read: 2026-12-29
  - title: Thinking with tool use - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/reference/tool-use
    read: 2026-12-29
  - title: Thinking context and caching - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/reference/context-and-caching
    read: 2026-12-29
  - title: Thinking configuration (thinking types by model) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/reference/configuration
    read: 2026-12-29
  - title: Thinking pricing - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/pricing
    read: 2026-12-29
  - title: Refusal categories (reasoning extraction) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/reference/categories
    read: 2026-12-29
updated: 2026-12-29
publish: 2026-12-18
---

## Overview

A model that answers in one pass has to put any intermediate work into the answer itself or skip it. With thinking turned on, Claude first works through the problem in its own words (restating the task, trying approaches, checking intermediate results) and only then writes the response. The documentation says that tasks with several steps, such as debugging, analysis and agent work, gain the most.[^1]

The reasoning is returned in `thinking` content blocks that come before the `text` or `tool_use` blocks, separate from the answer. It is not free: thinking tokens are billed as output tokens even when their text is not returned, and they count towards `max_tokens`.[^1] The feature began as *extended thinking* with a fixed token budget; on current models it is *adaptive*, with the model deciding per request whether and how much to think.[^2][^3]

## How it works

### Modes

The request's `thinking` object selects a mode. The documentation's per-model table on 29 December 2026 included these rows, and test requests on that day behaved as it says:[^10]

| Model | No `thinking` field | `"adaptive"` | `"enabled"` with `budget_tokens` | `"disabled"` |
|---|---|---|---|---|
| Claude Opus 5.6 | adaptive | adaptive | 400 error | 400 error |
| Claude Sonnet 5.6 | adaptive | adaptive | 400 error | 400 error |
| Claude Opus 5.5 | adaptive | adaptive | 400 error | 400 error |
| Claude Sonnet 5.5 | adaptive | adaptive | 400 error | 400 error (`"between_tools"` turns off up-front thinking) |
| Claude Haiku 5.5 | adaptive | adaptive | 400 error | off, at effort `high` or below |
| Claude Opus 4.6 | off | adaptive | extended (deprecated) | off |
| Claude Opus 4.5 | off | 400 error | extended | off |

**Manual mode** (`type: "enabled"`) sets `budget_tokens`, at least 1,024 and normally below `max_tokens`; the budget is a target rather than a strict cap. The documentation now calls it deprecated: Claude Opus 4.6 and Sonnet 4.6 still accept it, models numbered 4.7 or higher reject it with a 400 error, and on Claude Opus 4.5, Sonnet 4.5 and Haiku 4.5 it is the only mode.[^3] **Adaptive mode** has no budget. The model judges each request, so a simple question may get no thinking block at all, and the documentation warns against code that assumes every assistant turn starts with one.[^2] The main control is the [[effort-parameter|effort level]], `output_config.effort` (`low`, `medium`, `high`, `xhigh` or `max`, with the available levels and the default varying by model);[^2] `max_tokens` remains the hard limit on thinking and answer together.[^11]

### What comes back

Each thinking block carries a `signature`, an encrypted copy of the full reasoning. The visible text is never the raw chain of thought: with `display: "summarized"` it is a summary written by a different model,[^7] and with `display: "omitted"`, the default on Claude Opus 4.7, Opus 4.8 and the Claude 5 models, the `thinking` field is empty.[^10] Both are billed the same, for the full reasoning. `usage.output_tokens_details.thinking_tokens` reports how much of `output_tokens` was reasoning; `output_tokens` stays the billed total.[^11] On Claude Opus 5.6 and Sonnet 5.6 a requested summary does not stream while the model thinks; it arrives after the reasoning in its block has ended.[^7]

![A tool-use turn over two requests: the first response holds a thinking block and a tool_use block; the application sends both back unchanged with the tool_result; the second response may think again before the final text](figure:extended-thinking-tool-turn.svg "Within a tool-use turn, thinking blocks travel back to the API with the tool results.")

### Tool use

A tool-use loop counts as one assistant turn. When the application returns tool results, it must pass every thinking block from the assistant message back complete and unmodified.[^8] The documentation states that editing, reordering or dropping part of a run of blocks returns a 400 error,[^7] and that dropping all of them loses the reasoning even when there is no error.[^8] Not every change is caught: in a test on 22 December 2026 with single thinking blocks, a changed or missing `signature` was rejected with a 400 error, but edited summary text beside an intact signature was accepted on Claude Opus 5.6, Sonnet 5.5 and Haiku 5.5. The application therefore has to preserve the blocks itself. With adaptive thinking the model can also think between tool calls (*interleaved thinking*) without any header.[^1] Forced tool use (`tool_choice` of `any` or `tool`) returns a 400 error in manual mode, and some models do not support it at all.[^8] In a test on 29 December 2026, Claude Opus 5.6, Opus 5.5, Sonnet 5.6, Sonnet 5.5, Fable 5.2 and Fable 5.1 rejected it on every request, while Claude Haiku 5.5, Opus 5 and Sonnet 5 accepted it.

### Cost, cache and context

Changing the thinking mode, the budget or the top-level effort level between requests can invalidate prompt-cache breakpoints, because these settings are rendered into the prompt; the documentation advises keeping them stable for a conversation.[^9][^11] The effect of effort depends on the model: on Claude Opus 5, Sonnet 5 and Fable 5 and earlier models a change can lose the cached tools and system prompt as well as the messages, while on other models it can lose only the messages.[^9] When thinking is active, the API also adds a system prompt of its own.[^11] Earlier turns' thinking blocks stay in the context window and are billed as input on current models, and are stripped automatically on older ones such as Claude Haiku 4.5.[^9]

![A bar for one request's max_tokens: billed thinking tokens and billed answer tokens share it; underneath, what the response shows: an empty or summarized thinking block and the full answer](figure:extended-thinking-budget.svg "Thinking and answer share max_tokens; the bill counts all the reasoning, not what is shown.")

## Example

The script below reads a response in the documented shapes (an omitted thinking block before a tool call, with a usage breakdown) and checks, before the next request, that the thinking blocks are passed back as received. It was run with Node.js 22; no API was called.

```js
function readThinking(response) {
  const thinking = response.content.filter((b) => b.type === "thinking");
  const shown = thinking.filter((b) => b.thinking !== "").length;  // empty text means display "omitted"
  const used = response.usage.output_tokens_details?.thinking_tokens ?? 0;
  return {
    thinkingBlocks: thinking.length,
    shownAsText: shown,
    billedThinking: used,
    billedRest: response.usage.output_tokens - used,               // output_tokens includes thinking
  };
}

function checkPassedBack(original, sentContent) {                  // before sending the next request
  const sig = (blocks) => blocks.filter((b) => b.type === "thinking").map((b) => b.signature).join("|");
  return sig(original.content) === sig(sentContent) ? "ok" : "thinking blocks changed or dropped";
}

const response = {
  stop_reason: "tool_use",
  content: [
    { type: "thinking", thinking: "", signature: "EosnCkYICxIM..." },
    { type: "tool_use", id: "toolu_1", name: "get_invoice", input: { id: 1042 } },
  ],
  usage: { input_tokens: 25, output_tokens: 348, output_tokens_details: { thinking_tokens: 312 } },
};

console.log(readThinking(response));
console.log(checkPassedBack(response, response.content));
console.log(checkPassedBack(response, response.content.filter((b) => b.type !== "thinking")));
```

Saved as an `.mjs` file and run, it prints:

```text
{
  thinkingBlocks: 1,
  shownAsText: 0,
  billedThinking: 312,
  billedRest: 36
}
ok
thinking blocks changed or dropped
```

Of 348 billed output tokens, 312 were reasoning that the response did not show. The last line is the common bug of keeping only the tool call when building the next request.

## Common mistakes

- **Sizing `max_tokens` for the answer alone.** Thinking counts towards it; a limit that suits a plain reply often ends in `stop_reason: "max_tokens"` once the model thinks.[^11]
- **Metering visible text.** The bill covers the full reasoning, not the summary or the empty omitted block.[^11]
- **Dropping or editing thinking blocks during tool use.** They must go back unchanged.[^8]
- **Expecting a thinking block on every turn.** Adaptive mode may skip it.[^2]
- **Switching effort or mode mid-conversation.** It can cost the prompt cache; the documentation suggests per-message steering instead.[^2]
- **Sending `budget_tokens` to a current model.** Claude 4.7 and later reject manual mode.[^3]
- **Asking for the reasoning in the answer text.** Some models refuse such requests with the `reasoning_extraction` category; the thinking blocks are the documented place for it.[^12]

## History

Prompting a model to write out intermediate steps before an answer, called [[chain-of-thought|chain-of-thought]] prompting, was studied by Wei and others in a paper first submitted on 28 January 2022.[^6] Extended thinking in the API is a trained, separate channel for such reasoning:

| Date | Event |
|---|---|
| 24 February 2025 | Claude 3.7 Sonnet launches with extended thinking and a user-set token budget; thinking tokens are priced as output.[^4][^5] |
| 22 May 2025 | Claude 4 models return a summary of the thinking, with the full reasoning encrypted in `signature`.[^5] |
| 5 February 2026 | With Claude Opus 4.6, Anthropic recommends adaptive thinking and deprecates manual budgets on that model.[^5] |
| 16 March 2026 | The `display` field allows thinking text to be omitted.[^5] |
| 21 December 2026 | Claude Opus 5.6 and Sonnet 5.6 launch with thinking always on; their summaries arrive after the reasoning ends.[^5] |
