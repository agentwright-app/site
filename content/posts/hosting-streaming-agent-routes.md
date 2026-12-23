---
title: "Where to host a streaming agent route: request time limits, idle timeouts and long runs"
description: "What to check before you pick hosting for a Claude agent that streams for minutes: maximum request duration, idle timeouts on proxies, response buffering, cold starts, paying for time spent waiting on the model, and when to move long runs off the request into a background worker."
date: 2027-01-31
slug: hosting-streaming-agent-routes
tags: [ai, nextjs, devops, architecture]
---

<p class="lede">A normal API request lasts a few hundred milliseconds. An agent run that calls several tools can stream for one or two minutes, and a hard task longer. Most hosting works fine for the first and has surprises for the second: runs cut off at a time limit, streams that arrive all at once at the end, connections closed while the model is thinking. This post lists what to check, whichever platform you use.</p>

## 1. Maximum request duration

Every platform has a limit on how long one request may run. Serverless functions in particular have a default that may be lower than your longest runs, and a higher maximum you can opt into, sometimes only on paid plans. In Next.js you can set it per route:

```ts
// app/api/agent/route.ts
export const runtime = "nodejs";
export const maxDuration = 300; // seconds; the platform's own maximum still applies
```

Check your platform's current limits, then set your agent's [run deadline](/blog/tool-timeouts-slow-tools-agent-loop/) clearly below the route's limit. Your loop should end a run with a final answer; the platform ending it gives the user a broken stream and you a run that may have used tokens without saving anything.

## 2. Idle timeouts

Separate from the total limit, load balancers and proxies close connections that send nothing for a while, often somewhere between 30 and 120 seconds. During a long tool call or a model turn with extended thinking, your stream may be silent long enough to hit it.

Send a heartbeat. In server-sent events, a comment line is ignored by the client:

```ts
const heartbeat = setInterval(() => controller.enqueue(encoder.encode(": ping\n\n")), 15_000);
try { /* run the agent */ } finally { clearInterval(heartbeat); }
```

Every 15 seconds is safe for almost any proxy. If you [stream over SSE](/blog/stream-claude-agent-sse-nextjs/), this is three lines.

## 3. Buffering

Some proxies, CDNs and compression layers collect the response before forwarding it, so the user sees nothing until the run is over. Symptoms: streaming works locally and arrives in one piece in production.

Checks:

- Send `Content-Type: text/event-stream` and `Cache-Control: no-cache, no-transform`.
- For nginx in front of your app, `X-Accel-Buffering: no` disables its buffering for that response.
- Make sure compression is not applied to the stream, or that your platform flushes compressed chunks.
- Test in production with `curl -N` and watch the events arrive one by one.

## 4. Cold starts

A serverless function that has not run for a while starts cold: loading your code, opening a database connection. That adds to time to first token, which is what users perceive as speed. Keep the agent route's imports lean, open database connections lazily, and measure time to first token per region. If cold starts dominate, a platform option to keep instances warm or a small always-on server for the agent route can pay off.

## 5. Paying for waiting

On platforms that bill per function duration, a streaming route is billed for the whole run, and most of that time the function is waiting on the model. For an agent product with many long runs, this can become a real cost next to the model cost itself. Compare with your platform's pricing model: some bill active CPU time rather than wall time, some charge per instance-hour regardless of requests. Do the arithmetic with your own average run length and volume before it surprises you.

## 6. Disconnects and what happens to the run

When the user closes the tab, the platform may end the function, or let it run until it finishes. Decide what you want (stop the run to save cost, or finish and save the answer) and make it explicit in code with the request's abort signal; see [cancelling runs](/blog/cancel-claude-agent-runs-abortcontroller/) and [resuming streams](/blog/resume-agent-stream-after-disconnect/). Do not leave it to platform behaviour, which can change.

## When to move runs off the request

Some work should not live in a request at all:

- Runs that regularly take longer than your platform allows.
- Work the user does not watch: reports, imports, [scheduled runs](/blog/scheduled-agents-per-user-timetable/).
- Runs that must survive a deploy or a crash.

Move them to a background worker that reads a jobs table, and let the browser follow progress through a short polling endpoint or a resumable stream. The request then only starts the job and returns at once. It is more moving parts, so do it for the routes that need it, not by default.

## Summary

- Know your platform's maximum request duration; set `maxDuration` and keep your run deadline below it.
- Send an SSE comment every 15 seconds against idle timeouts.
- Disable buffering and compression on the stream; test with `curl -N` in production.
- Keep the route light to limit cold starts; measure time to first token.
- Check how your platform bills time spent waiting on the model.
- Handle disconnects explicitly with the abort signal.
- Move long or unwatched runs to a background worker.

<!-- site-only -->

*Agentwright Starter's agent route runs on the Node.js runtime with `maxDuration = 300` (`app/api/agent/route.ts`), streams `text/event-stream` and passes the request's abort signal to the model call; `docs/deploy.md` covers hosting. A heartbeat and background runs are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
