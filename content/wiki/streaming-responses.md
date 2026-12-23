---
title: Streaming responses
slug: streaming-responses
summary: A streaming response delivers a model's output in small pieces as it is generated instead of all at once. The Claude Messages API streams with server-sent events, a fixed sequence of typed events from which the client rebuilds the final message.
kind: term
ring: 1
category: Claude API
aliases: [streaming, streamed response, streamed responses, stream events, message_delta, content_block_delta, input_json_delta]
related: [server-sent-events, stop-reason, usage-metering, tool-use, agent-loop]
figure: streaming-frame.svg
figure_caption: An event is a few field lines ended by a blank line.
sources:
  - title: Streaming messages - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/streaming
    read: 2026-12-23
  - title: HTML Living Standard, section 9.2 Server-sent events - WHATWG
    url: https://html.spec.whatwg.org/multipage/server-sent-events.html
    read: 2026-12-22
  - title: Create a Message (stream parameter, response object) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-22
  - title: Claude API errors (long requests) - Claude API Docs
    url: https://platform.claude.com/docs/en/api/errors
    read: 2026-12-22
  - title: API versions - Claude API Docs
    url: https://platform.claude.com/docs/en/api/versioning
    read: 2026-12-22
updated: 2026-12-23
publish: 2026-12-16
---

## Overview

A model writes its answer one token at a time, and a long answer can take many seconds or minutes. Without streaming, the client sees nothing until the whole response is ready. With streaming, text appears while it is being written, which is why chat interfaces show answers growing word by word.

Streaming also matters for reliability. The Claude API documentation recommends streaming, or the Message Batches API, for long-running requests, especially those over ten minutes, because some networks drop idle connections, and the official SDKs check that a non-streaming request is not expected to exceed a ten-minute timeout.[^4] The SDKs can stream internally and still return one complete message, for code that does not need the pieces.[^1]

In the Messages API a request asks for streaming with `"stream": true`, and the response is a stream of [[server-sent-events|server-sent events]] (SSE).[^3]

## How it works

### The wire format

SSE is defined in the HTML Living Standard. A stream has the MIME type `text/event-stream` and is always UTF-8. Each line is a field such as `event:` or `data:`; one space after the colon is dropped; several `data:` lines are joined with line feeds; a line starting with a colon is a comment; and a blank line ends the event and dispatches it. An event without an `event:` field has the type `message`.[^2] Lines may end in CRLF, LF or CR.[^2]

The specification's own client, `EventSource`, accepts only a URL and a `withCredentials` option, so it cannot send a request body or an API key header.[^2] Clients of the Messages API, which takes a POST body, read the response stream with their own parser or an SDK instead.

### The event sequence

Every Claude stream follows the same order:[^1]

1. `message_start`, with a message object whose `content` is empty;
2. for each content block, a `content_block_start`, any number of `content_block_delta` events and a `content_block_stop`, all carrying the block's `index` in the final `content` array (a tool call that is cut off can lack its `content_block_stop`, see below);
3. one or more `message_delta` events with top-level changes, such as the [[stop-reason|stop reason]];
4. a final `message_stop`.

`ping` events may appear anywhere, and an `error` event can arrive after the HTTP status 200 has already been sent, for example an `overloaded_error` during high load, which would be an HTTP 529 without streaming.[^1][^4]

![Timeline of one streamed response: message_start, then a text block with start, two deltas and stop, then a tool_use block with start, partial JSON deltas and stop, then message_delta with stop_reason and usage, then message_stop; a ping can appear anywhere](figure:streaming-sequence.svg "Blocks open, grow by deltas and close; the stop reason comes near the end.")

### Delta types

| Delta `type` | Updates | What the client does |
|---|---|---|
| `text_delta` | the `text` of a text block | append the string |
| `input_json_delta` | the `input` of a `tool_use` block | append `partial_json`; parse once the block stops |
| `thinking_delta` | the `thinking` of a thinking block | append the string |
| `signature_delta` | the thinking block's signature | store it; sent just before the block stops |

The documentation lists these four on 22 December 2026.[^1] Tool input arrives as fragments of a JSON string, while the final `tool_use.input` is an object; by default the API buffers each key and value until it is complete and then emits it as several chunks.[^1] Some blocks, such as `redacted_thinking` and server-tool results, arrive whole with no deltas.[^1] On models later than Claude 5.5 the input of a strict tool call may arrive all at once at the end of the call, and its block can stay open with no `content_block_stop`; the documentation says to run tool calls only when the stop reason is `tool_use`.[^1] An open block is not limited to that case: in a test on 22 December 2026, tool calls cut off by `max_tokens` ended without a `content_block_stop` on Claude Opus 5.5 and Sonnet 5.5 as well as on Opus 5.6 and Sonnet 5.6, and on the last two also without strict mode. A tool called without arguments may send only an empty `partial_json` string, in which case its input stays `{}`.

![Three input_json_delta fragments joined into one string, which becomes a valid JSON object only after content_block_stop, when it is parsed into the tool_use input](figure:streaming-tool-input.svg "Tool input is a string until its block closes.")

### Usage and stop reason

`message_start` already carries a `usage` object with the input tokens,[^1] while its `stop_reason` is always `null`; the value arrives in `message_delta`.[^3] The token counts in `message_delta` are cumulative, so the last value is the total and adding the deltas together counts tokens twice.[^1]

### Interruptions

