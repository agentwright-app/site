---
title: Stop reason
slug: stop-reason
summary: The stop reason is the field of a Claude Messages API response, stop_reason, that says why the model stopped generating. Applications read it to decide whether to use, continue, retry or discard a response, since a finished answer, a tool call, an output limit and a refusal all arrive as successful responses.
kind: code
ring: 1
category: Claude API
aliases: [stop_reason, stop reasons, stop_details, stop_sequence]
related: [agent-loop, tool-use, streaming-responses, context-window, http-status-codes]
figure: stop-reason-fields.svg
figure_caption: Three fields at the end of every response say how and why it ended.
sources:
  - title: Stop reasons and fallback - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
    read: 2026-12-26
  - title: Create a Message (stop_reason, stop_sequence, stop_details) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-26
  - title: Refusals and fallback - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
    read: 2026-12-26
  - title: Streaming messages - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/streaming
    read: 2026-12-26
  - title: API versions - Claude API Docs
    url: https://platform.claude.com/docs/en/api/versioning
    read: 2026-12-26
  - title: Troubleshooting structured outputs - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/troubleshooting
    read: 2026-12-26
  - title: Refusal categories - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/reference/categories
    read: 2026-12-26
  - title: Refusals and fallback pricing - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/pricing
    read: 2026-12-26
  - title: Create a Message (beta) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/beta/messages/create
    read: 2026-12-26
  - title: Resumable Messages responses and streams - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/resumption-responses
    read: 2026-12-26
  - title: Claude Platform release notes - Claude API Docs
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-26
updated: 2026-12-26
publish: 2026-12-12
---

## Overview

A request to a language model can end for several reasons: the answer is complete, the output budget ran out, the model wants a tool to be run, or a safety classifier stepped in. All of these arrive as ordinary successful responses, so the HTTP status alone cannot tell them apart. In the Claude Messages API the `stop_reason` field carries that information, and the documentation describes it as the field to check when deciding whether to use a response as it is, continue the conversation, retry, or fall back to another model.[^1]

The field sits next to two others. `stop_sequence` holds the custom stop string that ended the response, if any, and `stop_details` explains a refusal; it is `null` for every other stop reason, except in requests that use the beta feature Resumable Messages, where every response has it.[^1][^10]

## How it works

### Stop reasons and errors

A stop reason is part of a successful response body and means the model stopped in a normal way; an error is a failed request with a 4xx or 5xx [[http-status-codes|status code]] and error details instead of content.[^1] Even a refusal by the safety classifiers is returned as an HTTP 200 response with `stop_reason: "refusal"`, not as an error.[^1]

![Two paths from one request: an HTTP 200 response whose body carries content and a stop_reason, and an HTTP 4xx or 5xx response whose body carries an error object and no stop_reason](figure:stop-reason-vs-error.svg "A stop reason describes a successful response; an error replaces the response.")

### The values

The API reference listed eight values on 26 December 2026.[^2] The handling column summarises the guide's advice.[^1]

| `stop_reason` | Meaning | Documented handling |
|---|---|---|
| `end_turn` | natural end of the answer | use the response |
| `max_tokens` | the request's `max_tokens`, or the model's maximum, was reached | raise the limit or continue; a cut-off `tool_use` block needs a retry with a higher limit |
| `stop_sequence` | one of the request's `stop_sequences` was generated | read `stop_sequence` to see which |
| `tool_use` | the model is calling one or more tools | run the client tools and send the results |
| `pause_turn` | the server-side sampling loop for server tools reached its iteration limit (10 by default) | send the assistant content back unchanged, with no new user message |
| `refusal` | the model declined | read `stop_details`; retry on another model where supported |
| `model_context_window_exceeded` | the response filled the context window | treat it as truncated |
| `schema_enforcement_failed` | the output did not match the request's output schema or a strict tool's schema | discard the response and run none of its tool calls |

Two more values belong to beta features and appear in the beta API reference.[^9] `server_timeout` ends a request that uses Resumable Messages at or before its server timeout,[^1] and `compaction` marks the answer to a [[compaction|compaction]] request, which holds only the summary.[^9]

![Decision chart from the stop_reason value to the next step: use the answer, run tools and call again, resend unchanged, continue or retry with a higher limit, mark as truncated, handle the refusal, or discard output that does not match the schema](figure:stop-reason-dispatch.svg "Each stop reason calls for a different next step.")

**Truncation.** For `max_tokens` the guide shows two remedies: send the request again with a larger limit, or ask the model to continue and join the parts. If the last block is an incomplete `tool_use` block, the call must not be run; the request is repeated with a higher limit.[^1] With strict tools the guide advises that retry after any `max_tokens` stop, because the response can leave out the cut-off call.[^1] In a test on 26 December 2026, a strict call cut off on Claude Opus 5.6 and Sonnet 5.6 left `content` empty, while the same call without `strict` came back as an incomplete `tool_use` block. `model_context_window_exceeded` lets a request ask for the largest possible output without first computing the input size. It is returned on Claude 4.5 and later models; earlier models need the `model-context-window-exceeded-2025-08-26` beta header.[^1]

**Tool calls and pauses.** `tool_use` is the signal on which an agent loop turns. A response can also stop with `tool_use` while a server tool in the same group of parallel calls is still waiting; the follow-up request then carries results only for the client tools and the same `tools` array.[^1] `pause_turn` appears only for server tools such as web search; when the model stops to call a tool the application runs, the stop reason is `tool_use`, never `pause_turn`.[^1]

