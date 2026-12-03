---
name: claude-saas-launch-review
description: Pre-launch review of an app that resells Claude (Anthropic API) to its own users - is it billable and abuse-safe? Read-only audit of the codebase with a PASS / FAIL / UNKNOWN verdict per item and file:line evidence, covering cost metering, spend caps and rate limits, free-tier abuse, API key exposure, payment webhooks and plan sync, tenant isolation, agent tool safety and prompt injection, retries and cancellation, and emergency switches. Use this whenever someone is about to launch, open a free tier, start charging, or "go to production" with an AI agent, chatbot or AI feature built on the Claude API or the Anthropic SDK, or asks "what could cost me money or get abused" in such an app, even if they do not call it a review.
license: MIT (see LICENSE in this folder)
metadata:
  version: "1.0.0"
  checked: "2026-12-03"
---

# Pre-launch review for a Claude-powered SaaS

The question this review answers: once strangers can sign up, can any of them make the owner pay
for model usage the owner did not intend to pay for, see another user's data, or make the agent
do something harmful, and would the owner notice? Every finding needs evidence from the code.

## Ground rules for the agent

- **Read-only.** Read code, config, migrations and tests. Do not change files unless the user asks
  for fixes after seeing the report. Do not call the Claude API, start the app against real
  services, send requests to production, install packages, or fetch web pages. Running the
  project's existing test suite is fine if the user agrees.
- **Never print secret values.** If you find a key in the code or in a committed file, report the
  file and the variable name, not the value, and say it must be rotated.
- **Evidence or UNKNOWN.** A PASS needs a file and line that shows the control. If the control may
  live outside the code (a dashboard setting, a provider limit), mark it UNKNOWN and say what the
  owner should check. Do not guess PASS.
- Facts about Claude pricing and behaviour in this folder were checked on 2026-12-03. Tell the
  user to confirm anything price-related on Anthropic's pricing page.

## How to run the review

1. **Map the request path.** Find the routes that reach the model (search for `messages.create`,
   `messages.stream`, `messages.batches`, `beta.messages`, `@anthropic-ai/sdk` / `anthropic`
   imports, `api.anthropic.com`), background jobs that call it, and the tools the agent can call.
   Write the map at the top of the report: entry point, auth check, limits, model call, tools,
   where usage is recorded. Most serious findings are a route that skips one of these steps.
2. **Go through the checks** in `references/checks.md`, area by area. Each check says what to
   look for, what counts as PASS, and the usual failure. Skip an area only if it truly does not
   apply (for example, no payments yet) and say so.
3. **Rank the findings.** Use the severity rules below, then write the report in the format below.

## Severity

- **Blocker** - a stranger can run up model cost without a bound, read or change another user's
  data, get a secret, or trigger a side effect (payment, email, deletion) without the user's
  approval. Do not launch until fixed.
- **High** - cost or access is bounded but wrong: caps that can be raced, usage that is not
  recorded on some path, webhooks that can grant a plan twice, no way to stop a runaway quickly.
- **Medium** - correctness or visibility problems that cost money slowly or confuse users:
  token caps instead of dollar caps, price table without dates, no usage page, no alerts.
- **Low** - hygiene with little direct cost.

## The areas (details and decision rules in `references/checks.md`)

1. **Every model call is metered and capped** - one choke point; usage recorded per API response
   with cache tokens; caps checked before every model turn, atomically, in dollars. If the
   `claude-api-cost-metering` skill is installed, use it for the fixes in this area.
2. **Abuse limits** - sign-in on every route that reaches the model; per-user rate limits that hold under bursts, concurrent-run limits,
   `max_tokens` per route, input size limits, free-tier signup friction, global spend ceiling.
3. **Secrets and keys** - the Anthropic key only on the server; separate keys per environment;
   a spend limit on the provider side; bring-your-own-key handling if offered.
4. **Payments and plans** - webhook signature verified on the raw body; idempotent and
   order-independent handling; plan derived from subscription status; refunds and failed
   payments remove access; entitlements checked on the server.
5. **Tenant isolation** - every query on user-owned data scoped to the signed-in user, including
   inside agent tools; no user id taken from the request body or from the model.
6. **Agent tools and prompt injection** - tool set decided in code per user and plan; the model
   never supplies authorization; side-effect tools need approval and an idempotency key;
   exfiltration paths (remote images, arbitrary URL fetch) closed; untrusted content labelled.
7. **Failure behaviour** - retries only where safe; cancellation stops the model call and the
   tools; partial failures do not double-charge or double-execute.
8. **Operations** - kill switches for a model, a tool and a user; alerts on spend anomalies;
   logs that hold usage and errors but no secrets or unnecessary personal data.

## Report format

Use this structure:

```
# Launch review: <app name>, <date>

## Verdict
<Ready / Ready after the blockers below / Not ready> - one paragraph.

## Request path
<the map from step 1, one line per route or job>

## Findings
| # | Severity | Area | Check | Verdict | Evidence | Fix |
|---|---|---|---|---|---|---|
| 1 | Blocker | Metering | Route bypasses metering | FAIL | app/api/summarize/route.ts:14 calls messages.create directly | Route it through the metered wrapper |

## Unknowns the owner must check outside the code
<provider spend limit, dashboard settings, DNS, etc., one line each with where to check>

## What is already good
<short list with evidence, so fixes do not remove working controls>
```

Order findings by severity, then by how cheap the fix is. Each Fix should be a concrete change in
this codebase, small enough to review. If the user asks you to apply fixes, do the Blockers first,
one change per finding, and add a test for each where the project has tests.

---

Maintained by Agentwright, which sells a Next.js starter kit that implements this: https://agentwright.app/inside/
