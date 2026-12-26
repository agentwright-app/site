---
title: Message Batches API
slug: message-batches-api
summary: The Message Batches API is a Claude API endpoint that accepts many Messages requests in one submission and processes them asynchronously. Results arrive within 24 hours, and all usage is billed at half the standard token prices.
kind: code
ring: 1
category: Claude API
aliases: [Batches API, Batch API, message batch, message batches]
related: [usage-metering, prompt-caching, rate-limiting, structured-outputs, http-status-codes, idempotency]
figure: message-batches-api-states.svg
figure_caption: A batch is in progress, possibly canceling, then ended; each request inside gets its own result.
sources:
  - title: Batch processing - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/batch-processing
    read: 2026-12-26
  - title: Retrieve Message Batch results - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/batches/results
    read: 2026-12-15
  - title: Pricing (batch processing) - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/pricing
    read: 2026-12-15
  - title: Rate limits (Message Batches API) - Claude API Docs
    url: https://platform.claude.com/docs/en/api/rate-limits
    read: 2026-12-15
  - title: Introducing the Message Batches API - Anthropic (8 October 2024)
    url: https://www.anthropic.com/news/message-batches-api
    read: 2026-12-15
  - title: Claude Developer Platform release notes - Claude API Docs
    url: https://platform.claude.com/docs/en/release-notes/api
    read: 2026-12-15
  - title: Thinking configuration (output limit) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/reference/configuration
    read: 2026-12-26
updated: 2026-12-26
publish: 2026-12-22
---

## Overview

Much model work has no one waiting for it: classifying a backlog of support tickets, summarising documents overnight, running an evaluation set. For such jobs the Claude API offers a second way in. Instead of one HTTP request per answer, a client submits a *message batch* holding many ordinary Messages requests, and collects the results later. The documentation says most batches finish in less than an hour, and that the trade for waiting is a 50 percent discount and higher throughput.[^1]

Each request in a batch is processed independently, and almost anything a Messages request can do is allowed: vision, tool use including server tools, system prompts, multi-turn conversations, extended thinking and most beta features.[^1]

## How it works

### Submitting

`POST /v1/messages/batches` takes a `requests` array. Each entry has a `custom_id` (1 to 64 letters, digits, hyphens or underscores, unique within the batch) and `params`, an ordinary Messages request body.[^1] A batch is limited to 100,000 requests or 256 MB, whichever comes first.[^1] The `params` are validated asynchronously, so a malformed request is reported only once the whole batch has ended; the documentation advises trying one request shape against the Messages API first.[^1] A batch cannot be changed after submission, only cancelled and replaced.[^1]

A few parameters are rejected inside a batch, as documented on 15 December 2026: `stream: true`, the fast-mode `speed` setting, server-side `fallbacks`, `max_tokens: 0` and async tool results.[^1]

### Processing and results

The batch's `processing_status` starts as `in_progress` and becomes `ended` when every request has a result; a cancelled batch passes through `canceling` and can still contain results for requests processed before the cancellation. `request_counts` shows how many requests are processing and how many have each result.[^1]

![Timeline from batch creation: most batches end within one hour; at 24 hours unfinished requests expire; results stay downloadable until 29 days after creation](figure:message-batches-api-timeline.svg "The 24-hour and 29-day limits both count from creation.")

Results become available when all requests have finished or after 24 hours, whichever comes first; requests not processed by then expire. Results can be downloaded for 29 days after the batch was *created*, as a `.jsonl` file with one line per request.[^1] The order of lines is not guaranteed, so results are matched to requests by `custom_id`.[^1][^2]

| Result type | Meaning | Billed |
|---|---|---|
| `succeeded` | holds the `message`, as a Messages response would | yes |
| `errored` | holds a standard error object, such as `invalid_request_error` or `api_error` | no |
| `canceled` | the batch was cancelled before this request ran | no |
| `expired` | the 24-hour limit passed before this request ran | no |

Results are typed as in the batch guide and results reference;[^1][^2] a failed request does not affect the others.[^1]

![One batch fans out into four kinds of per-request result: succeeded, used and billed; errored with a request error, to be fixed; errored with a server error, canceled or expired, to be resubmitted, none of them billed](figure:message-batches-api-results.svg "Every request gets one of four results; only succeeded ones are billed.")

### Price and limits

All batch usage, input and output, costs half the standard price. On the pricing page read on 15 December 2026, Claude Sonnet 5.5 cost $2 and $10 per million input and output tokens normally, and $1 and $5 in a batch.[^3] The discount stacks with prompt caching, but cache hits in batches are best effort, because requests run concurrently and in any order; the guide reports typical hit rates of 30 to 98 percent and suggests the one-hour cache lifetime for shared context.[^1]

Batches have rate limits of their own, shared across models: requests per minute to the batch endpoints and a cap on batch requests waiting in the processing queue, by usage tier. Anthropic's October 2024 announcement said batches do not affect the standard API rate limits.[^5] With the `output-300k-2026-03-24` beta header, batch requests on several models, including Claude Opus 5.5, Sonnet 5.5 and Haiku 5.5, may set `max_tokens` up to 300,000, which the synchronous API does not allow.[^1][^7] Claude Opus 5.6 and Sonnet 5.6 stay at 128,000 even with the header, and the error may show only when the batch ends.[^1] In a test on 26 December 2026, a batch that asked these two for 200,000 was accepted, and both requests came back as `errored`.

