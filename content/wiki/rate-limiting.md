---
title: Rate limiting
slug: rate-limiting
summary: Rate limiting is the practice of capping how many requests, or how much work, a client may submit to a service within a period of time. Excess requests are rejected or delayed; HTTP services commonly answer them with status 429 Too Many Requests.
kind: term
ring: 3
category: Reliability
aliases: [rate limit, rate limits, rate limiter, rate limiters, rate-limited, token bucket, token buckets, Too Many Requests]
related: [exponential-backoff, plan-caps, usage-metering, tokens, http-status-codes]
figure: rate-limiting-bucket.svg
figure_caption: A token bucket refills at a steady rate; each request takes its cost out.
sources:
  - title: "RFC 6585: Additional HTTP Status Codes (section 4, 429 Too Many Requests)"
    url: https://www.rfc-editor.org/rfc/rfc6585
    read: 2026-12-11
  - title: "RFC 9110: HTTP Semantics (section 10.2.3, Retry-After)"
    url: https://www.rfc-editor.org/rfc/rfc9110
    read: 2026-12-11
  - title: Rate limits - Claude API Docs
    url: https://platform.claude.com/docs/en/api/rate-limits
    read: 2026-12-11
  - title: "RFC 2697: A Single Rate Three Color Marker"
    url: https://www.rfc-editor.org/rfc/rfc2697
    read: 2026-12-11
  - title: How we built rate limiting capable of scaling to millions of domains (Cloudflare blog, 7 June 2017)
    url: https://blog.cloudflare.com/counting-things-a-lot-of-different-things/
    read: 2026-12-11
  - title: RateLimit header fields for HTTP (draft-ietf-httpapi-ratelimit-headers) - IETF Datatracker
    url: https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/
    read: 2026-12-11
updated: 2026-12-17
publish: 2026-12-17
---

## Overview

A service shared by many clients has finite capacity, and one client in a loop or a sudden burst can slow it for everyone. A rate limiter counts what each client submits and refuses what exceeds an agreed rate. The IETF draft on rate-limit headers lists the usual motives: avoiding overload, distributing resources fairly, and enforcing policies such as monetization.[^6]

HTTP has a status code for the refusal. RFC 6585 (April 2012) defines 429 Too Many Requests for a user who has sent too many requests in a given amount of time, says the response should explain the condition, and allows a `Retry-After` header saying how long to wait.[^1] `Retry-After` holds either a date or a number of seconds.[^2] RFC 6585 deliberately leaves open how the server identifies the user and how it counts.[^1]

Applications built on model APIs meet rate limiting from both sides: the provider limits them, and they limit their own users.

## How it works

### Algorithms

| Algorithm | State per client | Bursts | Notes |
|---|---|---|---|
| Fixed window | one counter per window | up to twice the limit across a window boundary | simplest; counter resets at fixed times[^5] |
| Sliding window log | a timestamp per request | none beyond the limit | counts the last period exactly; memory and processing grow with traffic[^5] |
| Sliding window counter | two counters | small | weights the previous window by its overlap with the last full window[^5] |
| Token bucket | level and last update time | up to the bucket's capacity | refills continuously; requests may cost different amounts[^3][^4] |

The **fixed window** resets its counter at regular intervals. Cloudflare's 2017 description of its rate limiter calls this the most naive implementation, because the resets let regular traffic spikes through.[^5] Its **sliding window** approximation estimates the rate from the current window's count plus the previous window's count scaled by how much of it still falls inside the last minute: with a limit of 50 per minute, 42 requests in the previous minute and 18 in the first 15 seconds of this one, the estimate is 42 × 45/60 + 18 = 49.5. In Cloudflare's analysis of 400 million requests from 270,000 sources, 0.003 % were wrongly allowed or limited.[^5]

The **token bucket** holds up to a fixed number of tokens and is refilled at a constant rate; a request is admitted if the bucket holds at least its cost, which is then removed. RFC 2697 (September 1999), a traffic meter for networks, specifies buckets that are refilled a fixed number of times per second up to a maximum size, and from which an arriving packet that fits removes as many tokens as it has bytes; a packet that does not fit removes none.[^4] Costs of more than one unit suit model APIs, where work is measured in [[tokens|tokens]].

