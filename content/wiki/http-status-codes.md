---
title: HTTP status codes
slug: http-status-codes
summary: An HTTP status code is the three-digit number at the start of every HTTP response that says how the request turned out. For an API client, its first digit decides the next step: use the result, retry later, fix the request, renew credentials, or stop.
kind: term
ring: 3
category: Reliability
aliases: [HTTP status code, status code, status codes, HTTP status]
related: [exponential-backoff, rate-limiting, idempotency, stop-reason, streaming-responses, message-batches-api]
figure: http-status-codes-classes.svg
figure_caption: The first digit is the class, and a client must understand every class.
sources:
  - title: "RFC 9110: HTTP Semantics (section 15, Status Codes)"
    url: https://www.rfc-editor.org/rfc/rfc9110
    read: 2026-12-15
  - title: "RFC 6585: Additional HTTP Status Codes (section 4, 429 Too Many Requests)"
    url: https://www.rfc-editor.org/rfc/rfc6585
    read: 2026-12-15
  - title: Hypertext Transfer Protocol (HTTP) Status Code Registry - IANA
    url: https://www.iana.org/assignments/http-status-codes/
    read: 2026-12-15
  - title: Claude API errors - Claude API Docs
    url: https://platform.claude.com/docs/en/api/errors
    read: 2026-12-15
  - title: Rate limits (spend caps, retry-after) - Claude API Docs
    url: https://platform.claude.com/docs/en/api/rate-limits
    read: 2026-12-15
updated: 2026-12-23
publish: 2026-12-23
---

## Overview

A program that calls an API needs a rule for what to do next, and that rule rarely depends on the exact code. RFC 9110 (June 2022), the current definition of HTTP semantics, says that only the first digit categorises a response, and that a client "MUST understand the class of any status code" and treat a code it does not recognise as the x00 code of that class: an unknown 471 is handled as a 400.[^1] Valid codes run from 100 to 599; anything outside that range should be treated as a server error.[^1]

| Class | RFC 9110 meaning[^1] | Typical client action |
|---|---|---|
| 1xx | informational, interim | wait for the final response |
| 2xx | success | use the result |
| 3xx | further action needed | follow, or report |
| 4xx | bad syntax, or cannot be fulfilled | change something before trying again |
| 5xx | the server failed an apparently valid request | retry later, within a limit |

Codes are extensible. RFC 9110 asks that new ones be registered with IANA;[^1] the registry on 15 December 2026 listed, for example, 429 from RFC 6585 and left 512 to 599 unassigned.[^3] APIs still use codes outside the registry: the Claude API returns 529 when it is overloaded,[^4] a value the registry lists as unassigned.[^3]

## How it works

### Four decisions

For an API client, the codes that matter fall into four groups.

- **Retry.** 408 says the server did not receive a complete request in time, and the client may repeat it.[^1] 503 signals a temporary condition and may carry `Retry-After`.[^1] 429, from RFC 6585 (April 2012), means too many requests in a given time and may also carry `Retry-After`.[^2] Most 5xx responses belong here, with [[exponential-backoff|backoff]] and a limit.
- **Fix the request.** 400, 404, 413 (Content Too Large) and 422 point at the request itself,[^1] so sending it again unchanged is unlikely to help. RFC 9110 lets a server mark a 413 as temporary with `Retry-After`.[^1]
- **Renew credentials.** A 401 means the request lacked valid credentials; the client may repeat it with new ones.[^1] A 403 means the server refuses; the client should not repeat it automatically with the same credentials.[^1]
- **Stop.** Some conditions need a person: a billing problem, a quota exhausted for the month, a permanent permission change.

![Decision flow for one response: 2xx, use it and still check the body; a server hint not to retry or a quota exhausted, stop; 401, renew credentials; 403, stop; 408, 409, 429 or 5xx, retry with backoff while attempts remain; any other 4xx, fix the request](figure:http-status-codes-flow.svg "Server hints and error codes come first; the status class decides the rest.")

### The worked case: the Claude API

The Claude API documents its errors as status codes with a `type` in a JSON body. The table lists them as documented on 15 December 2026, with the action that the documentation, or the class, implies:[^4]

| Status | `error.type` | Meaning | Client action |
|---|---|---|---|
| 400 | `invalid_request_error` | format or content of the request; also a spend limit the organization set | fix the request, or raise the limit |
| 401 | `authentication_error` | key malformed, revoked or expired | replace the credential |
| 402 | `billing_error` | billing or payment details | stop; a person acts |
| 403 | `permission_error` | key lacks access to the resource | stop; change permissions |
| 404 | `not_found_error` | path or resource id | fix the request |
| 409 | `conflict_error` | conflict with a resource's state | resolve, then retry |
| 413 | `request_too_large` | over the byte limit, 128 MB for Messages | shrink the request |
| 429 | `rate_limit_error` | rate limit, ramp limit or monthly spend cap[^5] | wait and retry; stop on the spend cap |
| 500 | `api_error` | unexpected internal error | retry unless told not to |
| 504 | `timeout_error` | timed out while processing | retry, or stream long requests |
| 529 | `overloaded_error` | API temporarily overloaded | retry with backoff |