| | Messages API | Message Batches API |
|---|---|---|
| Answer arrives | in the response, or streamed | after the batch ends, as `.jsonl` |
| Price | standard | 50 % of standard[^3] |
| Rate limits | per model, per minute | separate batch limits[^4] |
| Streaming | yes | no[^1] |
| Output limit | standard `max_tokens` cap | up to 300,000 with a beta header, on some models[^1] |

## Example

The script builds a batch body with checked `custom_id` values, then sorts a results file in the documented line shape (written by hand here, out of order) into answers, requests to resubmit and requests to fix. Treating server errors as worth resubmitting is this example's policy, not the API's. It was run with Node.js 22; no API was called.

```js
const ID = /^[a-zA-Z0-9_-]{1,64}$/;

function buildBatch(items, params) {                 // items: [{ id, text }]
  const seen = new Set();
  for (const { id } of items) {
    if (!ID.test(id) || seen.has(id)) throw new Error(`bad or duplicate custom_id: ${id}`);
    seen.add(id);
  }
  if (items.length > 100_000) throw new Error("more than 100,000 requests");
  return { requests: items.map(({ id, text }) => ({
    custom_id: id,
    params: { ...params, messages: [{ role: "user", content: text }] },
  })) };
}

const TRANSIENT = new Set(["api_error", "overloaded_error", "timeout_error", "rate_limit_error"]);

function sortResults(batch, jsonl) {                 // results come in any order: match by custom_id
  const out = { done: {}, resubmit: [], fix: [], missing: [] };
  const byId = new Map(jsonl.trim().split("\n").map((line) => {
    const r = JSON.parse(line);
    return [r.custom_id, r.result];
  }));
  for (const { custom_id } of batch.requests) {
    const r = byId.get(custom_id);
    if (!r) out.missing.push(custom_id);
    else if (r.type === "succeeded") out.done[custom_id] = r.message.content[0].text;
    else if (r.type === "errored" && !TRANSIENT.has(r.error.error.type)) out.fix.push(custom_id);
    else out.resubmit.push(custom_id);             // canceled, expired, transient errors: not billed
  }
  return out;
}

const batch = buildBatch(
  [{ id: "ticket-101", text: "Summarise ticket 101" }, { id: "ticket-102", text: "Summarise ticket 102" },
   { id: "ticket-103", text: "Summarise ticket 103" }, { id: "ticket-104", text: "Summarise ticket 104" }],
  { model: "claude-sonnet-5-5", max_tokens: 512 },
);
const results = `
{"custom_id":"ticket-103","result":{"type":"expired"}}
{"custom_id":"ticket-101","result":{"type":"succeeded","message":{"content":[{"type":"text","text":"Refund requested."}],"stop_reason":"end_turn","usage":{"input_tokens":40,"output_tokens":6}}}}
{"custom_id":"ticket-104","result":{"type":"errored","error":{"type":"error","error":{"type":"invalid_request_error","message":"..."}}}}
{"custom_id":"ticket-102","result":{"type":"errored","error":{"type":"error","error":{"type":"overloaded_error","message":"..."}}}}`;
console.log(sortResults(batch, results));
try { buildBatch([{ id: "a b", text: "x" }], {}); } catch (e) { console.log(e.message); }
```

Saved as an `.mjs` file and run, it prints:

```text
{
  done: { 'ticket-101': 'Refund requested.' },
  resubmit: [ 'ticket-102', 'ticket-103' ],
  fix: [ 'ticket-104' ],
  missing: []
}
bad or duplicate custom_id: a b
```

The result lines arrive in the order 103, 101, 104, 102, and matching by id still assigns each one correctly. An invalid request would fail again unchanged, so it goes to `fix`; the overloaded and expired requests were not billed and can go into a new batch. A real job would also read each succeeded message's `stop_reason` and `usage`, and record usage at the batch price.

## Common mistakes

- **Relying on result order.** Lines can come in any order; `custom_id` is the only link.[^1][^2]
- **Validating only at the end.** Errors in `params` surface after the batch ends, possibly a day later; testing one request synchronously first avoids that.[^1]
- **Collecting results too late.** After 29 days from creation the results are gone, even if the batch ended late.[^1]
- **Expecting the five-minute cache to last.** Batch work can outlive it; the guide suggests the one-hour lifetime.[^1]
- **Metering batch usage at standard prices.** Usage is billed at half price, and stacked modifiers such as caching still apply.[^3]
- **Counting on a workspace spend limit as a hard stop.** The guide notes that high-throughput batch processing may go slightly over it.[^1]

## History

| Date | Event |
|---|---|
| 8 October 2024 | The Message Batches API opens in public beta: up to 10,000 queries per batch, processed within 24 hours, at a 50 % discount.[^5][^6] |
| 17 December 2024 | It becomes generally available without a beta header.[^6] |
| 19 December 2024 | A delete endpoint is added.[^6] |
| 30 March 2026 | A beta header raises the batch `max_tokens` cap to 300,000 on Claude Opus 4.6 and Sonnet 4.6.[^6] |

By 15 December 2026 the per-batch limit stood at 100,000 requests.[^1]
