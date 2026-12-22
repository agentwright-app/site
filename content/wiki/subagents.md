---
title: Subagents
slug: subagents
summary: A subagent is a separate agent instance that a main agent starts to handle one subtask in its own context window, returning only a final report. Delegation keeps the main context small and lets subtasks run in parallel, at the cost of more tokens.
kind: term
ring: 1
category: Agent architecture
aliases: [subagent, sub-agent, sub-agents, orchestrator-worker, orchestrator-workers, multi-agent system, multi-agent systems]
related: [agent-loop, context-window, human-in-the-loop, tool-use, agent-memory, prompt-injection]
figure: subagents-fanout.svg
figure_caption: The lead agent sends out tasks and gets back reports; the work in between stays in the subagents' contexts.
sources:
  - title: Subagents in the SDK - Claude Code Docs
    url: https://code.claude.com/docs/en/agent-sdk/subagents
    read: 2026-12-22
  - title: Create custom subagents - Claude Code Docs
    url: https://code.claude.com/docs/en/sub-agents
    read: 2026-12-22
  - title: How we built our multi-agent research system - Anthropic (13 June 2025)
    url: https://www.anthropic.com/engineering/multi-agent-research-system
    read: 2026-12-22
  - title: Building effective agents - Anthropic (19 December 2024)
    url: https://www.anthropic.com/engineering/building-effective-agents
    read: 2026-12-22
  - title: Effective context engineering for AI agents - Anthropic (29 September 2025)
    url: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
    read: 2026-12-22
updated: 2026-12-29
publish: 2026-12-29
---

## Overview

An [[agent-loop|agent loop]] accumulates everything it does in one conversation: every file read, search result and command output stays in the context for the rest of the task. Delegation is a way out. The Claude Agent SDK describes subagents as separate agent instances that a main agent can spawn for focused subtasks, used to isolate context, run analyses in parallel and apply specialised instructions without adding them to the main agent's prompt.[^1]

Anthropic's December 2024 article on building agents named the underlying pattern *orchestrator-workers*: a central model dynamically breaks a task down, delegates the parts to worker models and synthesises their results. It differs from fixed parallelisation in that the subtasks are not defined in advance but chosen by the orchestrator for the input at hand, which suits tasks such as code changes across an unknown number of files or searches across many sources.[^4]

## How it works

### Delegation and what comes back

In the Agent SDK and Claude Code, Claude delegates through a tool, named `Agent` in `tool_use` blocks (`Task` before Claude Code v2.1.63). The main agent writes a prompt for the subagent and picks a subagent type; Claude decides when to delegate from each subagent's `description`, or a user can name one explicitly.[^1] A subagent definition holds a description, a system prompt, and optionally a tool list, a model and other settings; definitions can be passed in code or stored as Markdown files in `.claude/agents/`.[^1][^2]

| A non-fork subagent receives | It does not receive |
|---|---|
| its own system prompt and the prompt written by the main agent | the main conversation's history |
| the project's CLAUDE.md, unless configured to omit it | the main agent's system prompt |
| the tool definitions it is allowed | skills not preloaded for it |

The table follows the SDK's documentation.[^1] Anything the subagent needs, such as file paths, error messages or earlier decisions, has to be written into the prompt it is given.[^1] A *fork* is the exception: it starts with a copy of the conversation so far.[^1]

The intermediate tool calls and results stay inside the subagent; only its final message returns to the parent, which may summarise it further.[^1] Anthropic's context-engineering article puts typical figures on this: a subagent may use tens of thousands of tokens or more exploring, but return a condensed summary of often 1,000 to 2,000 tokens.[^5]

![Sequence between the main agent, two subagents and their tools. The main agent sends a task prompt to each subagent; each makes several tool calls and receives large results inside its own context; each returns one short report; the main agent combines the two reports into its answer](figure:subagents-sequence.svg "Tool results stay with the subagent that asked for them; only reports travel back.")

### Parallelism and nesting

