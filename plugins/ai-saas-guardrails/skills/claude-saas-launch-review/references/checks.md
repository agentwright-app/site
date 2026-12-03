# Checks, by area

Each check: **Look for** (where the evidence usually is), **PASS when**, **Typical failure**.
Severity guidance is in SKILL.md; the suggested level is in brackets.

## Contents

1. Metering and caps
2. Abuse limits
3. Secrets and keys
4. Payments and plans
5. Tenant isolation
6. Agent tools and prompt injection
7. Failure behaviour
8. Operations

---

## 1. Metering and caps

**1.1 One choke point for model calls** [Blocker if a public route bypasses it]
- Look for: every call site of the Anthropic SDK or `api.anthropic.com`, including scripts,
  background jobs, title/summary helpers, eval code reachable from production routes.
- PASS when: all production calls go through one function that checks limits and records usage.
- Typical failure: a "small" helper route (titles, summaries, suggestions) that calls the SDK
  directly and is neither capped nor metered.

**1.2 Usage recorded per API response, with cache tokens** [High]
- Look for: where `usage` is read; the usage table's columns.
- PASS when: one row per response (each tool-loop turn), storing `input_tokens`, `output_tokens`,
  `cache_read_input_tokens`, `cache_creation_input_tokens` (ideally split into 5-minute and 1-hour
  writes from `usage.cache_creation`), and web search count if web search is enabled.
- Typical failure: one row per user message; only input + output stored; usage of aborted or
  failed-after-output streams dropped.

**1.3 Cost stored in integers, with the price used** [Medium]
- PASS when: cost is computed at write time as integer micro-dollars (or cents with enough
  precision) and the row records which price version produced it; prices have a source and date.
- Typical failure: rates for one model hard-coded while routes use several (price by
  `response.model`); float dollars; prices recomputed at report time from a constant edited in place;
  cache reads priced as `input / 10` (wrong on Opus 5.5 and Sonnet 5.5, which read at 0.05x of
  input on 2026-12-03); an unknown model priced as 0.

**1.4 Cap checked before every model turn** [High]
- Look for: the check's position relative to the model call inside the agent loop.
- PASS when: checked before each API request of a run, not only once per user message, and it
  includes the worst case of the next request (input estimate x input price + `max_tokens` x
  output price). The spend it compares is limited to the current billing period.
- Typical failure: the sum has no date filter (lifetime spend against a monthly budget), or uses
  calendar months in one time zone while the plan renews on the subscription date.

**1.5 Cap is atomic** [High]
- Look for: `SELECT sum(...)` followed later by `INSERT` without a lock or reservation.
- PASS when: concurrent requests of one user cannot all pass (a per-user lock plus a reservation
  that is settled after the call, or an atomic counter decremented before the call).
- Typical failure: five parallel tabs each pass a check that sees the same spend.

**1.6 Caps in money, not only tokens** [Medium]
- PASS when: the binding limit is dollars (or credits priced from dollars). Token caps alone let a
  user spend very different amounts depending on model and output share.

## 2. Abuse limits

**2.0 Every route that reaches the model requires sign-in** [Blocker]
- Look for: model-calling routes (including helpers such as titles, autocomplete, "try it" demos
  on the landing page) and whether they check the session first.
- PASS when: each one requires an authenticated user, or, for a deliberate public demo, has a
  tiny fixed budget, a per-IP limit and a global daily ceiling.

**2.1 Rate limit per user that holds under a burst** [High]
- PASS when: requests per window per user (and per IP or per API key for unauthenticated or key
  routes) are enforced in a shared store (database or Redis), atomically, returning 429 with
  `Retry-After`. In-memory counters fail on serverless and multi-instance deploys.

**2.2 Concurrent runs per user** [Medium]
- PASS when: a user cannot start an unbounded number of agent runs or background jobs at once.

**2.3 `max_tokens` and loop bounds per route** [High]
- PASS when: each route sets `max_tokens` to what it needs and the agent loop has a maximum
  number of turns and tool calls. Web search has `max_uses`.
- Typical failure: one global high `max_tokens`; `while (stop_reason === "tool_use")` with no bound.

**2.4 Input size limits** [Medium]
- PASS when: message length, file size, page count and number of attachments are limited before
  the model call; large tool results are trimmed or paged.

**2.5 Free tier friction** [High if a free tier exists]
- PASS when: free accounts need a verified email or OAuth identity, the free budget is small and
  in dollars, signups are rate limited per IP, and the free tier can be paused without a deploy.
- Typical failure: unlimited anonymous trial; free budget per signup with no signup limit.

**2.6 Global ceiling** [High]
- PASS when: there is an app-level daily or monthly spend ceiling (or an alert that pauses free
  traffic) in addition to per-user caps. Mark the provider-side spend limit as UNKNOWN and ask
  the owner to set one on the Claude Console workspace of the production key.

## 3. Secrets and keys

**3.1 Server-only API key** [Blocker]
- Look for: the key's environment variable referenced in client bundles (`NEXT_PUBLIC_*`,
  `VITE_*`, `import.meta.env` in browser code), mobile apps, or committed files (`.env` in git,
  sample configs with real values, test fixtures).