**Refusals.** On a refusal, `stop_details.category` names the policy area. The categories listed on 26 December 2026 were `cyber`, `cryptanalysis`, `bio`, `frontier_llm`, `reasoning_extraction` and `general_harms`, and the category may also be `null`.[^2][^7] At that date, a refusal before any output was billed only for the `bio`, `frontier_llm` and `reasoning_extraction` categories,[^8] but counted against rate limits either way.[^3] The documentation advises branching on `stop_reason` itself rather than on the inner fields, which can be `null`.[^3]

**Schema failures.** `schema_enforcement_failed` was introduced on 21 December 2026, together with Claude Opus 5.6 and Claude Sonnet 5.6.[^11] It can occur on models later than Claude 5.5 when a request uses [[structured-outputs|structured outputs]] or strict tools, and the documentation calls it rare.[^1] On the Claude API the response has status 200 and is billed, `stop_details` is `null`, and `content` can be empty or cut short. The documented recovery is to discard the response, keep it out of the conversation history and send the request again; if that fails too, to check that the prompt and the schema ask for the same thing.[^6]

For testing, the documentation gives a schema in which every object must contain another one, so that no finite JSON can match.[^6] In tests on 26 December 2026, Claude Opus 5.6 and Sonnet 5.6 returned `schema_enforcement_failed` in all 24 requests in which this schema was the output format or belonged to the only strict tool. In 24 more requests that asked for a valid call to another strict tool first, 22 ended the same way, and the other two ended with `tool_use` and only the valid call. The valid call was still in `content` in either case.

**Streaming.** In a streamed response `stop_reason` is `null` in the opening `message_start` event and arrives in the `message_delta` event near the end; in a non-streamed response it is never `null`.[^2][^4]

**New values.** The API's versioning policy allows Anthropic to add new variants to enum-like output values within an API version,[^5] so a handler that has no branch for an unknown value fails in an unplanned way. `schema_enforcement_failed` is an example of such an addition.[^11]

### Observed values

In tests made for this entry on 26 December 2026 with Claude Opus 5.6, Sonnet 5.6 and Haiku 5.5, eight of the ten values above were returned. The other two are documented but were not observed:

- `model_context_window_exceeded`: two answers ended normally with `end_turn` although input and output together passed the documented window, at 206,924 tokens on Claude Haiku 4.5 (200,000) and 1,011,211 tokens on Claude Haiku 5.5 (1 million). The stop may therefore not come exactly at the documented size.
- `server_timeout`: two requests with the shortest allowed timeout, 15 minutes, finished before it.

## Example

The function below maps a response to the next action an application should take. It was run with Node.js 22 on eight hand-written responses in the documented shape (no API was called).

```js
function nextStep(response) {
  const last = response.content.at(-1);
  switch (response.stop_reason) {
    case "end_turn":      return "deliver";
    case "stop_sequence": return `deliver (stopped at ${JSON.stringify(response.stop_sequence)})`;
    case "tool_use":      return "run-client-tools";
    case "pause_turn":    return "resend-unchanged";
    case "max_tokens":
      return last?.type === "tool_use" ? "retry-with-higher-max_tokens" : "continue-or-mark-truncated";
    case "model_context_window_exceeded": return "mark-truncated";
    case "refusal":       return `refused (${response.stop_details?.category ?? "no category"})`;
    case "schema_enforcement_failed": return "discard-and-resend";
    default:              return `unknown stop_reason ${response.stop_reason}: log and stop`;
  }
}

const text = (t) => ({ type: "text", text: t });
const samples = [
  { stop_reason: "end_turn", stop_sequence: null, content: [text("Done.")] },
  { stop_reason: "stop_sequence", stop_sequence: "</answer>", content: [text("42")] },
  { stop_reason: "tool_use", content: [text("Checking."), { type: "tool_use", id: "toolu_1", name: "get_weather", input: {} }] },
  { stop_reason: "max_tokens", content: [{ type: "tool_use", id: "toolu_2", name: "write_file", input: {} }] },
  { stop_reason: "max_tokens", content: [text("The first half of a long ans")] },
  { stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" }, content: [] },
  { stop_reason: "schema_enforcement_failed", stop_details: null, content: [{ type: "tool_use", id: "toolu_3", name: "get_weather", input: { city: "Paris" } }] },
  { stop_reason: "some_future_value", content: [] },
];
for (const s of samples) console.log(String(s.stop_reason).padEnd(25), "->", nextStep(s));
```

It prints one line per sample:

```text
end_turn                  -> deliver
stop_sequence             -> deliver (stopped at "</answer>")
tool_use                  -> run-client-tools
max_tokens                -> retry-with-higher-max_tokens
max_tokens                -> continue-or-mark-truncated
refusal                   -> refused (cyber)
schema_enforcement_failed -> discard-and-resend
some_future_value         -> unknown stop_reason some_future_value: log and stop
```

The two `max_tokens` samples show why the last block matters: the same stop reason calls for a retry in one case and a continuation in the other. With strict tools the guide advises the retry in both cases.[^1] The `schema_enforcement_failed` sample contains a complete tool call that must not be run.

## Common mistakes

- **Reading only the text.** Code that takes `content[0].text` and ignores `stop_reason` shows truncated answers as complete and empty refusals as blank replies.
- **Treating a refusal as an error.** It arrives with status 200, so error handling never sees it.[^1]
- **Running a truncated tool call.** A `tool_use` block cut off by `max_tokens` has incomplete input.[^1]
- **Running every `tool_use` block found.** A response that ends with `refusal` or `schema_enforcement_failed` can still contain tool calls; the documentation says to run neither.[^6][^10]
- **Adding a user message after `pause_turn`.** The paused turn is continued by sending the assistant content back with nothing after it.[^1]
- **Text after tool results.** The guide names text placed right after the `tool_result` blocks as one common cause of empty `end_turn` responses, of two or three tokens with no content.[^1]
- **Reading `stop_reason` from `message_start`.** When streaming, the value there is always `null`.[^4]
