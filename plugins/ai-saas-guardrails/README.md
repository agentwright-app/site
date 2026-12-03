# ai-saas-guardrails

Two agent skills for developers who build a product on the Claude API. They work in Claude Code
and in other coding agents that read `SKILL.md` files.

| Skill | What it does |
|---|---|
| [`claude-api-cost-metering`](skills/claude-api-cost-metering/SKILL.md) | Implements or reviews per-user cost metering: usage fields including cache reads and 5-minute / 1-hour cache writes, integer micro-dollar costs, versioned price rows with a price id on every usage row, long-prompt, Batch API and US-only pricing, idempotent recording, and spend caps checked atomically before every model turn. Includes a TypeScript cost function with tests and a Postgres schema. |
| [`claude-saas-launch-review`](skills/claude-saas-launch-review/SKILL.md) | A read-only pre-launch review with PASS / FAIL / UNKNOWN per check and file:line evidence: metering and caps, abuse limits, API keys, payment webhooks and plans, tenant isolation, agent tools and prompt injection, failure behaviour and emergency switches. |

The skills do not call any API, install anything or send data anywhere. Prices in them are a dated
snapshot (checked 2026-12-03); the metering skill tells the agent to have you verify them on
Anthropic's pricing page.

## Install

With the [skills CLI](https://github.com/vercel-labs/skills) (any supported agent):

```bash
npx skills add agentwright-app/site --skill claude-api-cost-metering
npx skills add agentwright-app/site --skill claude-saas-launch-review
```

Always pass `--skill` (or the folder path `agentwright-app/site/plugins/ai-saas-guardrails/skills`):
the repository also holds third-party skills under `.claude/skills/` that are used to maintain
the website, and a bare `npx skills add agentwright-app/site` lists those too.

As a Claude Code plugin:

```
/plugin marketplace add agentwright-app/site
/plugin install ai-saas-guardrails@agentwright
```

## Licence

The two skill folders under `skills/` are MIT licensed; each has its own `LICENSE` file. The rest
of this repository is not open source.
