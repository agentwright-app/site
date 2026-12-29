---
title: Effort parameter
slug: effort-parameter
summary: The effort parameter is a Claude API setting that controls how many tokens the model spends on a response. It has up to five levels, from low to max, and affects thinking, tool calls and text together.
kind: term
ring: 1
category: Claude API
aliases: [effort level, effort levels, effort setting, output_config.effort, per-message effort]
related: [extended-thinking, prompt-caching, tokens, usage-metering, subagents, evals]
figure: effort-parameter-ladder.svg
figure_caption: One setting, up to five levels; it scales all output tokens, not only thinking.
sources:
  - title: Effort - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/effort
    read: 2026-12-29
  - title: Per-message effort - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/effort-per-message
    read: 2026-12-29
  - title: Thinking context and caching - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/reference/context-and-caching
    read: 2026-12-29
  - title: Thinking configuration - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/reference/configuration
    read: 2026-12-29
  - title: Adaptive thinking - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/adaptive
    read: 2026-12-29
  - title: Claude Developer Platform release notes - Claude API Docs
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-29
updated: 2027-01-03
publish: 2027-01-03
---

## Overview

The same model can answer a question briefly or work on it at length. The effort parameter lets the caller choose where on that scale a request should sit, without switching models: higher levels spend more tokens for more capability, lower levels give up some capability for faster and cheaper responses.[^1]

It is set in the request body as `output_config.effort`. The documentation describes it as a behavioural signal and not a strict token budget: at a low level the model still thinks about a sufficiently difficult problem, only less than it would at a higher one.[^1] The hard limit on a response remains `max_tokens`.

## How it works

### Levels

| Level | Documented description[^1] | Typical use named there |
|---|---|---|
| `low` | most efficient; significant token savings with some capability reduction | simpler tasks, such as those given to subagents |
| `medium` | balanced, moderate token savings | agentic tasks that weigh speed, cost and performance |
| `high` | as many tokens as the task needs for excellent results | complex reasoning, difficult coding |
| `xhigh` | extended capability for long-horizon work | agentic tasks of over 30 minutes |
| `max` | no constraint on token spending other than the output limit | the deepest reasoning and most thorough analysis |

Which levels exist depends on the model, and so does the default. As documented on 29 December 2026:[^1]

| Models | Levels | Default |
|---|---|---|
| Claude Opus 5.6, Opus 5.5, Sonnet 5.6, Haiku 5.5 | all five | `medium` |
| Other models numbered 4.7 or later, such as Claude Opus 5 and Sonnet 5.5 | all five | `high` |
| Claude Opus 4.6, Sonnet 4.6, Mythos Preview | `low`, `medium`, `high`, `max` | `high` |
| Claude Opus 4.5 | `low`, `medium`, `high` | `high` |

Leaving the field out is the same as setting the default.[^1] Test requests on the same day agreed with the table; a level that a model lacks returned a 400 error that lists the supported ones, and Claude Haiku 4.5 rejected the parameter altogether.

### What it changes

Effort applies to every output token: the text, the tool calls with their arguments, and the thinking when it is active. It therefore also works with thinking off.[^1]

- **Thinking.** On models with adaptive thinking, effort is the main control over how often and how deeply the model thinks. No level guarantees a thinking block.[^5]
- **Tool calls.** At lower levels the model tends to combine operations into fewer calls and to act without a preamble; at higher levels it makes more calls, explains its plan and writes more detailed summaries.[^1]
- **Length of the answer.** This varies by model. For Claude Fable 5.2 the documentation says that effort barely changes how long the replies are, and recommends the prompt for that.[^1]

Effort replaced the thinking budget as the recommended control of thinking depth. On Claude Opus 4.5, which still uses `budget_tokens`, both can be set.[^1] On Claude Haiku 5.5 and Opus 5, thinking can be switched off only at `high` or below; together with `xhigh` or `max` the request returns a 400 error.[^4] Claude Sonnet 5 has no such limit.[^4]

### Cost and latency

Output tokens cost the same at every level; a higher level costs more because it produces more of them, and takes longer for the same reason. A small test on 29 December 2026 sent one counting puzzle three times per level. Every answer was correct, so on this problem the extra tokens bought nothing. The figures are average output tokens, thinking included:

| Model | `low` | `medium` | `high` | `xhigh` | `max` |
|---|---|---|---|---|---|
| Claude Opus 5.6 | 1,307 | 1,222 | 1,402 | 1,538 | 2,906 |
| Claude Sonnet 5.6 | 1,409 | 1,371 | 1,592 | 2,268 | 5,020 |
| Claude Haiku 5.5 | 3,929 | 3,895 | 4,816 | 9,629 | 22,985 |

![Bar chart of average output tokens for Claude Haiku 5.5: low 3,929, medium 3,895, high 4,816, xhigh 9,629 and max 22,985](figure:effort-parameter-tokens.svg "One puzzle on Claude Haiku 5.5, average of three runs per level: the top levels account for most of the growth.")

The three lower levels were hardly distinguishable here, while `max` used two to six times as many tokens as `medium`. One puzzle and three runs per level say little about other work. The documentation advises comparing levels on one's own tasks, notes that `max` can use many more tokens for no gain, and warns that levels are calibrated per model, so that the same name does not mean the same amount of thinking after a model change.[^1]

### Prompt caching

The top-level effort value is part of the rendered prompt, so changing it between requests can invalidate a [[prompt-caching|prompt cache]]. On Claude Opus 5, Sonnet 5, Fable 5 and earlier models, a change can lose the cached tools and system prompt as well as the messages; on other models it can lose the messages only. Setting the default explicitly changes nothing.[^3]

