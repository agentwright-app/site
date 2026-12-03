---
title: "Different tools and models per plan: gate agent features in code, not in the prompt"
description: "How to give each plan of a Claude-based product its own tools, models and limits: one entitlements map in code, a tool list filtered per plan and still cache-friendly, a second check when a tool runs, validating the model a user picks, plan changes mid-conversation, and how the agent and the UI explain what is missing."
date: 2026-12-31
slug: agent-tools-models-by-plan
tags: [ai, saas, typescript, architecture]
---

<p class="lede">Sooner or later your pricing page says "web search on Pro" or "Opus on Team". The tempting shortcut is a line in the system prompt: "only use web search if the user is on Pro". That is a suggestion to a language model, not a rule. This post puts plan features where rules belong, in code, and keeps the prompt cache working while it does.</p>

## What plans usually differ in

For an agent product, the paid difference is rarely the chat itself. It is what the agent can reach and how much it can do:

- **Tools.** Expensive or powerful ones: [web search](/blog/claude-web-search-tool-agent-saas/), code execution, write access to the user's integrations.
- **Models.** A larger model for paid plans, a smaller one for free.
- **Limits.** Turns per request, file size, monthly usage, [requests per minute](/blog/rate-limit-llm-endpoints-postgres/).

All three should come from one place, so the pricing page, the API and the agent never disagree.

## One entitlements map

Keep entitlements in code, next to the tools they name. They change with releases, not at runtime, and a typo should fail the type check:

```ts
// lib/agent/entitlements.ts
export const ENTITLEMENTS = {
  free: { models: ["claude-haiku-5-5"],                      defaultModel: "claude-haiku-5-5",  tools: ["search_docs"],                              maxTurns: 4 },
  pro:  { models: ["claude-haiku-5-5", "claude-sonnet-5-5"], defaultModel: "claude-sonnet-5-5", tools: ["search_docs", "web_search", "read_file"],    maxTurns: 10 },
  team: { models: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"], defaultModel: "claude-sonnet-5-5",
          tools: ["search_docs", "web_search", "read_file", "run_sql"], maxTurns: 20 },
} as const satisfies Record<PlanId, Entitlements>;

export function entitlementsFor(plan: PlanId) {
  return ENTITLEMENTS[plan] ?? ENTITLEMENTS.free;
}
```

Limits that billing needs to change without a deploy (monthly token caps, for example) can live in the database instead. Tools and models are code: a tool that exists in the map but not in the codebase is a bug you want at build time.

Every model in the map needs a price row before it can be [metered per user](/blog/meter-claude-api-costs-per-user-nextjs/); a quick test that walks the map and checks each model against your price table catches the day someone adds a model and forgets.

## Filter the tool list per request

Send each request only the tools the user's plan includes:

```ts
export function toolDefinitionsFor(plan: PlanId): Anthropic.Tool[] {
  const allowed = new Set<string>(entitlementsFor(plan).tools);
  return allTools()
    .filter((t) => allowed.has(t.name))
    .sort((a, b) => a.name.localeCompare(b.name));
}
```

The model cannot call a tool it was never given, and a tool it never sees costs no input tokens.

**The cache.** Tool definitions are the first part of the request prefix, before the system prompt, so they are part of what the [prompt cache](/blog/prompt-caching-claude-agent-loop/) matches byte for byte. Filtering per plan gives each plan its own prefix: with three plans, three cache entries, each shared by every user on that plan. That is fine. What breaks the cache is a list that varies per request: tools in a different order, or tools added and removed per user. Sort by name, filter by plan only, and each plan's prefix stays the same on every request.

## Check again when a tool runs

Filtering the list is the main gate; it should not be the only one. Check the plan again where tools are executed:

```ts
async function runToolForUser(user: { plan: PlanId }, name: string, input: unknown) {
  if (!entitlementsFor(user.plan).tools.includes(name)) {
    return { isError: true, content: `The tool ${name} is not available on this plan.` };
  }
  return runTool(name, input);
}
```

This catches the cases the filter does not: a bug in the filter, a tool exposed through another path, or an [MCP server](/blog/mcp-servers-as-tools-in-your-agent/) that registers tools at runtime. Returning an error result instead of throwing lets the model tell the user what happened.

## Validate the model the user picks

If users can choose a model, the choice arrives in the request body, which means anyone can send any model id. Validate it against the plan and fall back to the plan's default:

```ts
const ent = entitlementsFor(user.plan);
const model = body.model && ent.models.includes(body.model) ? body.model : ent.defaultModel;
```

Silent fallback suits a model picker that only shows allowed models. If your UI can show models the user does not have (to advertise them), return a clear error instead, such as `403` with `{ code: "PLAN_REQUIRED", feature: "claude-opus-5-5" }`, so the UI can offer the upgrade rather than quietly answering with a different model.

## Plan changes mid-conversation

Read the plan from the database at the start of each request, not from a session cookie that was issued last week. Then:

- **Upgrade:** the next message has the new tools. Nothing else to do.
- **Downgrade or failed payment:** the next message has the smaller set. A request already running finishes with what it started with; that is at most one request's worth.
- **History:** earlier turns may contain calls to a tool the user no longer has. Leave them; they are a record of what happened. The model sees in the current tool list what it can do now.

If plan changes arrive by webhook, as in our post on [syncing Polar subscriptions to plans](/blog/sync-polar-subscriptions-to-plans/), the plan column is current within seconds and nothing else needs to know.

## How the agent explains what is missing

A free user asks "what's the latest on this?" and the agent has no web search. Without guidance it may invent an answer or apologise vaguely. Do not add per-plan text to the system prompt (that splits the cache further and puts per-user state in a prompt that should be static). Add one general line instead:

> If a request needs a capability you do not have a tool for, such as searching the web, say so plainly and do not guess. The user can see which features their plan includes on the Billing page.

It is the same for every plan, and it is true for every plan.

The UI does the selling, not the model: show the plan's features next to the input, and when a `PLAN_REQUIRED` error or a "not available on this plan" tool result comes back, show an upgrade button next to the message.

## Test the map

Two tests catch most mistakes:

```ts
test("every entitled tool exists", () => {
  const names = new Set(allTools().map((t) => t.name));
  for (const [plan, e] of Object.entries(ENTITLEMENTS))
    for (const t of e.tools) assert.ok(names.has(t), `${plan}: unknown tool ${t}`);
});

test("tool lists are sorted and stable per plan", () => {
  for (const plan of Object.keys(ENTITLEMENTS) as PlanId[]) {
    const a = toolDefinitionsFor(plan).map((t) => t.name);
    assert.deepEqual(a, [...a].sort((x, y) => x.localeCompare(y)));
    assert.deepEqual(a, toolDefinitionsFor(plan).map((t) => t.name));
  }
});
```

Add a third for models, checking each one has a price row, and the map can no longer drift from the code or from billing.

## Summary

- Plans differ in tools, models and limits; keep all three in one entitlements map in code.
- Send each request only the plan's tools, sorted by name: one stable cache prefix per plan.
- Check the plan again when a tool runs, and validate any model id from the request.
- Read the plan from the database per request; let running requests finish.
- One static prompt line for missing capabilities; the UI, not the model, offers the upgrade.

<!-- site-only -->

*Agentwright Starter has plans in the `plans` table with a monthly token cap and a per-minute request limit, and every plan gets the same tools and model; per-plan tools and models are what this post would add. Its `lib/agent/tools.ts` already sends tools sorted by name, so a per-plan list stays cache-friendly. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
