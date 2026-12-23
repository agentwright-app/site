---
title: "When the model API is having a bad day: a fallback plan for a Claude product"
description: "What an AI product should do during an API incident or a wave of overloaded errors: retries that stop in time, falling back to another Claude model, a circuit breaker so users fail fast, honest status messages, queueing work that can wait, and the checks to run before you need any of it."
date: 2027-01-17
slug: claude-outage-fallback-plan
tags: [ai, typescript, llm, architecture]
---

<p class="lede">Every API has bad hours: elevated error rates, a model that answers "overloaded" for a while, slower responses during a traffic peak. If your product is one model call away from every feature, those hours are your users' bad hours too. This post is the plan to write down before it happens, so the response is code and configuration, not improvisation.</p>

## Know what a bad day looks like

The errors you will see, roughly from most to least common:

- **`529 overloaded_error`**: the API is under heavy load. Retrying after a short wait often works.
- **`429 rate_limit_error`**: your own account's limits. Not an incident on their side; a capacity question on yours.
- **`500` and `api_error`**: something failed on the server. Usually transient.
- **Slow responses** without errors: time to first token grows, streams stall.

Your [error handling in the loop](/blog/claude-api-errors-retries-agent-loop/) already retries single failures. An incident is different: many requests fail in a row, and retrying each of them harder makes things worse for everyone.

## Retries that stop

The Anthropic SDK retries some errors automatically with backoff (`maxRetries`, 2 by default). During an incident, more retries mean longer waits before the user sees anything. Keep retries low for interactive requests and higher for background work:

```ts
const interactive = new Anthropic({ maxRetries: 2, timeout: 60_000 });
const background  = new Anthropic({ maxRetries: 6, timeout: 10 * 60_000 });
```

A user waiting in a chat window would rather see "please try again in a minute" after ten seconds than a spinner for two minutes.

## Fall back to another model

Errors are often specific to one model. A fallback order per route keeps the feature working at somewhat different quality:

```ts
const FALLBACK: Record<string, string[]> = {
  "claude-sonnet-5-6": ["claude-sonnet-5-5", "claude-haiku-5-5"],
  "claude-opus-5-6":   ["claude-sonnet-5-6"],
};

async function callWithFallback(params: MessageParams) {
  for (const model of [params.model, ...(FALLBACK[params.model] ?? [])]) {
    if (breaker.isOpen(model)) continue;
    try { return await interactive.messages.create({ ...params, model }); }
    catch (e) { if (!isOverloadOrServerError(e)) throw e; breaker.recordFailure(model); }
  }
  throw new ServiceBusyError();
}
```

Things to settle before you rely on it:

- **Price rows.** Every fallback model must be priced, or metering refuses it ([price rows first](/blog/move-claude-product-to-new-model/)).
- **Evals.** Run your eval cases on the fallback models. A fallback that cannot use your tools correctly is worse than an error message.
- **Prompt cache.** Each model has its own cache, so the first requests on the fallback pay full input price. Budget for it.
- **Mid-run switches.** Switching model between turns of one run works with the same message history, but keep it to whole runs where you can; answers are more consistent.

Do not fall back to a different provider's model as a quick fix. Tool formats, prompts and behaviour differ enough that it needs its own testing, and an untested path during an incident is a second incident.

## A circuit breaker

When a model fails over and over, stop sending it traffic for a short while:

```ts
class Breaker {
  private failures = new Map<string, number[]>();
  private openUntil = new Map<string, number>();
  recordFailure(model: string) {
    const now = Date.now();
    const recent = (this.failures.get(model) ?? []).filter((t) => now - t < 30_000).concat(now);
    this.failures.set(model, recent);
    if (recent.length >= 5) this.openUntil.set(model, now + 60_000);
  }
  isOpen(model: string) { return (this.openUntil.get(model) ?? 0) > Date.now(); }
}
```

Five failures in 30 seconds opens the breaker for a minute; requests skip straight to the fallback or to a friendly error. This is per server instance. That is fine: each instance learns quickly, and nothing has to be shared.

## Tell users the truth

Show a specific message, not a generic error:

> The AI service is busy right now. Your message was saved; try again in a minute.

Save the user's message before the model call, so nothing they typed is lost. If many requests are failing, show a banner on every page instead of letting each user discover it alone. Link the provider's status page if you like, but your own banner is what users read.

## Queue what can wait

Background work (summaries, scheduled reports, [batch jobs](/blog/message-batches-claude-background-jobs/)) does not need to fail. Put it back in the queue with a delay and let it run when things recover. Make sure the retry is idempotent, so a job that half-finished before the error does not charge or send twice.

## Rehearse it

A fallback you have never triggered does not work. Two cheap rehearsals:

- **A config switch** that makes the primary model fail on purpose in staging, and watch the fallback and banner appear.
- **A [kill switch](/blog/kill-switches-ai-agent-models-tools/)** for each model in production, so during a real incident you can turn a model off by hand instead of waiting for the breaker.

## Summary

- Expect 529, 429, 5xx and slow streams; an incident is many in a row.
- Few retries for interactive requests, more for background work.
- A fallback model order per route, with price rows and evals done in advance.
- A circuit breaker per model so users fail fast.
- Save the message first; show a specific message and a banner.
- Requeue background work idempotently.
- Rehearse the fallback in staging and keep a manual kill switch.

<!-- site-only -->

*Agentwright Starter makes every model call through `runAgent` in `lib/agent/loop.ts` with the SDK's default retries, and refuses any model without a price row before calling it (`lib/billing/metering.ts`), so a fallback model needs a row too. A fallback order and a circuit breaker are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