To vary the level inside a conversation, the API has *per-message effort*, a beta feature. A message with `role: "system"`, empty `content` and its own `output_config.effort` is appended to the conversation, and the top-level value stays as it was. The new level applies from the next user turn with new input, and the cached prefix still matches. The request needs the header `anthropic-beta: mid-conversation-output-config-2026-07-01`. Models such as Claude Fable 5 do not support it and return a 400 error, as does a change of level while thinking is switched off.[^2]

![Two conversations. Changing the top-level value from medium to high: the cached messages are processed again. Appending a system message with the new level: everything before it is still read from the cache](figure:effort-parameter-cache.svg "A top-level change can lose the cached messages; an appended per-message change does not.")

In a test on 29 December 2026, changing the top-level value from `medium` to `high` in a three-turn conversation lost the cached messages on Claude Opus 5.6 and Sonnet 5.6, the whole prefix on Opus 5, and nothing on Haiku 5.5. The shape of the conversation mattered: with only two turns and the cache breakpoint on the first message, Opus 5.6 and Sonnet 5.6 lost nothing either. With per-message effort all four kept the full cache, provided the beta header had been sent from the first request: on Opus 5, adding the header partway was itself enough to miss the cache.

## Example

The script holds the documented levels for a few models, checks a requested level before sending, and builds a request body with a per-message change. It was run with Node.js 22; no API was called.

```js
const FIVE = ["low", "medium", "high", "xhigh", "max"];
const MODELS = {                                   // as documented on 29 December 2026
  "claude-opus-5-6":   { levels: FIVE, fallback: "medium", perMessage: true },
  "claude-haiku-5-5":  { levels: FIVE, fallback: "medium", perMessage: true },
  "claude-opus-4-6":   { levels: ["low", "medium", "high", "max"], fallback: "high" },
  "claude-opus-4-5":   { levels: ["low", "medium", "high"], fallback: "high" },
  "claude-haiku-4-5":  { levels: [] },             // no effort support
};

// Returns the output_config to send, or throws before a request is wasted.
function effortConfig(model, level) {
  const m = MODELS[model];
  if (level === undefined) return {};              // the model's default applies
  if (!m.levels.includes(level))
    throw new Error(`${model}: "${level}" not supported (${m.levels.join(", ") || "no effort parameter"})`);
  return { output_config: { effort: level } };
}

for (const [model, level] of [["claude-opus-5-6", "xhigh"], ["claude-opus-4-6", "xhigh"],
                              ["claude-haiku-4-5", "low"], ["claude-haiku-5-5", undefined]]) {
  try { console.log(model, JSON.stringify(effortConfig(model, level)), "default:", MODELS[model].fallback); }
  catch (e) { console.log("rejected:", e.message); }
}

// Change the level for later turns without touching the cached prefix.
function changeEffort(model, messages, level) {
  if (!MODELS[model].perMessage) throw new Error(`${model}: no per-message effort`);
  effortConfig(model, level);
  return [...messages, { role: "system", content: [], output_config: { effort: level } }];
}
const history = [{ role: "user", content: "Plan the migration." }, { role: "assistant", content: "1. ..." }];
const next = [...changeEffort("claude-opus-5-6", history, "low"), { role: "user", content: "Summarise it." }];
console.log(next.map((m) => m.role + (m.output_config ? `(${m.output_config.effort})` : "")).join(" > "));
console.log("prefix unchanged:", JSON.stringify(next.slice(0, 2)) === JSON.stringify(history));
```

Saved as an `.mjs` file and run, it prints:

```text
claude-opus-5-6 {"output_config":{"effort":"xhigh"}} default: medium
rejected: claude-opus-4-6: "xhigh" not supported (low, medium, high, max)
rejected: claude-haiku-4-5: "low" not supported (no effort parameter)
claude-haiku-5-5 {} default: medium
user > assistant > system(low) > user
prefix unchanged: true
```

The second and third requests would have failed with a 400 error. A real request with the same field needs an API key:

```bash
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "content-type: application/json" \
  -d '{"model": "claude-opus-5-6", "max_tokens": 16000,
       "output_config": {"effort": "low"},
       "messages": [{"role": "user", "content": "Name three prime numbers above 100."}]}'
```

## Common mistakes

- **Treating a level as a budget.** Effort does not cap anything; spending limits need `max_tokens` and metering.[^1]
- **Keeping a small `max_tokens` at a high level.** Thinking counts towards it, so the answer can be cut off or never start.[^1]
- **Carrying a level over to a new model.** Defaults and calibration differ; Claude Opus 5.6 defaults to `medium`, Opus 5 to `high`.[^1]
- **Changing the top-level value in mid-conversation.** This can turn cache reads into full-price input.[^3]
- **Putting `effort` at the top level of the body, or using `adaptive` as a level.** The field belongs in `output_config`; `adaptive` is a value of `thinking.type`. Both mistakes returned a 400 error in a test on 29 December 2026.
- **Using `max` by default.** It is slower and costs more; for Claude Fable 5.2 the documentation reserves it for measuring the model's ceiling and for rare tasks where time and tokens do not matter.[^1]

## History

| Date | Event |
|---|---|
| 24 November 2025 | The effort parameter launches in beta with Claude Opus 4.5.[^6] |
| 5 February 2026 | It no longer needs a beta header and supports Claude Opus 4.6; the release notes say that effort replaces `budget_tokens` on new models.[^6] |
| 16 April 2026 | The `xhigh` level is added with Claude Opus 4.7.[^6] |
| 1 September 2026 | Per-message effort enters beta.[^6] |
| 21 December 2026 | Claude Sonnet 5.6 launches with the default `medium`, where Sonnet 5.5 had `high`.[^6] |
