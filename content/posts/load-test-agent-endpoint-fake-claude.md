---
title: "Load testing an agent endpoint without paying for Claude: a fake model server"
description: "How to find out how many concurrent agent runs your Next.js app, database and hosting can handle, without spending money on model calls: a fake Anthropic-compatible server that streams with realistic timing, pointing the SDK at it, a load script with k6, and what to watch (connections, memory per stream, database pool)."
date: 2027-01-12
slug: load-test-agent-endpoint-fake-claude
tags: [ai, performance, testing, nextjs]
---

<p class="lede">How many people can use your agent at the same time before something breaks? The model is rarely the first limit. Long-lived streaming connections, database connections per run and memory per stream usually give out sooner. You can find those limits without a single paid API call, by putting a fake model server where Claude would be.</p>

## Why not load test against the real API

Three reasons:

- **Cost.** A few hundred concurrent runs, each with several turns, add up quickly.
- **Rate limits.** Your account's limits on requests and tokens per minute cap the test before your app does, so you learn about Anthropic's limits, not yours.
- **Noise.** Real latency varies, which makes runs hard to compare before and after a change.

What you want to test is your side: the route, the stream to the browser, the database writes, the tools. A fake server that behaves like the API in timing and shape tests exactly that.

## A fake server that streams like the real one

The Anthropic SDK accepts a base URL. Point it at a small server that answers `POST /v1/messages` with a server-sent event stream in the same format:

```ts
// fake-claude.ts  (node fake-claude.ts, listens on :8787)
import { createServer } from "node:http";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sse = (res, type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);

createServer(async (req, res) => {
  if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": "text/event-stream" });
  await sleep(600 + Math.random() * 600);                       // time to first token
  sse(res, "message_start", { message: { id: "msg_fake", type: "message", role: "assistant", model: "fake", content: [],
      stop_reason: null, usage: { input_tokens: 1200, output_tokens: 1, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 } } });
  sse(res, "content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  for (let i = 0; i < 60; i++) {                                 // ~60 small deltas
    sse(res, "content_block_delta", { index: 0, delta: { type: "text_delta", text: "lorem ipsum " } });
    await sleep(25 + Math.random() * 20);
  }
  sse(res, "content_block_stop", { index: 0 });
  sse(res, "message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 180 } });
  sse(res, "message_stop", {});
  res.end();
}).listen(8787);
```

Take the timing from your own traces: your real time to first token and your real answer length. The shape should match a recorded stream from your app; if you [record fixtures for tests](/blog/record-replay-claude-streams-tests/), replay one of them here with delays between events instead of writing events by hand.

To exercise tool calls, have the fake answer the first request of each conversation with a `tool_use` block and `stop_reason: "tool_use"`, and the second with text. That gives every run two model calls and one tool call, closer to real traffic.

## Point the app at it

Start the app with the SDK's base URL pointing at the fake:

```bash
ANTHROPIC_BASE_URL=http://localhost:8787 ANTHROPIC_API_KEY=fake npm run start
```

The SDK reads `ANTHROPIC_BASE_URL` from the environment. Run a production build (`npm run build && npm run start`), not the dev server; dev mode is much slower and tells you nothing about production.

The fake model has a name your price table does not know, so metering will refuse it if you check prices before each call. Add a test-only price row for it in the load-test database, or set the model in the request to one that has a row; the fake ignores it anyway. Use a separate database for load tests, never production.

## A load script

[k6](https://k6.io) handles streaming responses and is easy to script. Each virtual user signs in once, then sends messages in a loop:

```js
// load.js  (k6 run load.js)
import http from "k6/http";
import { check, sleep } from "k6";

export const options = { stages: [{ duration: "2m", target: 50 }, { duration: "3m", target: 200 }, { duration: "1m", target: 0 }] };

export default function () {
  const res = http.post(`${__ENV.APP}/api/agent`, JSON.stringify({ message: "test question" }),
    { headers: { "content-type": "application/json", cookie: __ENV.SESSION_COOKIE }, timeout: "120s" });
  check(res, { "200": (r) => r.status === 200, "has done event": (r) => r.body.includes("event: done") });
  sleep(5 + Math.random() * 10); // think time between messages
}
```

Create test users with sessions in the load-test database and give each virtual user its own; one shared user would hit its own [rate limit](/blog/rate-limit-llm-endpoints-postgres/) at once. If you want to test the rate limiter itself, that is a separate, smaller test.

## What to watch

Watch the server, not only the k6 summary:

- **Open connections and time to first byte.** Streaming routes hold a connection for the whole run. Hosting platforms limit concurrent connections or function instances; this is often the first limit you hit.
- **Database connections.** Every run reads the user, checks the cap and writes usage rows. If each run holds a connection for its whole duration, your pool runs out long before CPU does. Check out a connection per query, not per run.
- **Memory per stream.** Watch memory as concurrency grows. Buffering the whole answer or the whole message history per run adds up; a few hundred runs times a large history is real memory.
- **Errors by type.** Timeouts, 5xx from the route, pool exhaustion errors from the driver. Each points to a different fix.

Increase load in steps and note the step where latency jumps or errors start. That number, with your average run length, tells you roughly how many active users one deployment serves.

## Then test the real dependency once

After the fake-server test, run one short test against the real API at a modest concurrency with the cheapest model and a tiny prompt. It checks what the fake cannot: your account's rate limits and how your app handles a real 429 or overloaded response under load. Keep it short; you already know your side works.

## Summary

- Load test your side (route, stream, database, tools), not the model.
- A fake server that streams real event shapes with your real timing replaces the API.
- Point the SDK at it with `ANTHROPIC_BASE_URL` and run a production build.
- Use a separate database, test users with their own sessions, and a price row for the fake.
- Watch connections, database pool, memory per stream and error types, step by step.
- Finish with one small test against the real API for rate limits.

<!-- site-only -->

*Agentwright Starter's agent route streams over SSE from `app/api/agent/route.ts` and refuses a model without a price row before the API call (`lib/billing/metering.ts`), so a load test against a fake model needs a price row for it in the test database. Its `lib/agent/loop.ts` creates the Anthropic client with the SDK's defaults, which read `ANTHROPIC_BASE_URL`. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
