---
title: Webhook signature verification
slug: webhook-signature-verification
summary: Webhook signature verification is the check a receiving server performs on an incoming webhook, recomputing a keyed hash of the raw request with a shared secret and comparing it with the signature the sender attached, to establish that the request came from the sender and was not altered.
kind: term
ring: 1
category: Security
aliases: [webhook signature, webhook signatures, signed webhooks, Standard Webhooks, webhook verification]
related: [hmac, idempotency, usage-metering, replay-attack, constant-time-comparison]
figure: webhook-signature-check.svg
figure_caption: The receiver recomputes the signature and compares it in constant time.
sources:
  - title: Standard Webhooks specification
    url: https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md
    read: 2026-12-10
  - title: Webhook delivery - Polar documentation
    url: https://polar.sh/docs/integrate/webhooks/delivery
    read: 2026-12-10
  - title: Receive Stripe events in your webhook endpoint - Stripe Docs
    url: https://docs.stripe.com/webhooks
    read: 2026-12-10
  - title: Validating webhook deliveries - GitHub Docs
    url: https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
    read: 2026-12-10
  - title: "RFC 2104: HMAC: Keyed-Hashing for Message Authentication"
    url: https://datatracker.ietf.org/doc/html/rfc2104
    read: 2026-12-10
  - title: Crypto module - Node.js documentation
    url: https://nodejs.org/api/crypto.html
    read: 2026-12-10
  - title: Manage webhook endpoints - Stripe Docs
    url: https://docs.stripe.com/events/manage-webhook-endpoints
    read: 2026-12-10
updated: 2026-12-10
---

## Overview

A webhook is an HTTP request that one service sends to another when something happens, such as a payment succeeding or a subscription being cancelled. The receiving endpoint has to be reachable from the internet, so anyone who learns its URL can post to it. Without a check, a forged "subscription activated" event could grant a paid plan for free.

Most providers therefore sign each delivery. The usual construction is an [[hmac|HMAC]] (a keyed hash, defined in RFC 2104 in February 1997[^5]) computed with SHA-256 over the request body, often together with a message id and a timestamp, using a secret that only the provider and the receiver know. The receiver recomputes the value and accepts the request only if it matches. A matching signature shows that the body was produced by someone holding the secret and was not changed on the way.

## How it works

**What is signed.** Schemes differ in what goes into the hash and how the result is written down:[^1][^3][^4]

| Scheme | Used by | Headers | Signed content | Encoding |
|---|---|---|---|---|
| Standard Webhooks | Polar and others | `webhook-id`, `webhook-timestamp`, `webhook-signature` | `id.timestamp.body` | `v1,` + base64 |
| Stripe | Stripe | `Stripe-Signature` with `t=` and `v1=` entries | `timestamp.body` | hex |
| GitHub | GitHub | `X-Hub-Signature-256` | the body | `sha256=` + hex |

At Stripe a retried delivery carries a fresh timestamp and signature, and during a secret rotation one signature is sent per active secret;[^3] Polar's `webhook-timestamp` likewise gives the time of each attempt.[^2] In the Standard Webhooks scheme the secret is shown with a `whsec_` prefix, and the HMAC key is the base64-decoded part after it. The signature header may hold several space-separated signatures, which allows a secret to be rotated without downtime.[^1] GitHub's documented scheme includes no timestamp.[^4]

**The raw body.** The hash is computed over the exact bytes that were sent. A framework that parses JSON and serializes it again, reorders keys, trims whitespace or changes the encoding produces different bytes, and the check fails even for genuine requests. Stripe's documentation warns that any change to the raw body makes verification fail, and its troubleshooting guide shows how to obtain the raw body in several frameworks.[^3][^7]

**Constant-time comparison.** Comparing the two signatures with ordinary string equality can stop at the first differing character, and the time it takes can leak how much of a guess was right. The Standard Webhooks specification and GitHub both call for a constant-time comparison,[^1][^4] such as Node.js's `crypto.timingSafeEqual`, which throws when its two inputs differ in length, so lengths are compared first.[^6]

**Timestamps and replay.** A captured genuine request stays validly signed forever unless the signature covers a time. Schemes that sign a timestamp let the receiver reject deliveries outside a tolerance window. The Standard Webhooks specification leaves the window to the implementation;[^1] Stripe's libraries default to five minutes,[^3] and Polar's SDK rejects timestamps more than five minutes away from the current time.[^2]

**Duplicates and order.** Verification proves origin, not uniqueness. Providers retry failed deliveries, so the same event can arrive more than once, and Polar states that order is not guaranteed.[^2] The Standard Webhooks specification recommends using `webhook-id` as an [[idempotency]] key.[^1] Polar retries a failed delivery with exponential backoff, for at most 10 attempts in total, counts only a 2xx answer within 10 seconds as success, and does not follow redirects.[^2]

![Flowchart: raw body, timestamp check, signature check, duplicate check, then processing and a 2xx answer; failed checks lead to a 4xx rejection](figure:webhook-verify-flow.svg "Checks run before parsing, and duplicates are acknowledged without being processed again.")

## Example

The function below verifies a Standard Webhooks signature with Node.js's built-in `crypto` module. It was run with Node.js 22 against a message signed in the same script: it accepted the original, rejected a changed body, rejected the same JSON re-serialized with indentation, rejected a timestamp one hour old, and accepted a header whose second signature matched.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function verifyWebhook({ rawBody, headers, secret, toleranceSec = 300, nowSec = Date.now() / 1000 }) {
  const id = headers["webhook-id"];
  const ts = headers["webhook-timestamp"];
  const sigHeader = headers["webhook-signature"];
  if (!id || !ts || !sigHeader) return false;
  if (!/^\d+$/.test(ts) || Math.abs(nowSec - Number(ts)) > toleranceSec) return false; // replay window

  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest();

  // The header may hold several space-separated signatures, e.g. during secret rotation.
  return sigHeader.split(" ").some((entry) => {
    const [version, value] = entry.split(",");
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
```

In practice a provider's own SDK usually does this. Polar's TypeScript SDK, for instance, has a `validateEvent` function that takes the raw body, the headers and the secret and throws a verification error on failure.[^2]

## Common mistakes

- **Parsing before verifying.** Reading the body as JSON first loses the original bytes; the raw body has to be kept for the check.[^3]
- **Accepting any scheme.** Stripe advises using only `v1` signatures and ignoring other scheme prefixes, to prevent downgrade attacks.[^3]
- **Plain string comparison.** `===` on signatures is not constant-time.[^1]
- **No timestamp check.** Without one, an old captured delivery can be replayed.
- **Wrong secret format.** Standard Webhooks secrets are decoded from base64 after the `whsec_` prefix.[^1] Polar documents an exception: for endpoint secrets generated before 8 September 2026, the key is the UTF-8 bytes of the whole `whsec_` string, and its newer SDKs try both forms.[^2]
- **Mixing up secrets.** Stripe notes that the secret printed by its command-line tool for local testing differs from the one shown for a dashboard endpoint.[^7]
- **Treating every valid delivery as new.** Without deduplication on the event id, a retried delivery is processed twice.
- **Slow handlers.** Work done before answering can exceed the provider's timeout and trigger retries of an event that was in fact handled.[^2]