Subagents can run concurrently, so independent subtasks finish in the time of the slowest rather than the sum.[^1] In the Agent SDK and in Claude Code, a subagent that Claude spawns from the main conversation starts in the background by default;[^1][^2] in the SDK, Claude waits when its next action needs the report,[^1] while in an interactive Claude Code session the user turns off fork mode to let Claude wait.[^2] Subagents can spawn subagents of their own, by default up to three layers below the main agent,[^1] and Claude Code limits how many run at once (64 by default on machines with more than 4 GB of memory, 32 otherwise, as documented on 22 December 2026).[^2] The SDK also offers a spending cap for the whole query that counts subagent requests and refuses new subagents once reached.[^1]

### Restricting subagents

Each subagent can be limited to specific tools, for example a reviewer that can read and search but not edit, which the SDK presents as a way to reduce the risk of unintended actions.[^1] A subagent can also run on a different model; Claude Code lists routing tasks to faster, lower-cost models among the reasons to use subagents.[^2] Background subagents still ask for permission: Claude Code surfaces a tool approval in the main session and names the subagent asking,[^2] so a [[human-in-the-loop]] gate keeps working across delegation.

A subagent may read web pages or files nobody has reviewed, and its report carries that text back to the main agent. Claude Code scans each final report before Claude reads it: text that imitates its own output, such as a `<system-reminder>` tag, is defused with an inserted backslash, and a report that imitates such tags or mentions permission settings gets a marker line naming the matched patterns. The report also arrives under a header stating that instructions inside it are the subagent's words and carry no authority from the user. The documentation adds that the scan is no substitute for restricting what a subagent can reach.[^2] This is a defence against [[prompt-injection|prompt injection]] relayed through a report.

## Trade-offs

Anthropic's account of its multi-agent research system, published in June 2025, gives the clearest numbers. A lead agent on Claude Opus 4 with Claude Sonnet 4 subagents outperformed a single Claude Opus 4 agent by 90.2 percent on its internal research evaluation. In its analysis of the BrowseComp evaluation, token usage alone explained 80 percent of the variance in performance, and the authors conclude that multi-agent systems work mainly because they help spend enough tokens to solve the problem.[^3] They spend them fast: agents typically used about 4 times as many tokens as chat interactions, and multi-agent systems about 15 times as many.[^3]

| | Single agent | Orchestrator with subagents |
|---|---|---|
| Main context | grows with every tool result | grows with reports only[^5] |
| Latency of independent subtasks | sum of their times | time of the slowest[^1] |
| Total tokens | lower | about 15 times chat, against about 4 times for one agent[^3] |
| Shared state | the whole conversation | only what is written into each prompt[^1] |
| Fits | tightly coupled work, iterative back-and-forth | breadth-first work that splits into independent parts[^3] |

The research system's authors note that tasks where all agents must share the same context, or with many dependencies between agents, are a poor fit, and that most coding tasks contain fewer truly parallel parts than research.[^3] Claude Code's documentation gives similar guidance: keep work in the main conversation when it needs frequent back-and-forth, when phases share much context, for quick targeted changes, or when latency matters, since a fresh subagent may need time to gather context; use subagents when a task produces verbose output that is not needed later, needs its own tool restrictions, or is self-contained and can return a summary.[^2]

### Delegating well

The same account lists failure modes of early versions: spawning 50 subagents for simple queries, and subagents duplicating each other's searches when given short instructions such as "research the semiconductor shortage". Each subagent, it concludes, needs an objective, an output format, guidance on tools and sources, and clear task boundaries; the lead agent's prompt was also given scaling rules, from one agent with 3 to 10 tool calls for simple fact-finding to more than 10 subagents for complex research.[^3] Running three to five subagents in parallel, each using three or more tools in parallel, cut research time by up to 90 percent for complex queries.[^3]

## Example

The following script imitates the arithmetic of delegation with stand-in subagents, so that it runs offline without a model. Each stand-in waits for a given time and reports the context it would have built; the token sizes are assumptions written at the top of the script, with the report size taken from the 1,000 to 2,000 tokens the context-engineering article mentions.[^5] It was run with Node.js 22.

