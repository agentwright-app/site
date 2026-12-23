---
title: Server-sent events
slug: server-sent-events
summary: "Server-sent events (SSE) are a text format and browser interface for sending a stream of events from a server to a client over one HTTP response. Language model APIs use the format to deliver tokens as they are generated."
kind: term
ring: 3
category: Protocols
aliases: [SSE, server-sent event, EventSource, text/event-stream]
related: [streaming-responses, http-status-codes, exponential-backoff, idempotency, model-context-protocol]
figure: server-sent-events-format.svg
figure_caption: "An event is a few lines of text; the blank line sends it off."
sources:
  - title: "HTML Living Standard, section 9.2 Server-sent events - WHATWG"
    url: https://html.spec.whatwg.org/multipage/server-sent-events.html
    read: 2026-12-23
  - title: "Streaming messages - Claude API Docs"
    url: https://platform.claude.com/docs/en/build-with-claude/streaming
    read: 2026-12-23
  - title: "RFC 6455: The WebSocket Protocol - IETF"
    url: https://www.rfc-editor.org/rfc/rfc6455
    read: 2026-12-23
  - title: "Module ngx_http_proxy_module - nginx documentation"
    url: https://nginx.org/en/docs/http/ngx_http_proxy_module.html
    read: 2026-12-23
  - title: "EventSource - MDN Web Docs"
    url: https://developer.mozilla.org/en-US/docs/Web/API/EventSource
    read: 2026-12-23
  - title: "Server-Sent Events publication history - W3C"
    url: https://www.w3.org/standards/history/eventsource/
    read: 2026-12-23
  - title: "API versions - Claude API Docs"
    url: https://platform.claude.com/docs/en/api/versioning
    read: 2026-12-23
  - title: "Resumable Messages - Claude API Docs"
    url: https://platform.claude.com/docs/en/build-with-claude/resumption
    read: 2026-12-23
updated: 2026-12-28
publish: 2026-12-28
---

## Overview

An HTTP response normally arrives as one finished answer. With server-sent events the server keeps the response open and writes small text messages into it whenever it has something to say. The client reads them as they come. Nothing about HTTP itself changes: there is one request, one status code and one body, which happens to grow for a while.

The HTML Living Standard defines two things: the *event stream format*, with the MIME type `text/event-stream`, and `EventSource`, the interface with which a web page reads such a stream.[^1] They can be used separately. APIs for language models use the format, and their clients mostly read it without `EventSource`. How one such API arranges its events is described under [[streaming-responses|streaming responses]]; this entry covers the transport.

## The format

A stream is UTF-8 text, read line by line. Each line is a field name, a colon and a value, and one space after the colon is ignored. A blank line ends the event and dispatches it.[^1]

| Line | Meaning[^1] |
|---|---|
| `data: text` | the payload; several `data` lines in one event are joined with line feeds |
| `event: name` | the event type; without it the type is `message` |
| `id: value` | sets the last event ID, which the client sends back when it reconnects |
| `retry: 5000` | sets the reconnection time in milliseconds; digits only, otherwise ignored |
| `: text` | a comment, ignored |
| any other field | ignored |

Details that parsers get wrong follow from the same rules. Lines may end in LF, CRLF or a lone CR. An event with no `data` line is not dispatched. An event that is cut off before its blank line is discarded.[^1] Network chunks have nothing to do with events: one chunk may hold several events or half a line, so a client has to keep the unfinished rest until more arrives.

The payload is plain text. Sending JSON in `data` is a convention of the application, as is a closing event that says the stream is complete.

## Reconnection

When a connection ends, `EventSource` waits for the reconnection time and sends the request again. The initial waiting time is up to the browser, "probably in the region of a few seconds" in the words of the standard, and the browser may add [[exponential-backoff|exponential backoff]].[^1] If an event had an `id`, the new request carries it in the `Last-Event-ID` header, so a server that remembers its events can continue after it.[^1]

