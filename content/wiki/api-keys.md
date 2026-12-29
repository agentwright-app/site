---
title: API keys
slug: api-keys
summary: "An API key is a secret string that a program sends with each request so that an API can tell who is calling and what the caller may do. An application built on a language model usually handles two kinds: the key of its model provider, which must stay on the server, and the keys it issues to its own users."
kind: term
ring: 1
category: Security
aliases: [API key]
related: [rate-limiting, usage-metering, plan-caps, webhook-signature-verification, hmac]
figure: api-keys-box.svg
figure_caption: The provider key stays on the server; users hold keys of the application.
sources:
  - title: API keys - Claude API Docs
    url: https://platform.claude.com/docs/en/manage-claude/api-keys
    read: 2026-12-29
  - title: Workspaces - Claude API Docs
    url: https://platform.claude.com/docs/en/manage-claude/workspaces
    read: 2026-12-29
  - title: Admin API keys - Claude API Docs
    url: https://platform.claude.com/docs/en/manage-claude/admin-api-keys
    read: 2026-12-29
  - title: Workload Identity Federation - Claude API Docs
    url: https://platform.claude.com/docs/en/manage-claude/workload-identity-federation
    read: 2026-12-29
  - title: Behind GitHub's new authentication token formats - The GitHub Blog
    url: https://github.blog/engineering/platform-security/behind-githubs-new-authentication-token-formats/
    read: 2026-12-29
  - title: API keys - Stripe Docs
    url: https://docs.stripe.com/keys
    read: 2026-12-29
  - title: Best practices for managing secret API keys - Stripe Docs
    url: https://docs.stripe.com/keys-best-practices
    read: 2026-12-29
  - title: REST Security Cheat Sheet - OWASP
    url: https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html
    read: 2026-12-29
  - title: Secrets Management Cheat Sheet - OWASP
    url: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
    read: 2026-12-29
  - title: "NIST SP 800-63B-4: Authentication and Authenticator Management"
    url: https://pages.nist.gov/800-63-4/sp800-63b.html
    read: 2026-12-29
  - title: Claude Platform release notes
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-29
  - title: Get your Claude API key - Claude API Docs
    url: https://platform.claude.com/docs/en/get-api-key
    read: 2026-12-29
updated: 2027-01-01
publish: 2027-01-01
---

## Overview

An API key works like a password for a program. Whoever holds it can act as its owner, and from the key alone the API cannot tell a thief from the rightful user. For an application that calls a language model this has a direct price: every request made with a stolen provider key is charged to the owner's account.

A service with paying customers often stands on both sides. It is a customer of the model provider and authenticates with the provider's key. It may also offer an API of its own and issue keys to its users. The two kinds need different handling, because the first must be available in readable form to make calls, while the second only has to be recognized.

![A user's program sends the application's own key to the application server, which checks it and calls the model API with the provider key.](figure:api-keys-two-sides.svg "Two keys on one path: each is valid only for its own section.")

## The provider key

**On the server only.** Keys do not belong in source control, client-side code or prompts.[^1] A key in a web page or mobile app can be extracted by anyone who has the app, so the browser calls the application's server and the server calls the model. The Claude API adds an obstacle to direct browser calls: in a test on 29 December 2026, a request with an `Origin` header was rejected with status 401 until the header `anthropic-dangerous-direct-browser-access` was added.

**Key types at Anthropic.** At the end of 2026 the Claude Console distinguished three types of key for calling Claude:[^1]

| Type | Acts as | Stops working when |
|---|---|---|
| Personal key | the person who owns it | the person leaves or is removed from the organization |
| Service account key | a named non-human account | the service account is archived |
| Workspace key (legacy) | no one | the workspace is archived |

A shared or unattended workload is better served by a service account key, which does not depend on one employee.[^1] A separate Admin API key manages the organization and cannot call Claude.[^3]

**Workspaces and limits.** A key can be scoped to one *workspace*, a subdivision of the organization that can have its own members, monthly spend limit and rate limits. The limits of a workspace cannot raise those of the organization, which always apply.[^2] Separate workspaces for development and production, with a limit on the first, can therefore keep a runaway test from using up the budget. These limits apply to the application as a whole. Limits for its individual users are the application's own task, through [[usage-metering|usage metering]] and [[plan-caps|plan caps]].

**Expiration and replacement.** An expiration is chosen when the key is created and cannot be changed later: a preset between 3 hours and 30 days, a custom date, or never. An expired key returns a 401 `authentication_error`.[^1] A key is replaced without interruption by creating a second one, deploying it, disabling the first, checking that nothing fails, and only then deleting it. Disabling can be undone and deleting cannot.[^1]

![Timeline of a rotation: the old key is valid until it is disabled, the new key is valid before that, and both overlap while the new one is deployed.](figure:api-keys-rotation.svg "During a rotation both keys are valid, so no request fails.")

**No stored key at all.** With Workload Identity Federation a workload presents a signed token from an identity provider, such as a cloud platform, and receives a short-lived access token in exchange. There is no static secret to store or rotate.[^4]

## Keys issued to users

**Format.** A key should be long and random. A fixed prefix makes it recognizable: GitHub introduced prefixes such as `ghp_` so that secret scanners can find leaked keys with few false alarms, and added a checksum so that mistyped or invented ones can be rejected without a database lookup.[^5] Stripe's prefixes separate publishable from secret keys and test from live mode.[^6]