- PASS when: the key is only read in server code and no committed file contains a real key.
- If a real key is committed anywhere in history: Blocker, rotate it. Report file and variable
  name only.

**3.2 Keys per environment** [Medium]
- PASS when: development, preview and production use different keys or workspaces, so a leaked
  preview key cannot spend the production budget. Often UNKNOWN from code alone.

**3.3 Bring-your-own-key (only if offered)** [High]
- PASS when: user keys are encrypted at rest, never returned to the browser after saving, never
  logged, used only for that user's requests, and errors from the provider are not echoed with
  the key.

## 4. Payments and plans

**4.1 Webhook signature on the raw body** [Blocker]
- PASS when: the handler verifies the provider's signature over the exact raw bytes before
  parsing, with a constant-time comparison, and rejects old timestamps where the provider signs
  them.
- Typical failure: `await req.json()` before verifying; comparing with `===`.

**4.2 Idempotent and order-independent webhooks** [High]
- PASS when: event ids are recorded so a repeated event changes nothing, and state is derived
  from the newest event by the provider's timestamp, so a late older event cannot undo a newer one.
- Typical failure: a "subscription.created" handler that grants credits again on every retry.

**4.3 Access from subscription status, not event names** [High]
- PASS when: the plan is computed from the subscription's status (active, trialing; your choice for
  past_due) and refunds, chargebacks, failed payments and cancellations at period end are handled.
  In an AI product, every day of access after a failed payment costs real money.

**4.4 Entitlements on the server** [Blocker]
- PASS when: plan, model and tool access are checked on the server for every request; the client
  only displays them. A `plan` or `model` field in the request body must not be trusted.

**4.5 Reconciliation** [Medium]
- PASS when: a scheduled job or documented manual step compares the app's plans with the payment
  provider, and metered cost with the model provider's invoice.

## 5. Tenant isolation

**5.1 Every query scoped to the signed-in user** [Blocker]
- Look for: queries on user-owned tables by id only (`where id = $1`), routes that take
  `userId` or `orgId` from the body or query string.
- PASS when: every read and write on user-owned rows includes the session's user or org id,
  or row-level security enforces it.

**5.2 Tools run with the user's scope** [Blocker]
- PASS when: tool implementations receive the user id from the server context, never from the
  model's tool input, and use the same scoped queries. A `get_document(id)` tool must fail for
  another user's document.

**5.3 Shared caches and stores** [High]
- PASS when: conversation memory, vector stores, file stores and caches are keyed by tenant, and
  retrieval filters by tenant before ranking, not after.

## 6. Agent tools and prompt injection

**6.1 Tool set decided in code** [High]
- PASS when: which tools a run gets depends on the user, plan and context in code; a system-prompt
  sentence like "only use X for admins" is not a control.

**6.2 Side effects need approval and are idempotent** [Blocker for money, email, deletion]
- PASS when: tools that send, pay, delete or change external state pause for user approval
  showing the exact action, execute once, and use the `tool_use` id (or another stable key) as an
  idempotency key.

**6.3 Exfiltration paths closed** [High]
- PASS when: model output is not rendered with remote images or auto-fetched link previews from
  arbitrary domains; URL-fetching tools are restricted to an allowlist or to URLs the user
  supplied; secrets are never placed in prompts or tool descriptions.

**6.4 Untrusted content is labelled** [Medium]
- PASS when: fetched pages, documents, emails and tool results are wrapped and described as data
  in the system prompt, and operator instructions stay in the system role. This lowers risk; it is
  not a control on its own, so it never turns a 6.1-6.3 FAIL into a PASS.

## 7. Failure behaviour

**7.1 Retries only where safe** [High]
- PASS when: the SDK's own retries are used for 429/5xx/overloaded, the app does not wrap them in
  another unbounded loop, 400/401/403/404/413 are not retried, and a failure in the middle of an
  agent run resumes from the last completed turn instead of re-running tools.

**7.2 Cancellation stops spending** [Medium]
- PASS when: a Stop button or a closed connection aborts the model stream and running tools on the
  server (not just hides output), and usage received before the abort is still recorded.

**7.3 Double submit** [Medium]
- PASS when: the chat endpoint accepts an idempotency key per user action, so a double click or a
  client retry does not start two runs.

**7.4 Stop reasons handled** [Medium]
- PASS when: the loop handles `max_tokens`, `refusal` and `pause_turn` explicitly, not only
  `end_turn` and `tool_use`, and does not treat a refusal or truncated output as a success.

## 8. Operations

**8.1 Kill switches** [High]
- PASS when: the owner can, without a deploy, disable a tool, switch or disable a model, pause the
  free tier and block a user, and those switches are checked on every request.

**8.2 Spend alerts** [Medium]
- PASS when: a scheduled check compares today's spend with a recent baseline (total and per user)
  and notifies someone; the top users by cost are easy to list.

**8.3 Logs** [Medium]
- PASS when: logs contain request ids, user ids, model, usage and errors, but no API keys,
  webhook secrets, full prompts with personal data or payment details, unless the privacy policy
  says so and retention is set.

**8.4 Evals before changes** [Low]
- PASS when: changes to the system prompt, tools or model run through a fixed set of test cases
  before deploy, so a prompt edit does not silently double token use or break a tool.