![Sequence between a client and a server. The client sends a request; events with ids 1, 2 and 3 arrive; the connection is lost. The client waits, sends the request again with Last-Event-ID: 3, and receives ids 4, 5 and 6](figure:server-sent-events-reconnect.svg "The header tells the server where to continue; the server must still have the events.")

The browser also reconnects after a stream that ended normally. A server stops it with the status 204 No Content. A response with a status other than 200, or with the wrong content type, makes `EventSource` give up for good.[^1] [[http-status-codes|HTTP status codes]] can only report problems found before the stream starts; once the 200 has been sent, an error has to travel as an event.

## EventSource or fetch

`EventSource` takes a URL and one option, `withCredentials`, which includes cookies in cross-origin requests.[^1] There is no place for a request body, another method or a header such as `Authorization`. A model API usually needs all three, since the conversation is sent in a POST body and the key in a header. Clients therefore call `fetch` and parse the response body themselves or with a library.

| | `EventSource` | `fetch` and a parser |
|---|---|---|
| Method and body | GET, no body | any |
| Own headers | no[^1] | yes |
| Parsing | built in | done by the client |
| Reconnection, `Last-Event-ID` | built in[^1] | done by the client |
| Reading an error response's body | no | yes |

Repeating a GET that only reads events is harmless. Repeating a POST that starts a model call produces, and bills, a second answer, unless the server recognises the repeat, for instance by an [[idempotency|idempotency]] key. The Claude API's stream format does not use the resumption fields: streams recorded for this entry on 23 December 2026 from Claude Haiku 5.5 and Claude Opus 5.6 had `event` and `data` lines and a `ping` event, but no `id` or `retry`. Its documentation describes recovery at the level of the message instead, by keeping the text received so far and sending a new request that asks for the rest.[^2] A separate beta feature, Resumable Messages, returns a token for continuing a response that stopped at a limit such as `max_tokens`.[^8] It works through a field in the message and not through `Last-Event-ID`.

## Proxies and buffering

A stream is only live if every hop passes the bytes on at once. Two settings commonly interfere:

- **Buffering.** nginx buffers responses from a proxied server by default. The tokens then arrive late and in lumps. `proxy_buffering off` disables it, and so does the response header `X-Accel-Buffering: no`, which the application can set itself.[^4]
- **Idle timeouts.** nginx closes the connection when the proxied server sends nothing for 60 seconds by default (`proxy_read_timeout`).[^4] The HTML standard recommends a comment line about every 15 seconds against old proxies that drop quiet connections.[^1] Streams of the Claude API can contain `ping` events, which carry no content.[^2]

Browsers add a limit of their own. Over HTTP/1.1 they allow six connections per browser and domain, so six open tabs with a stream each can block a seventh. Over HTTP/2 the number of parallel streams is negotiated and defaults to 100.[^5]

## Comparison with WebSocket

[[websocket|WebSocket]] is a separate protocol. It begins with an HTTP request that asks for an upgrade, and after the handshake it is a two-way channel on which each side can send at any time.[^3]

![Two panels. SSE: one request from client to server, then several events back. WebSocket: a handshake, then messages in both directions](figure:server-sent-events-websocket.svg "SSE answers one request at length; WebSocket opens a conversation.")

| | Server-sent events | WebSocket |
|---|---|---|
| Direction | server to client | both[^3] |
| Transport | an ordinary HTTP response | own framing after an HTTP upgrade[^3] |
| Payload | UTF-8 text[^1] | text or binary[^3] |
| Reconnection | defined by the standard[^1] | left to the application |
| Suits | token streams, notifications, progress | chat between users, games, shared editing |

Generating text fits the one-way form well: the prompt is complete before the answer starts. A model that listens and speaks at the same time needs both directions.

## Example

This script is a complete server and client. The server answers a POST with six events and breaks the first connection after the third. The client parses the stream, waits for the time the server gave in `retry`, and sends the request again with `Last-Event-ID`. Everything runs on the local machine, without a model. It was run with Node.js 22.

