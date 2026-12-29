---
title: Token counting
slug: token-counting
summary: Token counting is the Claude API's way to learn how many input tokens a request will use before it is sent. The count-tokens endpoint takes the same body as a Messages request and returns one number, input_tokens, without running the model.
kind: term
ring: 1
category: Claude API
aliases: [count tokens, count_tokens, count-tokens endpoint, token counting endpoint, Token Counting API]
related: [tokens, usage-metering, plan-caps, context-window, rate-limiting, prompt-caching]
figure: token-counting-preflight.svg
figure_caption: "One number comes back: the input tokens the request would use."
sources:
  - title: Token counting - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/token-counting
    read: 2026-12-23
  - title: Count tokens in a Message - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/count_tokens
    read: 2026-12-22
  - title: Create a Message (usage object) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-22
  - title: Context windows - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/context-windows
    read: 2026-12-23
  - title: Claude Developer Platform release notes - Claude API Docs
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-22
  - title: Define tools (tool use system prompt) - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools
    read: 2026-12-22
updated: 2026-12-24
publish: 2026-12-24
---

## Overview

A model API bills, limits and sizes requests in [[tokens]], but an application holds text, images and tool definitions, not tokens. The conversion depends on the model's tokenizer and on how the API formats the request internally, so it cannot be done exactly on the client.[^3] Anthropic's documentation names three reasons to count before sending: managing rate limits and costs, deciding which model to route a request to, and fitting prompts to a target length.[^1]

The endpoint is `POST /v1/messages/count_tokens`. It is free to use and has its own requests-per-minute limit by usage tier, separate from the limits on creating messages; the documentation lists 5,000, 10,000 and 20,000 requests per minute for the Start, Build and Scale tiers.[^1]

## How it works

### Request and response

The request body is a Messages request without the generation settings: `model`, `messages`, and optionally `system`, `tools`, `tool_choice`, `thinking`, `output_config`, `cache_control` and `speed`. There is no `max_tokens`.[^2] The response holds a single field, `input_tokens`, described as the total across the messages, the system prompt and the tools.[^2]

The guide's examples show the scale. For Claude Opus 5.6 it gives 14 tokens for the system prompt "You are a scientist" with the user message "Hello, Claude", and 403 for a one-line question with a single small `get_weather` tool definition.[^1] Published counts can drift from what the endpoint returns: the same two requests, sent to Claude Opus 5.6 on 22 December 2026, returned 22 and 400. Part of the gap between the two requests is that, when `tools` is set, the API builds a special system prompt from the tool definitions, the tool configuration and the user's own system prompt.[^6]

![Flow from top to bottom: the application builds a Messages request; it sends the same body without max_tokens to count_tokens and gets input_tokens; it checks budget and context window; then it sends the real request to the Messages API and records the usage figures from the response](figure:token-counting-flow.svg "Counting is a separate, free request; the real request reports its own usage.")

### What is counted

| Input | Counted? |
|---|---|
| system prompt, messages, client tool definitions | yes[^2] |
| images and PDFs sent as base64 | yes[^1] |
| images or documents with a `url` or `file` source | no: `invalid_request_error`[^1] |
| server tools (web search, web fetch, [[code-execution-tool|code execution]], tool search), except the advisor tool | documented as no: `invalid_request_error`;[^1] accepted in a test (see below) |
| the advisor tool | yes, for the first sampling call only[^1] |
| the MCP connector | no: `invalid_request_error`[^1] |
| thinking in the current assistant turn | yes[^1] |
| thinking blocks of previous assistant turns | only on models that keep all prior turns[^1] |
| the output the model will write | no; only input is counted[^2] |

Server tools are a case where the documentation and the endpoint disagreed. In a test on 22 December 2026, count requests to Claude Opus 5.6 with web search, web fetch, code execution or tool search were accepted and returned counts that included the tool definitions; the MCP connector and `url` and `file` sources were refused as documented. Code that counts such requests should be ready for either result.

For requests the endpoint refuses, the documentation points to the `usage` object of the real response instead.[^1] Token counting does not use prompt caching: `cache_control` may appear in the request, but caching happens only when a message is created.[^1]

![Two columns. Counted: system prompt, messages, client tools, base64 images and PDFs, current thinking, and earlier thinking on some models. Rejected with an error: the MCP connector, and images or documents with a url or file source. Below them: server tools are documented as rejected but were accepted in a test; the output is never part of the count](figure:token-counting-scope.svg "The count covers the request as sent, not the answer.")

### An estimate, not a bill

The documentation calls the result an estimate: the input tokens actually used when the message is created may differ by a small amount. The count may also include tokens that Anthropic adds for system optimizations, and those are not billed.[^1] The reference for the response's `usage` object explains the general reason: the API transforms each request into the model's format and parses the output again, so token counts do not match the visible content one to one; `output_tokens`, for example, is non-zero even for an empty response.[^3]

After the request, `usage` splits the input into three fields. Total input is `input_tokens` plus `cache_creation_input_tokens` plus `cache_read_input_tokens`,[^3] and all three count toward the [[context-window|context window]].[^4] A count taken before the request therefore compares with that sum, not with `input_tokens` alone, which on a request that hits the cache can be much smaller.

![Two bars. The estimate from count_tokens is one block. The usage of the real response is three blocks, input_tokens, cache_creation_input_tokens and cache_read_input_tokens, whose sum is compared with the estimate](figure:token-counting-reconcile.svg "Compare the estimate with all three input fields together.")

### Context window checks