If a stream breaks, the documentation describes saving what arrived and sending a continuation request. For Claude 4.5 and earlier models the partial text becomes the start of an assistant message; for Claude 4.6 and later models it goes into a user message with an instruction to continue. Tool-use and thinking blocks cannot be partly recovered; resumption works from the most recent text block.[^1] For a stream with structured outputs or strict tools that breaks on a model later than Claude 5.5, the documentation says not to continue from the partial output but to discard it and send the request again.[^1]

## Example

The following Node.js script is complete as shown. It parses an SSE stream that arrives in arbitrary chunks and rebuilds the message. The stream is written into the script in the documented event shapes, with a text block and a `tool_use` block; no API is called. It was run with Node.js 22.

```js
function sseParser(onEvent) {
  let buffer = "", type = "", data = [];
  return (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r\n|\r(?!$)|\n/);  // a CR at the very end may be half of CRLF
    buffer = lines.pop();                            // keep the unfinished last line
    for (const line of lines) {
      if (line === "") {                             // blank line: dispatch
        if (data.length) onEvent(type || "message", data.join("\n"));
        type = ""; data = [];
      } else if (!line.startsWith(":")) {            // lines starting with ":" are comments
        const i = line.indexOf(":");
        const field = i < 0 ? line : line.slice(0, i);
        let value = i < 0 ? "" : line.slice(i + 1);
        if (value.startsWith(" ")) value = value.slice(1);
        if (field === "event") type = value;
        else if (field === "data") data.push(value);
      }
    }
  };
}

function accumulator() {
  let message; const partialJson = {};
  return {
    onEvent(name, raw) {
      const ev = JSON.parse(raw);
      switch (ev.type) {
        case "message_start": message = ev.message; break;
        case "content_block_start": message.content[ev.index] = ev.content_block; break;
        case "content_block_delta": {
          const block = message.content[ev.index];
          if (ev.delta.type === "text_delta") block.text += ev.delta.text;
          else if (ev.delta.type === "input_json_delta")
            partialJson[ev.index] = (partialJson[ev.index] ?? "") + ev.delta.partial_json;
          break;
        }
        case "content_block_stop":
          if (partialJson[ev.index])                     // empty for a tool called without arguments
            message.content[ev.index].input = JSON.parse(partialJson[ev.index]);
          break;
        case "message_delta":
          Object.assign(message, ev.delta);
          message.usage = { ...message.usage, ...ev.usage };   // cumulative: replace, never add
          break;
        case "error": throw new Error(`${ev.error.type}: ${ev.error.message}`);
        default: break;                              // ping, message_stop, future event types
      }
    },
    get message() { return message; },
  };
}

// A stream written in the documented event shapes (no API call).
const events = [
  ["message_start", { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", content: [], stop_reason: null, usage: { input_tokens: 472, output_tokens: 2 } } }],
  ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
  ["ping", { type: "ping" }],
  ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Checking" } }],
  ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: " the weather." } }],
  ["content_block_stop", { type: "content_block_stop", index: 0 }],
  ["content_block_start", { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_1", name: "get_weather", input: {} } }],
  ["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{\"location\":" } }],
  ["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: " \"San Francisc" } }],
  ["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "o, CA\"}" } }],
  ["content_block_stop", { type: "content_block_stop", index: 1 }],
  ["message_delta", { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 89 } }],
  ["message_stop", { type: "message_stop" }],
];
const wire = events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("");

function run(text, size) {                           // feed the stream in chunks of `size` characters
  const acc = accumulator();
  const feed = sseParser((name, data) => acc.onEvent(name, data));
  for (let i = 0; i < text.length; i += size) feed(text.slice(i, i + size));
  return acc.message;
}

const m = run(wire, 7);
console.log(m.stop_reason, m.usage.output_tokens);
console.log(m.content[0].text);
console.log(m.content[1].name, JSON.stringify(m.content[1].input));
const crlf = run(wire.replace(/\n/g, "\r\n"), 5);
console.log("CRLF, 5-character chunks, same message:", JSON.stringify(crlf) === JSON.stringify(m));
```

Saved as an `.mjs` file and run, it prints:

```text
tool_use 89
Checking the weather.
get_weather {"location":"San Francisco, CA"}
CRLF, 5-character chunks, same message: true
```

The first run feeds the stream in chunks of seven characters, so lines and JSON values are split across chunks; the second converts every line ending to CRLF and uses five-character chunks, and rebuilds an identical message. The `default` branch matters: Anthropic's versioning policy allows new event types to be added, and the streaming guide asks clients to handle unknown ones gracefully.[^5][^1]

## Common mistakes

- **Splitting on chunks instead of lines.** Network chunks can end in the middle of a line or of a JSON value; a parser has to buffer until a blank line.[^2]
- **Parsing partial tool input early.** `partial_json` fragments are not valid JSON until the block ends.[^1] An empty string is not valid JSON either, so a call without arguments needs its own check.
- **Adding up usage.** The counts in `message_delta` are cumulative.[^1]
- **Checking only the HTTP status.** Errors can arrive as events after a 200.[^4]
- **Failing on unknown events.** New event types can appear without a new API version.[^5]
- **Reading `stop_reason` too early.** It is `null` until `message_delta`.[^3]

## History

Anthropic's API version `2023-06-01` changed the streaming format: completions became incremental (each event carries only the new text rather than everything so far), all events became named events, and the closing `data: [DONE]` event was removed.[^5] The SSE format itself comes from the HTML standard, which introduces it, with the `EventSource` interface, as a way for servers to push data to web pages over HTTP.[^2]