**Storage.** The server does not need the key itself, only a way to recognize it. It stores a hash, computes the hash of each key it receives and looks that up. A stolen table then contains no usable keys. Passwords need a deliberately slow hash because people choose guessable ones. NIST makes the distinction for comparable secrets: random look-up secrets must be stored hashed with an approved function, and only those with less than 112 bits of strength need a salted password hash.[^10] For a key with 256 random bits a single SHA-256 is therefore a reasonable choice. The consequence is that the key can be shown only once, at creation, which is also how Anthropic and, in live mode, Stripe treat the secret keys they issue.[^12][^6]

**Scopes.** A key should carry only the permissions it needs. Stripe lets the creator of a secret key choose its permissions, which limits the damage if the key leaks.[^6][^7]

**Revocation and expiry.** A user must be able to withdraw a key at once, and to hold two at a time so that they can rotate. OWASP describes this overlap as the pattern for services that support several active credentials.[^9]

**Limits per key.** OWASP recommends requiring a key on every request, answering with status 429 when requests come too quickly, and revoking keys that violate the usage agreement.[^8] In an application that pays for model tokens, a [[rate-limiting|rate limit]] per key bounds speed, and a cap on the owner's usage bounds cost.

**Transport.** Keys travel in a header, usually `Authorization: Bearer`, and not in the URL, which ends up in server logs.[^8]

## Example

The script issues, checks, rotates and revokes keys. A `Map` stands in for the database table. It was run with Node.js 22 and needs no packages.

```js
import { createHash, randomBytes } from "node:crypto";

const table = new Map(); // stands in for a database table keyed by the hash
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

function issueKey({ userId, scopes, perMinute, expiresAt = Infinity }) {
  const key = `acme_live_${randomBytes(32).toString("base64url")}`; // 256 random bits
  const row = { userId, scopes, perMinute, expiresAt, hint: `acme_live_...${key.slice(-4)}`,
    revokedAt: null, window: 0, used: 0 };
  table.set(sha256(key), row); // only the hash and a hint are stored
  return { key, row };         // the key itself is shown once
}

function authenticate(header, scope, now = Date.now()) {
  const key = /^Bearer (acme_live_[\w-]{43})$/.exec(header ?? "")?.[1];
  const row = key && table.get(sha256(key));
  if (!row || row.revokedAt !== null || now >= row.expiresAt) return { status: 401 };
  if (!row.scopes.includes(scope)) return { status: 403 };
  const window = Math.floor(now / 60_000);
  if (row.window !== window) Object.assign(row, { window, used: 0 });
  if (++row.used > row.perMinute) return { status: 429 };
  return { status: 200, userId: row.userId };
}

const now = Date.parse("2027-01-01T12:00:00Z");
const old = issueKey({ userId: "u_1", scopes: ["chat"], perMinute: 2 });
const call = (k, scope = "chat", t = now) => authenticate(`Bearer ${k}`, scope, t).status;

console.log("first two calls   ", call(old.key), call(old.key));
console.log("third, same minute", call(old.key));
console.log("wrong scope       ", call(old.key, "admin", now + 60_000));
console.log("unknown key       ", call(`acme_live_${"A".repeat(43)}`));

const next = issueKey({ userId: "u_1", scopes: ["chat"], perMinute: 2 }); // rotation: both work
console.log("rotation, old/new ", call(old.key, "chat", now + 120_000), call(next.key, "chat", now + 120_000));
old.row.revokedAt = now + 180_000;
console.log("old revoked       ", call(old.key, "chat", now + 180_000), call(next.key, "chat", now + 180_000));
console.log("key in the table? ", JSON.stringify([...table]).includes(next.key));
```

```text
first two calls    200 200
third, same minute 429
wrong scope        403
unknown key        401
rotation, old/new  200 200
old revoked        401 200
key in the table?  false
```

The table is searched by hash, so the key is never compared character by character with a stored secret. In a real service the counter has to be shared between server processes and updated atomically, and a counter per calendar minute allows a burst at the turn of the minute.

## Common mistakes

- **Putting the provider key in a public variable.** Frameworks copy variables with certain prefixes into the browser bundle, where everyone can read them.
- **Reusing one key everywhere.** A leak then affects every environment, and the source is hard to find. OWASP warns that shared secrets make it difficult to identify where a compromise began.[^9]
- **Deleting a leaked key from the code but not revoking it.** It remains in the version history. Stripe advises treating a key found in code as compromised.[^7]
- **Logging request headers.** The key is then stored in plain text in the logs.
- **Storing issued keys in readable form.** A copy of the database is then a copy of every customer's access.
- **Relying on the key alone for sensitive actions.** OWASP advises against protecting high-value resources only with API keys.[^8]
- **Confusing a key with a signature.** A key is sent with the request; a [[webhook-signature-verification|webhook signature]] proves knowledge of a secret without sending it.

## History at Anthropic

| Date | Change |
|---|---|
| 4 May 2026 | Workload Identity Federation launched[^11] |
| 8 July 2026 | expiration can be set when a key is created[^11] |
| 27 August 2026 | personal and service account keys; workspace keys become a legacy option[^11] |
| 5 November 2026 | IP allowlist for an organization, in beta[^11] |
