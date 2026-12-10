---
title: Exponential backoff
slug: exponential-backoff
summary: Exponential backoff is a retry strategy in which a client that receives a temporary failure waits before trying again, multiplying the wait after each failed attempt up to a cap; adding random jitter to the waits keeps many clients from retrying in step.
kind: term
ring: 3
category: Reliability
aliases: [backoff, retry with backoff, retries with backoff, backoff with jitter, jitter, Retry-After]
related: [idempotency, rate-limiting, webhook-signature-verification, agent-loop, http-status-codes]
figure: exponential-backoff-waits.svg
figure_caption: Each retry may wait up to twice as long as the last; jitter picks a point in that range.
sources:
  - title: Claude API errors (Retries) - Claude API Docs
    url: https://platform.claude.com/docs/en/api/errors
    read: 2026-12-10
  - title: Rate limits - Claude API Docs
    url: https://platform.claude.com/docs/en/api/rate-limits
    read: 2026-12-10
  - title: "RFC 9110: HTTP Semantics (sections 9.2.2 and 10.2.3)"
    url: https://www.rfc-editor.org/rfc/rfc9110
    read: 2026-12-10
  - title: "RFC 6585: Additional HTTP Status Codes (429 Too Many Requests)"
    url: https://www.rfc-editor.org/rfc/rfc6585
    read: 2026-12-10
  - title: Exponential Backoff and Jitter (Marc Brooker, AWS Architecture Blog, 4 March 2015)
    url: https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/
    read: 2026-12-10
  - title: Timeouts, retries, and backoff with jitter - Amazon Builders' Library
    url: https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter
    read: 2026-12-10
updated: 2026-12-10
---

## Overview

Networked services fail temporarily for many reasons: a server is overloaded, a rate limit is reached, a connection drops. Retrying often succeeds, but retrying immediately and repeatedly adds load to a service that may already be struggling. The Amazon Builders' Library article on the topic calls retries "selfish" for this reason: a client spends more of the server's time to improve its own chances.[^6]

Backoff addresses the load; jitter addresses timing. If many clients fail at the same moment and all wait the same doubling intervals, they return at the same moments too. Marc Brooker's 2015 simulation on the AWS Architecture Blog showed that plain exponential backoff still produced clusters of calls separated by idle gaps, and that randomising the waits spread the calls to a roughly constant rate and markedly reduced both the total work and the time to finish.[^5]

## How it works

### The wait

In capped exponential backoff, the wait grows by a constant factor after each failed attempt up to a maximum.[^5] With a base of 0.5 seconds and a factor of 2, the ceilings are 0.5, 1, 2, 4 and 8 seconds. With *full jitter* the actual wait is chosen at random between zero and that ceiling. Brooker compared this with two variants: *equal jitter*, which always keeps part of the backoff and randomises the rest, and *decorrelated jitter*, which bases the next maximum on the previous random wait. In his simulation, equal jitter did slightly more work and took much longer than full jitter, while the choice between full and decorrelated jitter was less clear.[^5]

![Two timelines of retries from many clients that failed together. Without jitter the dots form tight vertical stacks at a few moments with gaps between; with jitter the dots are spread evenly along the line.](figure:exponential-backoff-jitter.svg "Jitter turns synchronised retry spikes into an even flow.")

### Server hints

HTTP lets the server say how long to wait. The `Retry-After` header holds either a date or a number of seconds;[^3] RFC 6585 defines status 429 (Too Many Requests) for rate limiting and allows a `Retry-After` with it.[^4] On the Claude API a `retry-after` value is the number of seconds to wait, and earlier retries might fail.[^2] The API can also send `x-should-retry: true` or `false`.[^1]

### What to retry

| Response | Usually retry? | Notes for the Claude API |
|---|---|---|
| connection error, timeout | yes, if the request is idempotent | the official SDKs retry these[^1] |
| 408, 409, 429, 500 and above | yes | the SDKs' default set when no `x-should-retry` header is present[^1] |
| 429 caused by the monthly spend cap | no | no `retry-after`; retries fail until access resumes[^2] |
| 400, 401, 403, 404 and similar | no | the request itself must change |

The Claude SDKs retry a failed request up to two times by default, wait as long as `retry-after` says when it is present, and otherwise use exponential backoff between 0.5 and 8 seconds.[^1]

![Flow chart: send the request; if it succeeds, done; if the error is not retryable, fail; if no retries are left, fail; otherwise wait the larger of the jittered backoff and retry-after, then send again.](figure:exponential-backoff-flow.svg "A retry loop needs three exits: success, a permanent error, and a spent budget.")

## Example

The following self-contained Node.js function retries with full jitter, follows `x-should-retry` when present and never waits less than `retry-after`. Its base and cap mirror the range the Claude SDKs document. A scripted fake server and an injected `sleep` make it run instantly and deterministically.

```js
const RETRYABLE = new Set([408, 409, 429]);

async function withRetries(send, { maxRetries = 4, base = 500, cap = 8000,
                                   random = Math.random, sleep } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await send();
    if (res.status < 400) return res;

    const hint = res.headers["x-should-retry"];
    const retryable = hint !== undefined
      ? hint === "true"
      : RETRYABLE.has(res.status) || res.status >= 500;
    if (!retryable || attempt === maxRetries) return res;

    const ceiling = Math.min(cap, base * 2 ** attempt);
    let wait = Math.floor(random() * ceiling);           // full jitter: 0 .. ceiling
    const after = Number(res.headers["retry-after"]);
    if (Number.isFinite(after) && after >= 0) wait = Math.max(wait, after * 1000);
    await sleep(wait);
  }
}

// A scripted server: two overloads, one rate limit with retry-after, then success.
const replies = [
  { status: 529, headers: {} },
  { status: 529, headers: {} },
  { status: 429, headers: { "retry-after": "3" } },
  { status: 200, headers: {} },
];
const waits = [];
const res = await withRetries(async () => replies.shift(), {
  random: () => 0.5,
  sleep: async (ms) => { waits.push(ms); },
});
console.log(res.status, waits.join(" "));

const bad = await withRetries(async () => ({ status: 400, headers: {} }), { sleep: async () => {} });
console.log(bad.status);
```

Saved as an ES module (`.mjs`) and run, it prints `200 250 500 3000` and then `400`: the two overload responses wait half of ceilings 0.5 s and 1 s, the rate-limited response waits the three seconds the server asked for, and the 400 is returned at once without a retry.

## Common mistakes

- **Retrying non-idempotent operations blindly.** RFC 9110 says a client should not automatically retry a request with a non-idempotent method unless it knows the request is in fact idempotent or was never applied.[^3] An [[idempotency|idempotency]] key makes such retries safe.
- **No jitter.** Synchronised clients turn one failure into repeated spikes.[^5]
- **No cap and no limit.** Waits must stop growing, and the number of attempts must be bounded; otherwise a permanent failure becomes an endless loop.[^6]
- **Retrying at every layer.** When each of several stacked services retries independently, attempts multiply; the Builders' Library article's example of a five-deep call stack with three retries at each layer ends with database load increased 243-fold, and the article recommends retrying at a single point in the stack.[^6]
- **Ignoring `retry-after`.** A server that names a delay usually knows better than a local formula; retrying sooner may simply fail again.[^2]
- **Treating every 429 alike.** On the Claude API a 429 can also mean the monthly spend cap was reached, which no amount of waiting within a request's lifetime fixes.[^2]
