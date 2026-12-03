---
title: "When the connection drops mid-answer: resumable streams for a Claude agent"
description: "What happens to a streamed agent run when the user's connection drops, the two designs (stop the run, or let it finish and resume), an append-only event log with sequence numbers, replay with SSE ids and Last-Event-ID, batching text deltas, client reconnects, cleanup, and the cost of runs nobody is watching."
date: 2026-12-30
slug: resume-agent-stream-after-disconnect
tags: [ai, nextjs, postgres, webdev]
---

<p class="lede">A phone switches from Wi-Fi to mobile data, a laptop lid closes, a proxy cuts an idle connection. If your agent streams its answer over one HTTP response, that answer is gone, and the user either waits for nothing or asks again and pays twice. This post covers the two honest designs for a dropped stream and builds the second one: runs that keep going and a stream the browser can pick up where it left off.</p>

## What happens today

The usual first version, and the one in our [streaming post](/blog/stream-claude-agent-sse-nextjs/), ties the run to the request: the route starts the agent loop and writes events into the response. When the connection drops, one of two things happens, depending on how the route handles the abort signal:

- **The run stops.** Nothing more is spent, and nothing more is produced. The user sees half an answer, or none.
- **The run continues, unwatched.** It finishes, tokens are paid for, and the output goes nowhere unless the route saves it at the end.

Both are acceptable for a first version. The second is a bug if nothing is saved, because you pay for an answer nobody can see.

## Two designs

**Design A: stop on disconnect.** Pass the request's abort signal into the loop, as in our post on [cancelling runs](/blog/cancel-claude-agent-runs-abortcontroller/), and save the conversation up to the last complete turn. When the user comes back, they see what was finished and can ask again. Simple, cheap, and the right default for short answers.

**Design B: the run outlives the connection.** The run is started by one request and written to the database as it goes; any number of later requests can read it. A dropped connection costs nothing but a reconnect. This is worth it when runs are long (many tool calls, minutes rather than seconds) or when users are often on mobile.

The rest of this post is design B.

## A run and its events

Two tables. A run row says who it belongs to and whether it is finished; the events table is an append-only log, one row per event, in order:

```sql
CREATE TABLE agent_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL,
  status          text NOT NULL DEFAULT 'running',   -- running | done | error | cancelled
  created_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz
);

CREATE TABLE agent_run_events (
  run_id  uuid NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
  seq     integer NOT NULL,
  type    text NOT NULL,     -- text | tool_call | tool_result | usage | error | done
  data    jsonb NOT NULL,
  PRIMARY KEY (run_id, seq)
);
```

`seq` is the whole trick. Every event has a number; a client that has seen up to 41 asks for everything after 41.

## Writing events without a row per token

A text delta can be a few characters, and a long answer has hundreds of them. One insert per delta is wasteful. Buffer text and flush it every 250 ms or when it reaches a few hundred characters; write other events (tool calls, results, usage) immediately, after flushing any pending text so the order stays right:

```ts
export function runWriter(runId: string) {
  let seq = 0;
  let text = "";
  let timer: NodeJS.Timeout | null = null;

  async function write(type: string, data: unknown) {
    await db.insert(agentRunEvents).values({ runId, seq: ++seq, type, data });
  }
  async function flushText() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!text) return;
    const delta = text;
    text = "";
    await write("text", { delta });
  }

  return {
    text(delta: string) {
      text += delta;
      if (text.length >= 400) void flushText();
      else if (!timer) timer = setTimeout(() => void flushText(), 250);
    },
    async event(type: string, data: unknown) {
      await flushText();
      await write(type, data);
    },
  };
}
```

`seq` is kept in memory because only one process writes a given run. The primary key on `(run_id, seq)` turns any mistake there into an error instead of a silently reordered log.

The run itself needs somewhere to execute that is not the user's request. A [background job worker](/blog/background-agent-jobs-postgres-skip-locked/) is the most robust choice; some platforms also let a function keep working after its response is sent. Either way, `POST /api/runs` only creates the run row, hands the job off, and returns the run id.

## Reading: replay, then follow

The read endpoint does two things in one response: send every stored event after the client's last one, then keep sending new events until the run ends.

