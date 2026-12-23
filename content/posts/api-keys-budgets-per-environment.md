---
title: "Development, preview and production for an AI app: one Claude API key and budget each"
description: "How to keep development and test traffic from eating your production Claude budget and limits: a separate API key per environment, Anthropic workspaces with their own spend limits, cheap default models outside production, test users and seed data, and making sure a preview deployment can never charge real customers."
date: 2027-01-25
slug: api-keys-budgets-per-environment
tags: [ai, devops, nextjs, security]
---

<p class="lede">A loop in a local script, an eval run left going, a preview deployment shared with a friend who pastes a novel into it. In an AI product each of those is real money, and if every environment uses the same API key, it is the same money and the same rate limits as your customers'. Splitting environments properly takes an afternoon and saves you from the worst kind of bill: the one nobody can explain.</p>

## Three environments, three keys

Use a separate Claude API key for each environment:

| Environment | Key | Spend | Default model |
|---|---|---|---|
| Local development | one per developer | small | the cheapest that works |
| Preview and CI | shared, preview only | small | the cheapest that works |
| Production | production only | your real budget | what you sell |

Separate keys give you three things: you can see where cost comes from, revoking a leaked development key does not touch production, and a runaway test cannot use up the rate limits your customers depend on.

## Workspaces and spend limits

In the Claude Console you can group keys into workspaces and set limits per workspace. Put production in its own workspace and development and preview in another, each with a monthly spend limit that fits its purpose. When the development workspace reaches its limit, local scripts stop; production keeps running. Check the current options in the Console, since they change over time, and set a limit on every workspace you create.

Set an alert below the production limit too, so you hear about growth before customers hit a hard stop.

## Cheaper models outside production

Most development work does not need your production model. Make the default configurable and cheap outside production:

```ts
export const DEFAULT_MODEL =
  process.env.AGENT_MODEL || (process.env.VERCEL_ENV === "production" ? "claude-sonnet-5-6" : "claude-haiku-5-5");
```

(Use whatever variable your platform sets to tell environments apart.) Developers can still set `AGENT_MODEL` to test the real model on purpose. [Evals](/blog/evals-for-claude-agents-typescript/) should run on the production model before a release, because that is the behaviour you ship; everything else can be cheap.

## Preview deployments are public by default

A preview URL is often reachable by anyone with the link, and links travel. Treat previews as semi-public:

- **Require sign-in**, with sign-in limited to your team or a list of test accounts. Many platforms offer deployment protection for previews; turn it on.
- **Their own database.** A preview must never connect to the production database. Use a branch database or a shared staging database with test data. See [deploying with Vercel and Neon](/blog/deploy-nextjs-agent-saas-vercel-neon/) for one setup.
- **Billing in test mode.** Point previews at your billing provider's sandbox, with sandbox keys and a sandbox webhook. A preview with live billing keys can charge a real card.
- **No production secrets at all.** Scope environment variables per environment in your hosting platform and check that preview has none of the production values.

## Test users and seed data

Make development fast and free of real data:

- A seed script that creates plans, prices and a few users on different plans.
- Fixed test accounts for each plan, so you can check caps and upgrades without paying.
- No copies of production data in development. If you must debug with real data, do it in production with your admin tools, logged.

## CI without the API

Unit tests should not call Claude at all; replay [recorded streams](/blog/record-replay-claude-streams-tests/) instead. If CI runs a live smoke test, give it the preview key, the cheapest model and a tiny prompt, and run it only on the main branch or before a release, not on every push of every branch.

## Check it once a month

Look at cost per key in the Console. Development and preview cost should be small and predictable. A spike tells you about a script or an eval someone forgot, and you find it before it becomes a habit.

## Summary

- One API key per environment, one per developer locally.
- Production in its own workspace with its own limit; small limits elsewhere.
- Cheap default models outside production; evals on the real model before release.
- Previews: sign-in, their own database, sandbox billing, no production secrets.
- Seed data and test accounts instead of real data.
- No API calls in unit tests; a small live smoke test at most.
- Review cost per key monthly.

<!-- site-only -->

*Agentwright Starter reads its default model from `AGENT_MODEL` (`lib/agent/loop.ts`) and its keys from `.env.local` or `.env`, listed with comments in `.env.example`; `npm run db:seed` creates the plans and price rows, and its unit tests make no API calls. Per-environment defaults are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