Three refinements sit on top of the status. The official SDKs follow an `x-should-retry` header when it is present, and otherwise retry connection errors, timeouts, 408, 409, 429 and 500 and above, up to two times by default.[^4] One `type` can cover several causes, so some errors add `error.details.error_code`: on the Messages API, a 429 that hit the monthly spend cap carries `enforced_spend_limit_reached`, has no `retry-after`, and keeps failing until access resumes.[^4][^5] And the set of types and codes can grow, so unknown values are handled by type or status.[^4]

![A Claude API error body: type error; an error object with type, message and optional details.error_code; and a request_id](figure:http-status-codes-body.svg "Branch on status, type and error_code; log request_id; never match the message.")

Not every failure has an error status. A response with status 200 can still be a refusal or a truncated answer, signalled by the [[stop-reason|stop reason]], and a streamed response can carry an `error` event after its 200 status line, which the SDKs do not retry.[^4] The [[message-batches-api|Message Batches API]] reports per-request failures inside its results file rather than as HTTP statuses.

## Example

The classifier below turns one response into an action: documented overrides first, then credentials, then the class, with RFC 9110's rule for unknown codes. It was run with Node.js 22 on hand-written responses in the documented error shape; no API was called.

```js
function classify({ status, headers = {}, body = {} }) {
  const type = body.error?.type;
  const code = body.error?.details?.error_code;
  const hint = headers["x-should-retry"];
  const after = /^\d+$/.test(headers["retry-after"] ?? "") ? Number(headers["retry-after"]) : null;

  if (status >= 200 && status < 300) return { action: "use", note: "still read stop_reason" };
  if (code === "enforced_spend_limit_reached") return { action: "give up", note: "spend cap: retries fail until access resumes" };
  if (hint === "false") return { action: "give up", note: "server says do not retry" };
  if (status === 401) return { action: "re-authenticate", note: "check or replace the API key" };
  if (status === 403) return { action: "give up", note: "same credentials will not work: fix permissions" };
  if (status === 402) return { action: "give up", note: "billing problem: needs a person" };
  if (hint === "true" || [408, 409, 429].includes(status) || status >= 500)
    return { action: "retry", waitSec: after, note: after === null ? "backoff with jitter" : "wait retry-after" };
  if (status >= 400 && status < 500) return { action: "fix request", note: type ?? `unknown ${status}: treat as 400` };
  return { action: "give up", note: `unexpected status ${status}` };
}

const err = (type, extra = {}) => ({ type: "error", error: { type, message: "...", ...extra }, request_id: "req_..." });
const cases = [
  { status: 200 },
  { status: 400, body: err("invalid_request_error") },
  { status: 401, body: err("authentication_error") },
  { status: 403, body: err("permission_error") },
  { status: 413, body: err("request_too_large") },
  { status: 429, headers: { "retry-after": "3" }, body: err("rate_limit_error") },
  { status: 429, body: err("rate_limit_error", { details: { error_code: "enforced_spend_limit_reached" } }) },
  { status: 500, headers: { "x-should-retry": "false" }, body: err("api_error") },
  { status: 529, body: err("overloaded_error") },
  { status: 471 },
];
for (const c of cases) {
  const r = classify(c);
  console.log(String(c.status), (c.body?.error?.type ?? "").padEnd(21), "->", r.action.padEnd(15), r.waitSec != null ? `${r.waitSec}s; ${r.note}` : r.note);
}
```

Saved as an `.mjs` file and run, it prints:

```text
200                       -> use             still read stop_reason
400 invalid_request_error -> fix request     invalid_request_error
401 authentication_error  -> re-authenticate check or replace the API key
403 permission_error      -> give up         same credentials will not work: fix permissions
413 request_too_large     -> fix request     request_too_large
429 rate_limit_error      -> retry           3s; wait retry-after
429 rate_limit_error      -> give up         spend cap: retries fail until access resumes
500 api_error             -> give up         server says do not retry
529 overloaded_error      -> retry           backoff with jitter
471                       -> fix request     unknown 471: treat as 400
```

The two 429 lines show why the status alone is not enough: the same code calls for a three-second wait in one case and for stopping in the other. The registry lists 529 as unassigned,[^3] so a client that does not know the code must treat it as a 500, as RFC 9110 requires for any unrecognised code;[^1] the script's class rule routes it to a retry.

## Common mistakes

- **Retrying every error.** A 400 or 404 fails the same way each time; only some codes are worth repeating.[^1]
- **Retrying non-idempotent requests blindly.** A timed-out request may have been applied; an [[idempotency|idempotency]] key or a check makes the retry safe.
- **Failing on unknown codes.** RFC 9110 requires handling them by class.[^1]
- **Matching on the message text.** The Claude API documentation advises against it; `type`, `error_code` and status are the fields to branch on.[^4]
- **Ignoring `retry-after`.** On the Claude API it gives the seconds to wait.[^5]
- **Caching a 429.** RFC 6585 says such responses must not be stored by a cache.[^2]