```js
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Assumed sizes, in tokens, for the illustration (not measurements).
const SETUP = 3_000;     // each fresh context: system prompt and tool definitions
const PER_FILE = 4_000;  // tool results from reading one file
const REPORT = 1_500;    // the summary a subagent hands back

// Stand-in for one subagent run: its own context, its own tool calls, one final report.
async function subagent(task) {
  await sleep(task.ms);                                   // its model calls and tools take time
  const context = SETUP + task.files * PER_FILE;          // what this subagent's context grew to
  return { name: task.name, context, report: REPORT };
}

const tasks = [
  { name: "auth", files: 9, ms: 300 },
  { name: "billing", files: 6, ms: 200 },
  { name: "webhooks", files: 7, ms: 400 },
];

// One agent does everything itself: every tool result stays in its one context.
const single = SETUP + tasks.reduce((sum, t) => sum + t.files * PER_FILE, 0);

// The orchestrator delegates; the three subagents run at the same time.
let start = Date.now();
const runs = await Promise.all(tasks.map(subagent));
const parallelMs = Date.now() - start;

start = Date.now();
for (const t of tasks) await subagent(t);
const sequentialMs = Date.now() - start;

const lead = SETUP + runs.reduce((sum, r) => sum + r.report, 0);
const largest = Math.max(lead, ...runs.map((r) => r.context));
const processed = lead + runs.reduce((sum, r) => sum + r.context, 0);

const tenths = (ms) => `${(Math.round(ms / 100) / 10).toFixed(1)} s`;
console.log(`time:   in parallel ${tenths(parallelMs)}, one after another ${tenths(sequentialMs)}`);
console.log(`single agent context:  ${single.toLocaleString("en")} tokens`);
console.log(`orchestrator context:  ${lead.toLocaleString("en")} tokens (largest context ${largest.toLocaleString("en")})`);
console.log(`tokens in all contexts: ${processed.toLocaleString("en")} vs ${single.toLocaleString("en")}`);
```

Saved as an `.mjs` file and run, it prints:

```text
time:   in parallel 0.4 s, one after another 0.9 s
single agent context:  91,000 tokens
orchestrator context:  7,500 tokens (largest context 39,000)
tokens in all contexts: 104,500 vs 91,000
```

![Three pairs of bars from the example script. Main context: 91,000 tokens for a single agent, 7,500 for the orchestrator. Time for three independent subtasks: 0.9 seconds one after another, 0.4 seconds in parallel. Tokens across all contexts: 91,000 for the single agent, 104,500 with subagents](figure:subagents-tradeoff.svg "The example's numbers: a small main context and parallel time, paid for with extra tokens.")

The orchestrator's context stays at a twelfth of the single agent's, no context grows past 39,000 tokens, and the independent work takes the time of the slowest subagent. The price is the setup of three more contexts. The script counts each context once; in a real loop each model call sends its context again as input, so billed tokens are higher on both sides. For production systems, Anthropic's measured figures are the ones given above: about 4 times chat for single agents and about 15 times for multi-agent systems.[^3]

## Common mistakes

- **Vague task prompts.** Subagents start without the conversation; without an objective, output format and boundaries they duplicate or miss work.[^3][^1]
- **Delegating coupled work.** Tasks that need shared context or constant coordination suit one agent better.[^3]
- **No limits.** Depth, concurrency and spend should be capped; a prompt can grow into a tree of agents.[^1]
- **Giving every subagent every tool.** A narrow tool list limits what a mistaken or misled subagent can do.[^1]
- **Trusting reports as instructions.** A report can carry text from sources nobody reviewed.[^2]
- **Expecting a verbatim report in the final answer.** The parent may summarise it; ask explicitly to keep it.[^1]

## History

| Date | Event |
|---|---|
| 19 December 2024 | Anthropic's "Building effective agents" describes the orchestrator-workers workflow.[^4] |
| 13 June 2025 | Anthropic describes the orchestrator-worker architecture of its Research feature and its token costs.[^3] |
| 29 September 2025 | Anthropic's context-engineering article lists sub-agent architectures, with compaction and note-taking, as a technique for long tasks.[^5] |