![Two timelines of one client sending a full minute's quota just before and just after a minute boundary. With a fixed window both bursts are admitted, twice the limit within two seconds. With a token bucket the second burst is refused because the bucket refills gradually.](figure:rate-limiting-boundary.svg "A fixed window can admit twice its limit across a boundary; a token bucket cannot.")

### Rate limits on a model API

The Claude API uses the token bucket algorithm: capacity is replenished continuously up to the maximum instead of being reset at fixed intervals.[^3] Its documentation on 11 December 2026 described:[^3]

- separate limits for requests per minute (RPM), input tokens per minute (ITPM) and output tokens per minute (OTPM), per model class and usage tier, set for the whole organization;
- that ITPM is estimated when a request starts and corrected as it runs, counts only uncached input, while OTPM counts output as it is generated and does not depend on `max_tokens`;
- `anthropic-ratelimit-*` response headers with the limit, the remainder and the reset time for each kind, and a `retry-after` header on many 429 responses;
- ramp limits, which can return 429 after a sharp increase in usage even below the per-minute limits.

Every user of an application built on one organization draws from the same buckets, so applications usually add a per-user limiter, keyed by their own user id, in front of their model calls.

![Requests from users A, B and C each pass a per-user bucket in the application; admitted requests share the organization's RPM, ITPM and OTPM buckets at the provider](figure:rate-limiting-layers.svg "Per-user buckets in the application keep one user from draining the shared limit.")

### Telling clients the limits

No finished standard advertises limits beyond `Retry-After`. An IETF working-group draft defines two fields, `RateLimit-Policy` for the quota policies and `RateLimit` for the quota currently available, for example `RateLimit-Policy: burst;q=100;w=60,"daily";q=1000;w=86400`. On 11 December 2026 it was an active Internet-Draft at revision 12, not an RFC.[^6] Providers meanwhile use their own names, such as the `anthropic-ratelimit-*` headers.[^3]

## Example

The following Node.js script implements a per-user token bucket whose cost is counted in model tokens, and compares it with a fixed window at a window boundary. Time is passed in as a number of milliseconds, so the run is deterministic.

```js
function tokenBucket({ capacity, ratePerSec }) {
  const buckets = new Map();                     // key (user id) -> { level, at }
  return function take(key, cost, nowMs) {
    const b = buckets.get(key) ?? { level: capacity, at: nowMs };
    b.level = Math.min(capacity, b.level + ((nowMs - b.at) / 1000) * ratePerSec);
    b.at = nowMs;
    buckets.set(key, b);
    if (cost > capacity) return { ok: false, status: 400 };       // can never fit
    if (b.level >= cost) { b.level -= cost; return { ok: true, left: Math.floor(b.level) }; }
    const retryAfter = Math.ceil((cost - b.level) / ratePerSec);  // seconds until it fits
    return { ok: false, status: 429, headers: { "retry-after": String(retryAfter) } };
  };
}

function fixedWindow({ limit, windowMs }) {
  const counts = new Map();
  return function take(key, cost, nowMs) {
    const id = `${key}:${Math.floor(nowMs / windowMs)}`;
    const used = counts.get(id) ?? 0;
    if (used + cost > limit) return { ok: false };
    counts.set(id, used + cost);
    return { ok: true };
  };
}

// Per user: 60,000 model tokens per minute, so 1,000 per second.
const bucket = tokenBucket({ capacity: 60_000, ratePerSec: 1_000 });
console.log(bucket("ana", 50_000, 0));        // a large request
console.log(bucket("ana", 20_000, 1_000));    // one second later: 11,000 available
console.log(bucket("ana", 20_000, 10_000));   // ten seconds later: 20,000 available
console.log(bucket("ben", 20_000, 1_000));    // another user has a bucket of their own

// The boundary burst: 60,000 just before a window ends and 60,000 just after.
const windowed = fixedWindow({ limit: 60_000, windowMs: 60_000 });
const fresh = tokenBucket({ capacity: 60_000, ratePerSec: 1_000 });
for (const [t, cost] of [[59_000, 60_000], [61_000, 60_000]]) {
  console.log(`t=${t / 1000}s`, "fixed:", windowed("ana", cost, t).ok, "bucket:", fresh("ana", cost, t).ok);
}
```

Saved as an `.mjs` file and run with Node.js 22, it prints:

```text
{ ok: true, left: 10000 }
{ ok: false, status: 429, headers: { 'retry-after': '9' } }
{ ok: true, left: 0 }
{ ok: true, left: 40000 }
t=59s fixed: true bucket: true
t=61s fixed: true bucket: false
```

The refused request is told to wait nine seconds, and succeeds once they have passed; another user is unaffected. In the last two lines the fixed window admits twice its limit within two seconds, while the bucket refuses the second burst. In a real application the cost of a model call is not known until the response arrives, so the limiter can charge an estimate up front (counted input plus `max_tokens`) and correct it afterwards, as the Claude API itself does for input tokens.[^3] In production the state lives in a shared store, updated atomically.

## Common mistakes

- **Counting requests when the cost is in tokens.** Model requests vary enormously in size.
- **One limiter per process.** With several servers, each in-memory limiter allows the full rate, so the effective limit multiplies.
- **Treating every 429 alike.** On the Claude API a 429 can mean a rate limit, a ramp limit or the monthly spend cap; the spend-cap response has no `retry-after`, and retries fail until access resumes.[^3]
- **Retrying at once.** Ignoring `Retry-After` and retrying in a tight loop prolongs the overload; see [[exponential-backoff|exponential backoff]].
- **Limiting by IP address for signed-in users.** Users behind one network share an address, while one user can use many; RFC 6585 mentions authentication credentials as one way to identify the user.[^1]
- **Caching 429 responses.** RFC 6585 says they must not be stored by a cache.[^1]
