---
title: "When not to use an agent: five product features that work better as one call or no model at all"
description: "A practical test for when a Claude agent loop is the wrong design: fixed workflows, forms, one-shot transformations, lookups and anything that must be exact. What to build instead (a single structured call, a plain function, a form with a model-assisted field) and how to tell from usage data that an agent feature should be simpler."
date: 2027-01-10
slug: when-not-to-use-an-agent
tags: [ai, llm, architecture, saas]
---

<p class="lede">We sell a starter kit for building agent products, so this may sound odd: many features in an AI product should not be agents. An agent loop, where the model decides which tools to call and when to stop, is the most flexible design and also the slowest, most expensive and least predictable one. This post is a test for when to use it, and what to build when the answer is no.</p>

## What an agent loop costs you

Compared with a single model call, a loop adds:

- **Turns.** Each tool call is another full request. The system prompt and tool definitions are sent again each time (cached, but still read and billed at the cache price), and the conversation grows.
- **Variance.** The same input can take two turns or six. Cost and latency vary with it.
- **Failure modes.** Wrong tool, wrong order, a loop that does not end, an answer before the needed lookup.
- **Testing effort.** You need [evals](/blog/evals-for-claude-agents-typescript/) to know it works, not only unit tests.

These costs are worth paying when the path to the answer depends on what the model finds along the way. When the path is known in advance, they are waste.

## The test

Ask one question about the feature: **do I know the steps before the request arrives?**

If yes, write the steps in code and use the model only where judgment or language is needed. If the steps depend on the content (search, read what you found, decide what to search next), an agent loop earns its cost.

Five common features where the answer is yes.

## 1. Fixed workflows

"Summarize this support ticket, classify it, and route it to a team" is three known steps. As an agent, the model might classify first, skip the summary, or call the routing tool before it has decided the category.

As code, it is one structured call and a function:

```ts
const { summary, category, urgency } = await classifyTicket(ticket); // one call, JSON output
await routeTicket(ticket.id, ROUTES[category], urgency);              // plain code
```

The model does the part it is good at, reading and judging, in a single request with [structured output](/blog/structured-outputs-claude-typescript/). Your code does the routing, which never needs to be creative.

## 2. Forms that pretend to be chat

"Tell me about your company and I'll set up your account" in a chat window means the model has to ask for each field, notice missing ones, and parse the answers. A form does this better: the user sees every field at once, validation is exact, and nothing costs tokens.

Use the model inside the form instead: a "describe your business in a sentence" field that fills in suggested values for the other fields, which the user can correct. One call, on a small model, with the user in control.

## 3. One-shot transformations

Translate this text, rewrite this paragraph shorter, extract the dates from this contract, turn these notes into an email. Input in, output out. No tools, no decisions about what to do next.

That is one request, not a loop. If you route it through your agent anyway, the model sees tool definitions it does not need (more input tokens) and sometimes calls one (more turns). A separate route with its own short system prompt and no tools is cheaper and more predictable. For short texts, a smaller model is often enough; see [choosing a model per route](/blog/choose-claude-model-per-route/).

## 4. Lookups

"What plan am I on?", "How many requests do I have left this month?", "When does my subscription renew?" The answer is a database row. An agent can answer it by calling a tool, but a page or a status line in the UI answers it for free, instantly and always correctly.

Look at your logs for questions like these. Each frequent one is a UI element you have not built yet. Building it saves tokens and gives users the answer before they think to ask.

## 5. Anything that must be exact

Prices, invoice totals, tax, permissions, dates of a contract. A model can explain these well, but it should not compute or decide them. Compute in code, then give the model the result to explain:

```ts
const quote = computeQuote(plan, seats, coupon);           // exact, tested
const explanation = await explainQuote(quote, userQuestion); // the model only words it
```

The same applies to anything security-related. Whether a user may see a document is a database query, not a model's opinion; see [gating features in code](/blog/agent-tools-models-by-plan/).

## Signs in your data that a feature should be simpler

If you already have an agent feature, the usage table tells you whether it should be one:

```sql
select route, count(*) as runs,
       round(avg(turns), 1) as avg_turns,
       round(stddev(turns), 1) as sd_turns,
       round(avg(tool_calls), 1) as avg_tools
from agent_runs
where created_at > now() - interval '30 days'
group by route order by runs desc;
```

- **Almost always the same tool sequence.** If 90 percent of runs call the same two tools in the same order, write that order in code.
- **One turn, no tools, nearly every time.** It is a single call already; remove the tools and the loop.
- **High variance in turns for a simple task.** The model is searching for a path you could give it.

Each change makes the feature cheaper per request and easier to test.

## Where an agent is the right call

To be fair to agents: they are the right design when the user's request is open, the needed information is spread across sources, and the next step depends on the last result. Research across documents, debugging with logs and code, answering questions over a large knowledge base with follow-up lookups, multi-step tasks in a user's own tools. That is where the loop's cost buys something a fixed pipeline cannot.

Most good AI products have one or two agent features and many simple ones around them.

## Summary

- An agent loop costs turns, variance, failure modes and testing effort.
- If you know the steps before the request arrives, write them in code.
- Fixed workflows: one structured call plus code.
- Forms: a form, with a model-assisted field if it helps.
- One-shot transformations: one call, no tools, often a small model.
- Lookups: a UI element, not a question to the model.
- Exact values: computed in code, explained by the model.
- Use run data to find agent features that should be simpler.

<!-- site-only -->

*Agentwright Starter has one agent route, `POST /api/agent` (`app/api/agent/route.ts`), built on the loop in `lib/agent/loop.ts`, with metering and plan caps on every model call. Plan, usage and renewal are shown on its own pages (`app/usage/page.tsx`, `app/pricing/page.tsx`) instead of being asked of the model. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
