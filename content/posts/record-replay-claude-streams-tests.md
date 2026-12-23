---
title: "Test your streaming agent endpoint without calling Claude: record once, replay in CI"
description: "How to test a Next.js route that streams a Claude agent loop, without API calls in CI: record real streaming responses once as fixtures, replay them through a fake client, cover tool calls, errors and disconnects, and keep the fixtures honest when the API changes."
date: 2027-01-06
slug: record-replay-claude-streams-tests
tags: [ai, testing, typescript, nextjs]
---

<p class="lede">Your agent route is the most important code in the product and the least tested. It streams, it calls tools, it meters usage, and every real run costs money and gives a slightly different answer. This post makes it testable: record a few real streams once, then replay them byte for byte in every test run, for free and the same every time.</p>

## What to test, and what not

Tests of an agent route are not tests of the model. You are not checking that Claude answers well; [evals](/blog/evals-for-claude-agents-typescript/) do that. You are checking your own code around the model:

- the route turns model events into the right events for the browser,
- tool calls are run and their results sent back in the right shape,
- usage is recorded once per model call, with the right token counts,
- errors, refusals and the turn limit end the run the way you intended,
- a disconnect stops the run.

All of that can be tested with a recorded response. None of it needs a live model.

## Record real responses once

Write a small script that calls the API with the stream on and saves the raw events. Use real requests from your product: a plain answer, a turn with one tool call, a turn with two parallel tool calls, a refusal.

```ts
// scripts/record-fixture.ts  (run by hand, never in CI)
const stream = client.messages.stream({ model, max_tokens: 1024, system, tools, messages });
const events: unknown[] = [];
for await (const event of stream) events.push(event);
await writeFile(`tests/fixtures/claude/${name}.json`, JSON.stringify({ request: { model, messages }, events }, null, 2));
```

Each fixture is the exact sequence of stream events: `message_start`, the content block events with their deltas, `message_delta` with the stop reason and final usage, and `message_stop`. Keep them small; a fixture is a few dozen events, not a long essay.

Check fixtures into the repository. Remove anything personal from the requests before you commit; record with test data, not a real user's conversation.

## Replay through a fake client

Your loop should get its client from one place, so a test can swap it. Then the fake replays the saved events:

```ts
// tests/helpers/fake-claude.ts
export function fakeClient(fixtures: string[]) {
  const queue = fixtures.map((f) => JSON.parse(readFileSync(`tests/fixtures/claude/${f}.json`, "utf8")));
  const calls: unknown[] = [];
  return {
    calls,
    messages: {
      stream(params: unknown) {
        calls.push(params);
        const next = queue.shift();
        if (!next) throw new Error("fake client: no fixture left for this call");
        return replay(next.events);
      },
    },
  };
}
```

`replay` returns an object with the parts of the stream interface your loop uses, such as an async iterator over the events, a `text` event, and `finalMessage()` built from the events. If your loop only uses `finalMessage()` and the text callback, the fake only needs those two. Fewer methods means fewer places where the fake can differ from the real thing.

One fixture per model call: a run with one tool call needs two fixtures, the turn that calls the tool and the turn that answers with its result.

## Tests that read like the product

```ts
test("a tool call is run and its result goes back in one user message", async () => {
  const claude = fakeClient(["tool-call-search", "answer-after-search"]);
  const events = await collect(postAgent({ message: "What changed in 0.6?" }, { claude }));

  assert.deepEqual(events.map((e) => e.type), ["tool_call", "tool_result", "text", "done"]);
  const second = claude.calls[1] as { messages: Anthropic.MessageParam[] };
  const last = second.messages.at(-1)!;
  assert.equal(last.role, "user");
  assert.ok((last.content as Anthropic.ToolResultBlockParam[]).every((b) => b.type === "tool_result"));
});

test("usage is recorded once per model call", async () => {
  const claude = fakeClient(["tool-call-search", "answer-after-search"]);
  await collect(postAgent({ message: "What changed in 0.6?" }, { claude, userId: testUser }));
  const rows = await usageRowsFor(testUser);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].inputTokens, fixtureUsage("tool-call-search").input_tokens);
});
```

The second test is the one that catches billing bugs: a refactor that records usage twice, or records the first turn's tokens for every turn. It needs a test database, which is worth having for this alone.

## Errors and edge cases

Some cases are hard to record on demand, so write them by hand as small fixtures:

- **An API error.** The fake throws an error of the SDK's error class with status 529 or 429 on the first call. Test what your [retry handling](/blog/claude-api-errors-retries-agent-loop/) and the user see.
- **max_tokens.** A fixture whose `message_delta` has `stop_reason: "max_tokens"`, and a tool use block cut off in the middle. Your loop must not try to run that tool; see [stop reasons](/blog/handle-claude-stop-reasons-agent/).
- **Turn limit.** A queue of tool-call fixtures longer than your limit. Assert the run ends with your error, not an endless loop.
- **Disconnect.** Abort the request's signal after the first text event. Assert the fake saw the signal and no second model call was made.

Hand-written fixtures should copy the shape of a recorded one. Start from a real file and change only what the case needs.

## Keep the fixtures honest

Recorded fixtures go stale. The API adds fields, a new model sends a new content block type, your SDK version changes how it parses events. Two habits keep them honest:

- **Re-record on purpose.** When you upgrade the SDK or [change the model](/blog/move-claude-product-to-new-model/), run the record script again and look at the diff. Unexpected new fields are information.
- **One live smoke test.** Keep a single test that calls the real API, outside the normal test run, for example in a manual CI job or before a release. It checks that the real stream still fits your code. Use the cheapest model and a tiny prompt; it costs fractions of a cent.

Everything else stays offline, fast and free, and runs on every push.

## Summary

- Test your code around the model, not the model; evals are separate.
- Record a few real streams as fixtures: plain answer, tool call, parallel calls, refusal.
- Replay them through a fake client that implements only what your loop uses.
- One fixture per model call; assert the events, the tool results and the usage rows.
- Hand-write fixtures for errors, max_tokens, the turn limit and disconnects.
- Re-record when the SDK or model changes, and keep one live smoke test.

<!-- site-only -->

*Agentwright Starter's tests run without the Claude API: `tests/tools.test.ts` checks the tool definitions, and the database tests check metering against a real Postgres when `TEST_DATABASE_URL` is set. `scripts/smoke-agent.ts` is its one live check against the API, run by hand. Recorded stream fixtures for the agent route are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