The context window holds the whole request plus the output generated for it, including thinking.[^4] If the input alone exceeds the window, the API returns a 400 `invalid_request_error` ("prompt is too long"). On Claude 4.5 models and newer, a request whose input plus `max_tokens` exceeds the window is accepted, and generation that reaches the limit stops with `stop_reason: "model_context_window_exceeded"`; earlier models return a validation error instead, unless the request opts in to the new behaviour with a beta header.[^4] The guide recommends the token counting API for staying within these limits.[^4] That stop reason may not come exactly at the limit: in tests on 22 December 2026, Claude Haiku 4.5 (a 200,000-token window) accepted requests whose input plus `max_tokens` exceeded the window, and two answers ended normally with `end_turn` although input and output together came to slightly more than 200,000 tokens.

### Why counts differ between models

Counts belong to a tokenizer, and the endpoint counts under the tokenizer of the `model` named in the request.[^1] As documented on 22 December 2026, Claude 4.7 and later models and Claude Mythos Preview use a newer tokenizer that produces roughly 30 percent more tokens for the same text than earlier models, with the exact increase depending on the content. Claude Fable 5.2, 5.1 and 5, and Claude Mythos 5.2, 5.1 and 5, share the tokenizer introduced with Claude Opus 4.7, and the documentation states that a prompt counts the same on all six.[^1] Small differences can remain: in a test on 22 December 2026, Claude Fable 5.2 and 5.1 gave equal counts, while Claude Fable 5 differed from them by one or two tokens. Usage and billing on these models follow that tokenizer, and the documentation advises recounting prompts with the model ID that will be used rather than reusing counts from an older model.[^1]

## Example

The script below checks a request before it is sent and compares the estimate with the usage of the response. It runs offline: `countTokens` is a stub that returns the figure the token counting guide prints for the same `get_weather` request (403, not the 400 observed in the test above), and the usage object is written in the documented shape rather than taken from a real response.[^1][^3] It was run with Node.js 22.

```js
// Stand-in for POST /v1/messages/count_tokens. The real endpoint takes the same body as a
// Messages request (without max_tokens) and answers { input_tokens: n }. This stub returns the
// count the token counting guide shows for its get_weather example, so the script runs offline.
async function countTokens(body) {
  return { input_tokens: 403 };
}

async function preflight(request, { contextWindow }) {
  const { max_tokens, ...countable } = request;          // max_tokens is not part of the count body
  const { input_tokens } = await countTokens(countable);
  const room = contextWindow - input_tokens;
  return { input_tokens, fits: input_tokens + max_tokens <= contextWindow, room };
}

function inputTotal(usage) {                             // what the request really consumed
  return usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
}

const request = {
  model: "claude-opus-5-6",
  max_tokens: 1024,
  tools: [{
    name: "get_weather",
    description: "Get the current weather in a given location",
    input_schema: { type: "object", properties: { location: { type: "string", description: "The city and state, e.g. San Francisco, CA" } }, required: ["location"] },
  }],
  messages: [{ role: "user", content: "What's the weather like in San Francisco?" }],
};

const check = await preflight(request, { contextWindow: 1_000_000 });
console.log(check);

// A response's usage in the documented shape: here the prompt was written to the cache.
const usage = { input_tokens: 12, cache_creation_input_tokens: 395, cache_read_input_tokens: 0, output_tokens: 61 };
const actual = inputTotal(usage);
console.log({ estimate: check.input_tokens, actual, difference: actual - check.input_tokens });
```

Saved as an `.mjs` file and run, it prints:

```text
{ input_tokens: 403, fits: true, room: 999597 }
{ estimate: 403, actual: 407, difference: 4 }
```

The window of 1,000,000 tokens is the size the context window guide gives for most Claude models; the guide sends readers to the models table for the exact figure per model.[^4] Read alone, `usage.input_tokens` (12) would suggest the estimate was more than 30 times too high; the sum of the three input fields is within a few tokens of it.

## Uses

- **Admission control.** A service that enforces per-user [[plan-caps|plan caps]] can reserve the counted input plus `max_tokens` before calling the model, then settle the reservation with the real `usage` afterwards, as described under [[usage-metering|usage metering]].
- **Trimming.** An agent whose conversation is near the window can count candidate histories and drop or summarise old turns until the request fits.
- **Routing and migration.** Counting the same request against two model IDs shows how a tokenizer change moves the size, and therefore the price, of a workload.[^1]

## Common mistakes

- **Treating the count as exact.** It is an estimate and may differ slightly from the billed figure.[^1]
- **Comparing with `input_tokens` only.** With prompt caching, the input is spread over three `usage` fields.[^3]
- **Reusing counts across models.** Counts from a model before Claude Opus 4.7 understate the newer tokenizer's.[^1]
- **Counting requests with the MCP connector or URL sources.** These return an error; send files as base64, or use the response's `usage`. Server tools are documented to fail in the same way.[^1]
- **Expecting cache effects.** Token counting ignores caching, so it cannot predict cache reads or writes.[^1]

## History

| Date | Event |
|---|---|
| 1 November 2024 | Token counting is added to the Claude API.[^5] |
| 17 December 2024 | The Token Counting API no longer needs a beta header.[^5] |
| 9 June 2026 | The release notes for Claude Fable 5 and Claude Mythos 5 point to token counting for measuring prompts under the tokenizer introduced with Claude Opus 4.7.[^5] |
| 28 October 2026 | The maximum request size for the Messages API and the Token Counting API rises from 32 MB to 128 MB on the first-party Claude API.[^5] |
