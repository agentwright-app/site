---
title: Idempotency
slug: idempotency
summary: An operation is idempotent when performing it several times has the same intended effect as performing it once; in web APIs the property, often provided by an idempotency key, is what makes retrying a request after a failure safe.
kind: term
ring: 3
category: Reliability
aliases: [idempotent, idempotence, idempotency key, idempotency keys, Idempotency-Key, idempotent request, idempotent requests]
related: [exponential-backoff, webhook-signature-verification, usage-metering, http-status-codes]
figure: idempotency-key.svg
figure_caption: With an idempotency key, a repeated request is answered without repeating its effect.
sources:
  - title: "RFC 9110: HTTP Semantics (sections 9.2.1 and 9.2.2)"
    url: https://www.rfc-editor.org/rfc/rfc9110
    read: 2026-12-10
  - title: "RFC 5789: PATCH Method for HTTP"
    url: https://www.rfc-editor.org/rfc/rfc5789
    read: 2026-12-10
  - title: Idempotent requests - Stripe API Reference
    url: https://docs.stripe.com/api/idempotent_requests
    read: 2026-12-10
  - title: The Idempotency-Key HTTP Header Field (draft-ietf-httpapi-idempotency-key-header) - IETF Datatracker
    url: https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/
    read: 2026-12-10
  - title: Standard Webhooks specification
    url: https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md
    read: 2026-12-10
  - title: Webhook delivery - Polar documentation
    url: https://polar.sh/docs/integrate/webhooks/delivery
    read: 2026-12-10
  - title: Timeouts, retries, and backoff with jitter - Amazon Builders' Library
    url: https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter
    read: 2026-12-10
updated: 2026-12-10
---

## Overview

A client that sends a request over a network and gets no answer cannot tell what happened. The request may never have arrived, it may have failed, or it may have succeeded with the reply lost on the way back. Retrying is the obvious remedy, but if the request created an order or charged a card, a retry after a lost reply does it twice. The Amazon Builders' Library sums up the rule: APIs with side effects are not safe to retry unless they provide idempotency.[^7]

HTTP defines the property for methods. RFC 9110 (June 2022) calls a method idempotent when the intended effect on the server of several identical requests is the same as that of one, and names PUT, DELETE and the safe methods as idempotent.[^1] The safe methods, those whose semantics are essentially read-only, are GET, HEAD, OPTIONS and TRACE.[^1] POST has no such guarantee, and RFC 5789 states that PATCH is neither safe nor idempotent.[^2]

| Method | Safe | Idempotent |
|---|---|---|
| GET, HEAD, OPTIONS, TRACE | yes | yes[^1] |
| PUT, DELETE | no | yes[^1] |
| POST | no | no, unless the API makes it so |
| PATCH | no | no[^2] |

The property concerns only what the client asked for. A server may still log each request or keep a revision history.[^1] The response to a repeated request may also differ from the first even though the effect is the same.[^1]

## How it works

### Retries and the protocol

RFC 9110 explains why the distinction matters: an idempotent request can be repeated automatically after a communication failure, while a client should not automatically retry a non-idempotent request unless it knows the request is in fact idempotent or that the original was never applied. A proxy must not retry non-idempotent requests at all.[^1]

### Idempotency keys

APIs make non-idempotent operations safe to retry with an idempotency key: a unique value the client generates once per logical operation and sends with every attempt. The server records the outcome under that key and, when the key is seen again, returns the recorded outcome instead of acting again.

![Sequence between a client and a server. The client sends POST with key K; the server performs the operation once and stores the reply under K, but the reply is lost. After a timeout the client sends the same POST with key K; the server returns the stored reply without running the operation again.](figure:idempotency-sequence.svg "The key lets the server recognise a retry and replay the first answer.")

Stripe's API is a widely documented example. For its v1 API, the key goes in an `Idempotency-Key` header, and Stripe suggests V4 UUIDs or other random strings with enough entropy, up to 255 characters, with no sensitive data in them. It saves the status code and body of the first request once the endpoint begins executing, returns that saved response to retries (including 500 errors), compares the parameters of a retry with the original and returns an error if they differ, and may prune keys once they are at least 24 hours old. All POST requests accept keys, and sending them with GET or DELETE has no effect because those are idempotent already.[^3] An IETF working-group draft aims to standardise the `Idempotency-Key` request header for making POST and PATCH fault-tolerant; as of 10 December 2026 it is an active Internet-Draft (revision 09), not an RFC.[^4]

### Receiving side: webhooks

Idempotency is equally a concern for code that *receives* requests. Webhook senders retry deliveries that fail or time out, so the same event can arrive more than once; Polar, for example, retries failed deliveries and does not guarantee order.[^6] The Standard Webhooks specification recommends using the `webhook-id` header as an idempotency key: a receiver stores the ids it has processed and acknowledges a repeated one without acting on it.[^5]

## Example

The following self-contained Node.js script implements the server side of an idempotency key in memory: it stores the first response with a fingerprint of the parameters, replays it for a retry, and rejects a reused key with different parameters.

```js
import { createHash, randomUUID } from "node:crypto";

const saved = new Map(); // key -> { fingerprint, response }; a real store would expire entries

function handleCreateCharge(key, params, charge) {
  const fingerprint = createHash("sha256").update(JSON.stringify(params)).digest("hex");
  const previous = saved.get(key);
  if (previous) {
    if (previous.fingerprint !== fingerprint) {
      return { status: 422, body: { error: "key reused with different parameters" } };
    }
    return previous.response;                        // replay, do not charge again
  }
  const response = { status: 201, body: charge(params) };
  saved.set(key, { fingerprint, response });
  return response;
}

let charges = 0;
const charge = (p) => ({ id: `ch_${++charges}`, amount: p.amount });

const key = randomUUID();
const first = handleCreateCharge(key, { amount: 500 }, charge);
const retry = handleCreateCharge(key, { amount: 500 }, charge);   // client timed out and retried
const misuse = handleCreateCharge(key, { amount: 900 }, charge);
console.log(first.body.id, retry.body.id, misuse.status, charges);
```

Saved as an `.mjs` file and run, it prints `ch_1 ch_1 422 1`: the retry receives the first charge's id, the misuse is rejected, and only one charge exists. The status 422 is this example's choice, not a standard. A production version needs a shared store, an expiry policy and protection against two attempts with the same key arriving at the same time.

## Common mistakes

- **A new key per attempt.** The key identifies the operation, not the HTTP request; generating it inside the retry loop defeats it.
- **Keys derived from data.** Keys built from personal data leak it, and keys built from request content collide for legitimately repeated operations; Stripe recommends random values.[^3]
- **Check-then-act races.** Two concurrent attempts can both miss the lookup and both act. The record has to be claimed atomically, for example with a unique database constraint, before the side effect runs; Stripe does not save a result when a request conflicts with one already executing.[^3]
- **Remembering keys forever, or too briefly.** Keys must outlive the client's retry window; once a key is pruned, a late retry is treated as a new request.[^3]
- **Assuming webhook delivery is exactly-once.** Receivers must tolerate duplicates and out-of-order events.[^5][^6]
- **Treating "idempotent" as "same response".** RFC 9110 defines the property by effect on the server, not by identical replies.[^1]
