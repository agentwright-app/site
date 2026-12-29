---
title: Context engineering
slug: context-engineering
summary: Context engineering is the practice of deciding which tokens a language model sees at each step of a task. It covers the system prompt, tool definitions, retrieved data, conversation history and stored notes, and aims for a small, relevant selection.
kind: term
ring: 2
category: Agent architecture
aliases: [context-engineering, just-in-time retrieval, context rot]
related: [context-window, compaction, agent-memory, subagents, system-prompt, few-shot-prompting, retrieval-augmented-generation]
figure: context-engineering-parts.svg
figure_caption: Before every call, something decides which candidates enter the window.
sources:
  - title: Effective context engineering for AI agents - Anthropic (29 September 2025)
    url: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
    read: 2026-12-29
  - title: Context windows - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/context-windows
    read: 2026-12-29
  - title: Context editing - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/context-editing
    read: 2026-12-29
  - title: "Lost in the Middle: How Language Models Use Long Contexts (Liu and others, arXiv:2307.03172)"
    url: https://arxiv.org/abs/2307.03172
    read: 2026-12-29
  - title: Tool search tool - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool
    read: 2026-12-29
  - title: Memory tool - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool
    read: 2026-12-29
  - title: How we built our multi-agent research system - Anthropic
    url: https://www.anthropic.com/engineering/multi-agent-research-system
    read: 2026-12-29
  - title: Claude Developer Platform release notes - Claude API Docs
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-29
updated: 2027-01-03
publish: 2027-01-03
---

## Overview

A model answers from what is in its context window and from its training. In a single question the context is mostly the prompt. In an agent it grows by itself: every tool call adds a result, every turn adds to the history, and there is always more material that could be added. Choosing what goes in is then a recurring decision, made before each call to the model.

Anthropic's engineering article of 29 September 2025 defines context as the set of tokens included when sampling from a model, and context engineering as the strategies for curating and maintaining the optimal set of tokens during inference. It gives the goal as finding the smallest possible set of high-signal tokens that makes the desired outcome most likely.[^1]

### Contrast with prompt engineering

The same article calls context engineering the natural progression of prompt engineering:[^1]

| | Prompt engineering | Context engineering |
|---|---|---|
| Concerned with | how instructions are written and organised | everything the model sees: instructions, tools, external data, history |
| When it happens | mostly once, while writing the prompt | again each time something is passed to the model |
| Typical setting | one-shot classification or text generation | agents that work over many turns |

## How it works

### Why less can be more

A larger window does not remove the need to choose. The Claude documentation states that more context is not automatically better, and that accuracy and recall degrade as the token count grows, an effect it calls *context rot*.[^2] The engineering article explains it as a limited attention budget: in a transformer every token can attend to every other, so *n* tokens have on the order of *n*² relationships, and the effect is a gradual decline, not a cliff.[^1]

Position matters too. Liu and others (first submitted on 6 July 2023) tested models on finding information in long inputs and found that performance was often highest when the relevant part stood at the beginning or the end, and dropped when it stood in the middle.[^4]

Cost is a separate reason: everything in the window is billed as input on every call, although caching lowers the price of a repeated prefix.

### The parts

| Part | Advice in the article[^1] |
|---|---|
| System prompt | specific enough to guide behaviour, without hard-coding brittle if-else logic; the article calls this the right altitude |
| Tools | a minimal set with little overlap; if a person cannot say which tool applies, the model cannot be expected to |
| Examples | a few diverse, typical examples in place of a long list of edge cases |
| Message history | pruned or summarised as it grows |
| External data | loaded when needed, through references |

Tool definitions can be a large share. The documentation of the tool search tool gives about 55,000 tokens as typical for a setup with five MCP servers, before any work is done, and says that loading definitions on demand usually cuts this by more than 85 percent.[^5]

### Up front or just in time

Data can be placed in the context before the model starts, as in classic [[retrieval-augmented-generation|retrieval-augmented generation]], or fetched by the model while it works. In the *just-in-time* approach the context holds only lightweight identifiers, such as file paths, stored queries or links, and the agent loads the content with tools when it needs it. Names, folders and timestamps already tell the model something, so that it can explore step by step. The price is speed: exploring at run time is slower than reading prepared data, and an agent with poor tools or guidance can waste context on dead ends.[^1]

![Two columns. Up front: all documents are placed in the window before the first call. Just in time: only file names are in the window, and the model reads one file through a tool when it needs it](figure:context-engineering-jit.svg "Loading everything first is fast but fills the window; loading by reference keeps it small and costs extra calls.")

Many systems mix both. The article gives Claude Code as an example: `CLAUDE.md` files are loaded at the start, while search commands find other files on demand.[^1]

### Long tasks

For work that outgrows one window the article describes three techniques:[^1]

| Technique | What happens | Suits, according to the article |
|---|---|---|
| [[compaction|Compaction]] | the conversation is summarised and continues from the summary | tasks with much back-and-forth |
| Structured&nbsp;note-taking | the agent writes notes outside the window and reads them back later | iterative work with clear milestones |
| Sub-agents | separate agents explore in their own windows and return a condensed result, often 1,000 to 2,000 tokens | complex research and analysis |

