---
title: "Slow tools in an agent loop: timeouts, partial results and what to tell the model"
description: "How to keep one slow tool from stalling a Claude agent: a timeout per tool with AbortSignal, a tool result the model can act on when time runs out, retries that belong in the tool and not the loop, a budget for the whole run, and showing progress to the user while a tool works."
date: 2027-01-02
slug: tool-timeouts-slow-tools-agent-loop
tags: [ai, typescript, llm, performance]
---

<p class="lede">The model is fast. The tools are where time goes: a search API that hangs, a database query without an index, a third-party endpoint that answers in 40 seconds on a bad day. In a loop that waits for every tool result before the next turn, one slow tool holds the whole answer. This post gives every tool a deadline and turns a timeout into something the model can work with.</p>

## Where the time goes

Measure first. If you [trace agent runs](/blog/trace-claude-agent-runs-postgres/), split each run into model time and tool time. In most agent products we have looked at, the model turns are a few seconds each and fairly predictable, while tool time has a long tail: the median is fine, the slowest percent is terrible. That tail is what users notice, and a timeout is what cuts it.

## A timeout per tool

Give every tool its own deadline, set by what the tool does, not one global number:

```ts
type ToolDef = {
  name: string;
  timeoutMs: number;            // search: 8s, sql: 5s, fetch_page: 15s
  run: (input: unknown, signal: AbortSignal) => Promise<unknown>;
};

async function runWithTimeout(tool: ToolDef, input: unknown, parent?: AbortSignal) {
  const signal = AbortSignal.any([AbortSignal.timeout(tool.timeoutMs), ...(parent ? [parent] : [])]);
  return tool.run(input, signal);
}
```

Two details matter:

- **Pass the signal into the work.** A `Promise.race` against a timer returns early but leaves the request running in the background. Hand the signal to `fetch`, to your database driver's cancel, to whatever does the work, so a timed-out tool actually stops.
- **Combine it with the run's signal.** When the user [cancels the run](/blog/cancel-claude-agent-runs-abortcontroller/) or closes the tab, `AbortSignal.any` stops the tool too.

## A timeout is a tool result, not a crash

When a tool times out, the loop should not throw. The model asked for something and is waiting for an answer; give it one it can reason about:

```ts
try {
  const result = await runWithTimeout(tool, block.input, runSignal);
  return { type: "tool_result", tool_use_id: block.id, content: JSON.stringify(result) };
} catch (e) {
  if (runSignal?.aborted) throw e; // the user stopped the run: end it
  const timedOut = (e as Error).name === "TimeoutError";
  return {
    type: "tool_result",
    tool_use_id: block.id,
    is_error: true,
    content: timedOut
      ? `${tool.name} did not answer within ${tool.timeoutMs / 1000}s. The service may be slow right now. Answer with what you have, or try a narrower request once.`
      : `Tool error: ${(e as Error).message}`,
  };
}
```

With `is_error: true` and a plain sentence, the model usually does something sensible: it answers from the other results, asks the user a question, or retries once with a smaller query. Saying what happened and what is allowed next ("try a narrower request once") works better than a bare `TIMEOUT`.

Tell the model about it in the tool description as well, one line: "This tool can time out on very broad queries; prefer specific ones." [Tool descriptions](/blog/write-tool-descriptions-claude-uses-well/) are cached with the rest of the prefix, so the line costs almost nothing per request.

## Partial results beat no results

Some tools can return part of the work. A search over several sources, a crawl of several pages, a batch of database lookups: collect what finished before the deadline and say what is missing.

```ts
const settled = await Promise.allSettled(sources.map((s) => s.search(q, signal)));
const done = settled.flatMap((r, i) => (r.status === "fulfilled" ? [{ source: sources[i].name, hits: r.value }] : []));
const missing = sources.filter((_, i) => settled[i].status === "rejected").map((s) => s.name);
return { results: done, missing, note: missing.length ? `No answer in time from: ${missing.join(", ")}` : undefined };
```

That is not an error: the model gets real data and knows its limits, and can say so to the user.

## Retries belong inside the tool

Where should a retry live: in the tool, or in the loop by letting the model call again? For transient failures (a 503, a connection reset), retry inside the tool, with a short backoff and within the tool's own deadline. The model never sees it and no tokens are spent.

For a timeout, do not retry silently with the same input. The same query will likely be slow again, and the user is already waiting. Return the timeout and let the model decide, as above. One retry with a narrower input is a good use of a turn; three identical retries are not.

The same split applies to [errors from the Claude API itself](/blog/claude-api-errors-retries-agent-loop/): the SDK retries overloaded and rate-limited calls for you, and your loop decides what happens after that.

## A budget for the whole run

Per-tool timeouts do not bound the run. Ten turns of eight-second tools is still over a minute. Add a deadline for the run and check it before each turn:

```ts
const runDeadline = Date.now() + 90_000;

for (let turn = 0; turn < MAX_TURNS; turn++) {
  const left = runDeadline - Date.now();
  if (left < 10_000) {
    messages.push({ role: "user", content: "Time is almost up. Answer now with what you have; do not call more tools." });
  }
  // ... call the model; pass tool_choice: { type: "none" } when left < 10_000
}
```

When time is short, `tool_choice: { type: "none" }` makes the next turn an answer, not another tool call. The user gets something instead of a spinner that ends in an error. Keep the request otherwise identical: the tool definitions stay in the request, and in our own tests switching `tool_choice` from `auto` to `none` still read the cached prefix. Check the `cache_read_input_tokens` of that last turn in your logs to confirm it on your model.

Your hosting platform has its own limit on request duration. Set the run deadline well below it, so your loop ends the run, not the platform.

## Show progress while a tool runs

A slow tool feels slower when the screen says nothing. If you [stream events to the browser](/blog/stream-claude-agent-sse-nextjs/), send one when a tool starts and one when it finishes:

```ts
send({ type: "tool_start", name: block.name });
const result = await runWithTimeout(tool, block.input, runSignal);
send({ type: "tool_end", name: block.name, ms: Date.now() - started });
```

The client shows "Searching the docs…" with the tool's friendly name. People wait much longer for a visible step than for a blank screen, and a "taking longer than usual" label after five seconds costs one timer.

## Pick the numbers from your data

Do not guess timeouts. From your traces, take each tool's 95th or 99th percentile duration over the last two weeks and set the timeout a little above it. A tool that times out on more than one or two percent of calls has a real problem (a missing index, an overloaded dependency) that a timeout only hides; fix that, then tighten the number.

## Summary

- Measure model time and tool time separately; the tail is in the tools.
- Give each tool its own timeout and pass the signal into the real work.
- Return a timeout as an `is_error` tool result with a plain sentence, not an exception.
- Return partial results with a list of what is missing.
- Retry transient failures inside the tool; let the model decide after a timeout.
- Bound the whole run, and force a final answer with `tool_choice: none` when time is short.
- Stream tool start and end events so the user sees progress.

<!-- site-only -->

*Agentwright Starter's `lib/agent/loop.ts` runs every tool call of a turn in parallel and returns a failed tool as an `is_error` result with the error message, so one failure does not end the run; it has a 12-turn guard and passes the request's abort signal to the model call. Per-tool timeouts and a run deadline are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
