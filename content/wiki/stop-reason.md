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
    read: 2026-12-11
  - title: Create a Message (stop_reason, stop_sequence, stop_details) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-11
  - title: Refusals and fallback - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
    read: 2026-12-11
  - title: Streaming messages - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/streaming
    read: 2026-12-11
  - title: API versions - Claude API Docs
    url: https://platform.claude.com/docs/en/api/versioning
    read: 2026-12-11
updated: 2026-12-12
publish: 2026-12-12
---

## Overview

A request to a language model can end for several reasons: the answer is complete, the output budget ran out, the model wants a tool to be run, or a safety classifier stepped in. All of these arrive as ordinary successful responses, so the HTTP status alone cannot tell them apart. In the Claude Messages API the `stop_reason` field carries that information, and the documentation describes it as the field to check when deciding whether to use a response as it is, continue the conversation, retry, or fall back to another model.[^1]

The field sits next to two others. `stop_sequence` holds the custom stop string that ended the response, if any, and `stop_details` explains a refusal; it is `null` for every other stop reason.[^2][^3]

## How it works

### Stop reasons and errors

A stop reason is part of a successful response body and means the model stopped in a normal way; an error is a failed request with a 4xx or 5xx [[http-status-codes|status code]] and error details instead of content.[^1] Even a refusal by the safety classifiers is returned as an HTTP 200 response with `stop_reason: "refusal"`, not as an error.[^1]

![Two paths from one request: an HTTP 200 response whose body carries content and a stop_reason, and an HTTP 4xx or 5xx response whose body carries an error object and no stop_reason](figure:stop-reason-vs-error.svg "A stop reason describes a successful response; an error replaces the response.")

### The values

The API reference listed seven values on 11 December 2026.[^2] The handling column summarises the guide's advice.[^1]

| `stop_reason` | Meaning | Documented handling |
|---|---|---|
| `end_turn` | natural end of the answer | use the response |
| `max_tokens` | the request's `max_tokens`, or the model's maximum, was reached | raise the limit or continue; a cut-off `tool_use` block needs a retry with a higher limit |
| `stop_sequence` | one of the request's `stop_sequences` was generated | read `stop_sequence` to see which |
| `tool_use` | the model is calling one or more tools | run the client tools and send the results |
| `pause_turn` | the server-side sampling loop for server tools reached its iteration limit (10 by default) | send the assistant content back unchanged, with no new user message |
| `refusal` | the model declined | read `stop_details`; retry on another model where supported |
| `model_context_window_exceeded` | the response filled the context window | treat it as truncated |

![Decision chart from the stop_reason value to the next step: use the answer, run tools and call again, resend unchanged, continue or retry with a higher limit, mark as truncated, or handle the refusal](figure:stop-reason-dispatch.svg "Each stop reason calls for a different next step.")

**Truncation.** For `max_tokens` the guide shows two remedies: send the request again with a larger limit, or ask the model to continue and join the parts. If the last block is an incomplete `tool_use` block, the call must not be run; the request is repeated with a higher limit.[^1] `model_context_window_exceeded` lets a request ask for the largest possible output without first computing the input size. It is returned on Claude 4.5 and later models; earlier models need the `model-context-window-exceeded-2025-08-26` beta header.[^1]

**Tool calls and pauses.** `tool_use` is the signal on which an agent loop turns. A response can also stop with `tool_use` while a server tool in the same group of parallel calls is still waiting; the follow-up request then carries results only for the client tools and the same `tools` array.[^1] `pause_turn` appears only for server tools such as web search; when the model stops to call a tool the application runs, the stop reason is `tool_use`, never `pause_turn`.[^1]

**Refusals.** On a refusal, `stop_details.category` names the policy area. The categories listed on 11 December 2026 were `cyber`, `cryptanalysis`, `bio`, `frontier_llm`, `reasoning_extraction` and `general_harms`, and the category may also be `null`.[^3] At that date, a refusal before any output was billed only for the `bio`, `frontier_llm` and `reasoning_extraction` categories, but counted against rate limits either way.[^3] The documentation advises branching on `stop_reason` itself rather than on the inner fields, which can be `null`.[^3]

**Streaming.** In a streamed response `stop_reason` is `null` in the opening `message_start` event and arrives in the `message_delta` event near the end; in a non-streamed response it is never `null`.[^2][^4]

**New values.** The API's versioning policy allows Anthropic to add new variants to enum-like output values within an API version,[^5] so a handler that has no branch for an unknown value fails in an unplanned way.

## Example

The function below maps a response to the next action an application should take. It was run with Node.js 22 on seven hand-written responses in the documented shape (no API was called).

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
  { stop_reason: "some_future_value", content: [] },
];
for (const s of samples) console.log(String(s.stop_reason).padEnd(18), "->", nextStep(s));
```

It prints one line per sample:

```text
end_turn           -> deliver
stop_sequence      -> deliver (stopped at "</answer>")
tool_use           -> run-client-tools
max_tokens         -> retry-with-higher-max_tokens
max_tokens         -> continue-or-mark-truncated
refusal            -> refused (cyber)
some_future_value  -> unknown stop_reason some_future_value: log and stop
```

The two `max_tokens` samples show why the last block matters: the same stop reason calls for a retry in one case and a continuation in the other.

## Common mistakes

- **Reading only the text.** Code that takes `content[0].text` and ignores `stop_reason` shows truncated answers as complete and empty refusals as blank replies.
- **Treating a refusal as an error.** It arrives with status 200, so error handling never sees it.[^1]
- **Running a truncated tool call.** A `tool_use` block cut off by `max_tokens` has incomplete input.[^1]
- **Adding a user message after `pause_turn`.** The paused turn is continued by sending the assistant content back with nothing after it.[^1]
- **Text after tool results.** The guide names text placed right after the `tool_result` blocks as one common cause of empty `end_turn` responses, of two or three tokens with no content.[^1]
- **Reading `stop_reason` from `message_start`.** When streaming, the value there is always `null`.[^4]