```js
import { createServer } from "node:http";

const words = ["Tokens", " arrive", " one", " by", " one", "."];

// ---- Server: a POST answered with an event stream. It drops the first connection halfway.
let connections = 0;
const server = createServer(async (req, res) => {
  let body = "";
  for await (const part of req) body += part;
  const from = Number(req.headers["last-event-id"] ?? 0);      // the last id the client saw
  const drop = ++connections === 1;
  console.log(`server: ${req.method} ${body}, last-event-id ${req.headers["last-event-id"] ?? "none"}`);
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
  res.write("retry: 50\n: a comment, ignored by clients\n\n");
  for (let i = from; i < words.length; i++) {
    res.write(`id: ${i + 1}\nevent: token\ndata: ${JSON.stringify({ text: words[i] })}\n\n`);
    await new Promise((r) => setTimeout(r, 20));
    if (drop && i === 2) return res.destroy();                  // the network fails here
  }
  res.end("event: done\ndata: {}\n\n");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

// ---- Client: fetch, because EventSource cannot send a POST body.
const state = { lastId: "", retry: 3000, text: "", done: false };

async function readStream() {
  const headers = { "content-type": "application/json", accept: "text/event-stream" };
  if (state.lastId) headers["last-event-id"] = state.lastId;
  const response = await fetch(url, { method: "POST", headers, body: JSON.stringify({ prompt: "hi" }) });
  let buffer = "", event = "", data = [], id = state.lastId;
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (buffer + chunk).split("\n");                 // this server only sends LF
    buffer = lines.pop();                                       // an unfinished line waits for more
    for (const line of lines) {
      if (line === "") {                                        // blank line: dispatch the event
        state.lastId = id;
        if (data.length) handle(event || "message", data.join("\n"));
        event = ""; data = [];
        continue;
      }
      const [, field, value] = line.match(/^([^:]*):? ?(.*)$/);
      if (field === "data") data.push(value);
      else if (field === "event") event = value;
      else if (field === "id") id = value;
      else if (field === "retry" && /^\d+$/.test(value)) state.retry = Number(value);
    }                                                           // field "" is a comment
  }
}
function handle(event, data) {
  if (event === "token") state.text += JSON.parse(data).text;
  if (event === "done") state.done = true;
}

while (!state.done) {
  try {
    await readStream();
  } catch (error) {
    console.log(`client: connection lost after id ${state.lastId}, text so far "${state.text}"`);
  }
  if (!state.done) await new Promise((r) => setTimeout(r, state.retry));
}
console.log(`client: "${state.text}" after ${connections} connections, retry ${state.retry} ms`);
server.close();
```

Saved as an `.mjs` file and run, it prints:

```text
server: POST {"prompt":"hi"}, last-event-id none
client: connection lost after id 3, text so far "Tokens arrive one"
server: POST {"prompt":"hi"}, last-event-id 3
client: "Tokens arrive one by one." after 2 connections, retry 50 ms
```

No word is missing or repeated, because the client only advances its last ID when an event is complete, and the server starts after that ID. The client splits lines at LF only, which is enough for this server; a general parser must accept all three line endings.[^1] Here the server can continue because its words are stored in an array. A real one would have to store the events it has sent.

## Common mistakes

- **Parsing each network chunk as one event.** Chunks can split events anywhere.
- **Forgetting the last blank line.** Without it the final event is never dispatched.[^1]
- **Putting raw line breaks into `data`.** A line break ends the field; text with line breaks needs several `data` lines or JSON encoding.
- **Testing without the production proxy.** Buffering appears only where the proxy is.[^4]
- **Leaving a finished `EventSource` open.** It reconnects and starts the stream again; the client has to call `close()`.[^1]
- **Treating the end of the connection as success.** A broken stream also ends. A closing event tells the two apart.

## History

| Date | Event |
|---|---|
| 23 April 2009 | The W3C publishes Server-Sent Events as a Working Draft.[^6] |
| 3 February 2015 | It becomes a W3C Recommendation.[^6] |
| 28 January 2021 | The W3C retires its version;[^6] the format is maintained in the HTML Living Standard.[^1] |
| 1 June 2023 | Date of the Claude API version `2023-06-01`, in which all stream events became named events and the closing `data: [DONE]` was removed.[^7] |