![A main context window in the centre. Compaction replaces old turns with a summary; notes are written to a file and read back; a sub-agent works in its own window and returns a short result](figure:context-engineering-long.svg "Three ways to keep the main window small during a long task.")

The lightest form of compaction is clearing old tool results, since a raw result deep in the history is rarely needed again.[^1] The Claude API offers this as a beta feature (`clear_tool_uses_20250919`): by default it starts at 100,000 input tokens and keeps the last three tool uses.[^3] For notes there is a [[agent-memory|memory tool]], whose files are stored by the application.[^6] Splitting work among agents has its own cost: Anthropic reported that its multi-agent research system used about 15 times as many tokens as a chat.[^7]

Removing content always risks removing something that was needed. In a test on 29 December 2026, a conversation with six file reads shrank from 32,219 to 11,271 input tokens when the API cleared all but the last two results. Asked how many files had been read, Claude Opus 5.6 and Sonnet 5.6 still answered six; Claude Haiku 5.5 answered two and explained that the other results had been cleared. In a second run with similar files, Haiku 5.5 answered six but said that it could no longer see the contents of four of them. These are single runs, and answers can vary.

Clearing also changes the prefix of the request, so cached content after that point has to be written again.[^3]

## Example

The script assembles a context before each call: fixed parts first, old tool results replaced by a reference, then the newest turns that fit the budget. Token counts are estimated as one token per four characters, which is only a rough rule; real code would use a token-counting endpoint. It was run with Node.js 22; no API was called.

```js
const tokens = (s) => Math.ceil(s.length / 4);         // rough estimate, not a tokenizer

function assemble({ system, notes, turns }, { budget, keepResults }) {
  // 1. Clear all but the newest tool results; leave a pointer so that they can be loaded again.
  const results = turns.filter((t) => t.kind === "result");
  const stale = new Set(results.slice(0, Math.max(0, results.length - keepResults)));
  const slim = turns.map((t) => (stale.has(t) ? { ...t, text: `[cleared: read ${t.ref} again if needed]` } : t));

  // 2. Fixed parts always go in; history is added from the newest turn backwards.
  let used = tokens(system) + tokens(notes);
  const kept = [];
  for (const t of slim.toReversed()) {
    if (used + tokens(t.text) > budget) break;
    used += tokens(t.text);
    kept.unshift(t);
  }
  return { used, kept, cleared: stale.size, dropped: turns.length - kept.length };
}

const file = (name, size) => ({ kind: "result", ref: name, text: "x".repeat(size * 4) });
const state = {
  system: "You fix failing tests. Read files by path when you need them.",
  notes: "Goal: make test 14 pass. Done: parser.js is fine. Next: check date.js.",
  turns: [
    { kind: "user", text: "Test 14 fails since yesterday. Find out why." },
    file("parser.js", 3000), { kind: "assistant", text: "parser.js looks correct." },
    file("log.txt", 9000), { kind: "assistant", text: "The log points to a date problem." },
    file("date.js", 1200),
  ],
};

const total = [state.system, state.notes, ...state.turns.map((t) => t.text)].reduce((n, s) => n + tokens(s), 0);
console.log("everything:", total, "tokens");
for (const opts of [{ budget: 4000, keepResults: 1 }, { budget: 4000, keepResults: 3 }]) {
  const c = assemble(state, opts);
  console.log(opts, "->", c.used, "tokens, cleared", c.cleared + ", dropped", c.dropped);
  console.log("  " + c.kept.map((t) => (t.text.length > 60 ? `${t.ref} (full)` : t.text)).join("\n  "));
}
```

Saved as an `.mjs` file and run, it prints:

```text
everything: 13260 tokens
{ budget: 4000, keepResults: 1 } -> 1281 tokens, cleared 2, dropped 0
  Test 14 fails since yesterday. Find out why.
  [cleared: read parser.js again if needed]
  parser.js looks correct.
  [cleared: read log.txt again if needed]
  The log points to a date problem.
  date.js (full)
{ budget: 4000, keepResults: 3 } -> 1243 tokens, cleared 0, dropped 4
  The log points to a date problem.
  date.js (full)
```

With one result kept, the whole course of the task fits in about a tenth of the tokens, and each cleared file can be read again by name. With all three results kept, the log does not fit, and everything before it is lost, including the user's request. The notes still state the goal, which is the reason for keeping them outside the history.

## Common mistakes

- **Filling the window because it is large.** Recall can fall as the token count grows.[^2]
- **Offering every tool to every task.** The article names bloated tool sets as one of the most common failures it sees.[^1]
- **Summarising too hard.** Overly aggressive compaction can lose details whose importance shows only later; the article advises tuning first for recall and then for precision.[^1]
- **Clearing results without a way back.** A path or an identifier lets the agent load the content again.
- **Rewriting early parts of the context on every call.** This defeats prompt caching.[^3]
- **Treating retrieved text as instructions.** Web pages and files can carry a [[prompt-injection|prompt injection]].

## History

| Date | Event |
|---|---|
| 6 July 2023 | Liu and others submit "Lost in the Middle", on how models use long contexts.[^4] |
| 29 September 2025 | Anthropic publishes its article on context engineering[^1] and launches context editing in beta.[^8] |
| 17 February 2026 | The memory tool and the tool search tool no longer need a beta header.[^8] |
