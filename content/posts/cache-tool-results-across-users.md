---
title: "Caching tool results in an agent: what can be shared between users and what cannot"
description: "How to cache the results of agent tools to save time and API costs without leaking data: cache keys that include the scope of the data, public versus per-user results, TTLs from how fast the source changes, caching errors carefully, and how a tool cache differs from Claude's prompt cache."
date: 2027-01-15
slug: cache-tool-results-across-users
tags: [ai, typescript, performance, security]
---

<p class="lede">Your agent calls the same tools with the same inputs over and over: the same docs search, the same exchange rate, the same product page. Each call costs time and sometimes money at a third-party API. A cache in front of the tools fixes that, and it is also the easiest place in an agent product to show one customer another customer's data. This post is about getting the speed without the leak.</p>

## Two different caches

Claude's [prompt cache](/blog/prompt-caching-claude-agent-loop/) stores a prefix of your request on Anthropic's side and makes repeated input tokens cheaper. A tool cache is yours: it stores what your tool returned for an input, so the next identical call skips the work. They solve different problems and do not interact, except in one way: a cached tool result that is byte-for-byte the same as last time keeps the rest of the conversation identical too, which never hurts.

## Scope is part of the key

The one rule that prevents leaks: **the cache key contains everything that decides who may see the result.**

```ts
type Scope = { kind: "public" } | { kind: "user"; userId: string } | { kind: "org"; orgId: string };

function cacheKey(tool: string, input: unknown, scope: Scope) {
  const who = scope.kind === "public" ? "public" : `${scope.kind}:${scope.kind === "user" ? scope.userId : scope.orgId}`;
  return `tool:${tool}:v1:${who}:${hash(stableStringify(input))}`;
}
```

Each tool declares its scope, not each call:

- **Public:** public docs search, exchange rates, a public web page, a price table. Safe to share across all users.
- **Per user or per org:** anything that reads the customer's own data, their documents, their CRM, their database rows. The key includes their id.

When in doubt, the tool is per user. A per-user cache that could have been public costs you some hit rate; a public cache that should have been per user is an incident.

`stableStringify` sorts object keys, so `{a:1,b:2}` and `{b:2,a:1}` hit the same entry. The `v1` lets you invalidate everything for a tool when its output format changes.

## Credentials make results private

A tool that calls an outside API with the user's own token (their GitHub, their Google Drive) is per user even when the endpoint looks public. The token decides what the API returns: two users asking for "my open issues" with the same input get different answers. Scope such tools by the user, or by the connected account if one user can connect several.

## TTL from the source, not a default

Pick the time to live from how fast the source changes and how bad a stale answer is:

| Tool | TTL |
|---|---|
| Docs search over your own docs | until the next docs deploy (invalidate on deploy) |
| Exchange rates, public prices | minutes to an hour |
| A user's documents | short, or invalidate when they upload |
| Live status (orders, tickets) | do not cache |

Tell the model the age of what it gets when it matters: return `fetched_at` with cached results of data that changes, so it can say "as of 10 minutes ago".

## Errors: cache briefly or not at all

Do not cache failures for long. A timeout cached for an hour means an hour of the agent saying the service is down after it came back. Either skip caching errors, or cache them for a few seconds so a burst of identical calls during an outage does not hammer the failing service.

Never cache a "not found" that comes from a permission check. "No such document" for a user without access must not become "no such document" for the owner.

## Where to keep it

Start with your existing infrastructure:

- **Postgres** with a `tool_cache (key primary key, value jsonb, expires_at)` table and a periodic delete of expired rows. Fast enough for most tools, and one less service.
- **Redis or a platform key-value store** when the volume grows or you need lower latency.
- **In-process memory** only for small public data, since each server instance has its own copy.

Wrap it once in the tool runner, next to timeouts and validation, so every tool gets the same behaviour and a tool cannot forget to scope its key.

```ts
async function runTool(tool: ToolDef, input: unknown, ctx: Ctx) {
  if (!tool.cache) return tool.run(input, ctx);
  const key = cacheKey(tool.name, input, tool.cache.scope === "public" ? { kind: "public" } : { kind: "user", userId: ctx.userId });
  const hit = await cache.get(key);
  if (hit) return hit;
  const value = await tool.run(input, ctx);
  await cache.set(key, value, tool.cache.ttlSeconds);
  return value;
}
```

## Measure the hit rate

Log hits and misses per tool. A tool with a 2% hit rate is not worth the complexity; remove its cache. A public tool with a 60% hit rate saves real money on a paid API. [Large tool results](/blog/large-tool-results-agent-token-costs/) are a separate cost: a cache makes them faster, not cheaper in tokens, because the model still reads them.

## Summary

- A tool cache is yours and separate from Claude's prompt cache.
- The key contains the scope: public, per user or per org. When unsure, per user.
- Tools that use a user's credentials are per user.
- Set TTLs from how fast the source changes; do not cache live status.
- Cache errors briefly or not at all; never cache permission-based "not found".
- Wrap caching in the tool runner and watch hit rates per tool.

<!-- site-only -->

*Agentwright Starter runs every tool through one registry in `lib/agent/tools.ts`, which validates the input before `run` is called; that is where a scoped cache would go. It ships no tool cache. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