Server-sent events have resume built in. If each event carries an `id:` line, the browser's `EventSource` remembers the last one and sends it in a `Last-Event-ID` header when it reconnects. Use `seq` as the id:

```ts
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const run = await db.query.agentRuns.findFirst({
    where: and(eq(agentRuns.id, id), eq(agentRuns.userId, user.id)),   // only the owner's runs
  });
  if (!run) return new Response(null, { status: 404 });

  const url = new URL(req.url);
  let after = Number(req.headers.get("last-event-id") ?? url.searchParams.get("after") ?? 0) || 0;
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      while (!req.signal.aborted) {
        const events = await db.select().from(agentRunEvents)
          .where(and(eq(agentRunEvents.runId, id), gt(agentRunEvents.seq, after)))
          .orderBy(agentRunEvents.seq).limit(500);
        for (const e of events) {
          controller.enqueue(enc.encode(`id: ${e.seq}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`));
          after = e.seq;
          if (e.type === "done" || e.type === "error") { controller.close(); return; }
        }
        if (events.length === 0) await sleep(400, req.signal);
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
}
```

Polling every 400 ms is plenty for text a person reads, and it works on any Postgres host. If you want lower latency, Postgres `LISTEN/NOTIFY` can wake the loop instead of the timer, but keep the `seq > after` query either way: a notification only says "look again", the table is the truth.

## The client

`EventSource` only does GET and cannot set headers, which fits here: the read endpoint is a GET and same-origin cookies carry the session. Reconnects are automatic; the only job is not to show an event twice:

```ts
function follow(runId: string, onEvent: (type: string, data: any) => void) {
  let last = 0;
  const es = new EventSource(`/api/runs/${runId}/events`);
  for (const type of ["text", "tool_call", "tool_result", "usage", "error", "done"]) {
    es.addEventListener(type, (e) => {
      const seq = Number((e as MessageEvent).lastEventId);
      if (seq <= last) return;            // already shown
      last = seq;
      onEvent(type, JSON.parse((e as MessageEvent).data));
      if (type === "done" || type === "error") es.close();
    });
  }
  return () => es.close();
}
```

If you stream with `fetch` instead (for example to POST a body), track `last` yourself and pass it as `?after=` when you reconnect, with a backoff of one, two, four seconds.

Store the active run id with the conversation. When the user reopens the page, the client checks for a running run and follows it from `after=0`: the replay rebuilds the answer so far, then live events continue. A refresh is now harmless.

## Runs nobody is watching

Design B pays for every run to the end, including those the user abandoned. Three limits keep that in check:

- **A stop button** that sets `status = 'cancelled'`; the loop checks it between turns and stops, as it would on an abort signal.
- **The usual caps.** Turn limits and [per-user spend limits](/blog/per-user-spend-limits-in-dollars/) apply to background runs exactly as to streamed ones; metering happens in the loop, not in the stream.
- **One running run per conversation.** A second message while a run is going should wait or cancel the first, not start a parallel bill. A partial unique index on `(conversation_id) WHERE status = 'running'` enforces it.

## Cleanup

The event log is only needed until the run's result is saved in the conversation. Once a run is done and the final messages are written, delete its events after a day or so (keep them longer only if you use them for [tracing](/blog/trace-claude-agent-runs-postgres/)). The run row can stay; it is small and useful for support.

## Testing it

Start a long run, then use the browser's network panel to go offline for ten seconds and back online. The answer should continue from where it stopped, with no repeated or missing text. Then close the tab mid-run, reopen the conversation, and check that the full answer is there. Both tests take a minute and catch most mistakes in the replay logic.

## Summary

- Decide first: stop on disconnect (simple, cheap) or let the run finish and resume (better for long runs and mobile users).
- For resumable runs, write every event to an append-only table with a sequence number, batching text deltas.
- Use the sequence number as the SSE `id`; replay `seq > Last-Event-ID`, then follow new events until `done`.
- Run the agent outside the user's request, and keep stop buttons, caps and one-run-per-conversation in place.
- Delete event rows once the result is saved.

<!-- site-only -->

*Agentwright Starter streams each run over SSE from `POST /api/agent` and stops the run when the browser disconnects (it passes `req.signal` to the loop in `app/api/agent/route.ts`); the conversation is saved when the run finishes. It has no resumable streams; this post is how we would add them. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
