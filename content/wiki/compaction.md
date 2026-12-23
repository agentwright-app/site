---
title: Compaction
slug: compaction
summary: "Compaction shortens a long model conversation by replacing its older turns with a summary, so that the work can continue inside the context window. A lighter relative, context editing, removes old tool results instead of summarising them."
kind: term
ring: 1
category: Agent architecture
aliases: [context compaction, conversation compaction, context editing, tool result clearing]
related: [context-window, agent-memory, prompt-caching, agent-loop, subagents, token-counting]
figure: compaction-swap.svg
figure_caption: "One summary takes the place of the older turns; recent turns can stay word for word."
sources:
  - title: "Compaction overview - Claude API Docs"
    url: https://platform.claude.com/docs/en/build-with-claude/compaction
    read: 2026-12-23
  - title: "Compaction on demand - Claude API Docs"
    url: https://platform.claude.com/docs/en/build-with-claude/compaction-on-demand
    read: 2026-12-23
  - title: "Compaction at a token threshold - Claude API Docs"
    url: https://platform.claude.com/docs/en/build-with-claude/compaction-threshold
    read: 2026-12-23
  - title: "Context editing - Claude API Docs"
    url: https://platform.claude.com/docs/en/build-with-claude/context-editing
    read: 2026-12-23
  - title: "Compaction that keeps recent turns - Claude API Docs"
    url: https://platform.claude.com/docs/en/build-with-claude/compaction-keep-recent-turns
    read: 2026-12-23
  - title: "Compaction and preserved thinking - Claude API Docs"
    url: https://platform.claude.com/docs/en/build-with-claude/compaction-thinking-blocks
    read: 2026-12-23
  - title: "Effective context engineering for AI agents - Anthropic (29 September 2025)"
    url: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
    read: 2026-12-23
  - title: "Claude Developer Platform release notes - Claude API Docs"
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-23
  - title: "Memory tool - Claude API Docs"
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool
    read: 2026-12-23
updated: 2026-12-25
publish: 2026-12-25
---

## Overview

A chat model keeps nothing between requests, so the application sends the whole conversation each time. In an [[agent-loop|agent loop]] that conversation also holds every tool call and result, and it grows until it no longer fits the [[context-window|context window]]. Size is not the only problem: Anthropic's documentation gives a second reason to keep the active context small, that response quality degrades as a conversation grows.[^1]

Anthropic's article on context engineering defines compaction as taking a conversation that nears the limit, summarising its contents and starting a new context window with the summary.[^7] There are two families of techniques:

- **Summarising.** Older turns are replaced by a text that a model writes about them.
- **Clearing.** Old content, usually tool results, is removed by a rule and nothing is written in its place except a marker. The same article calls this one of the safest and lightest forms of compaction, because an agent rarely needs to see a raw result again once it has used it.[^7]

An application can do both itself. The Claude API also offers both as server-side features, in beta as of 23 December 2026.[^1][^4]

## Compaction in the Claude API

The documentation describes two ways to have the API write the summary and recommends the first wherever it is available.[^1]

| | On demand | At a token threshold |
|---|---|---|
| Who decides when | the application, by sending a request | the API, when the input reaches a trigger[^1] |
| How to ask | top-level `compaction: {"type": "summarize"}`[^2] | a `compact_20260112` edit in `context_management.edits`[^3] |
| Beta header | `compact-2026-09-04`[^2] | `compact-2026-01-12`[^3] |
| What comes back | one `compaction` block and no reply[^2] | a `compaction` block, then the normal reply[^3] |
| What is sent next | the block first, in place of the summarised messages[^2] | the response appended as usual; the API ignores what precedes the block[^3] |

### On demand

The application sends the conversation as it stands, with the `compaction` parameter. The response has the [[stop-reason|stop reason]] `compaction` and a single block that holds the summary as readable text, plus a signature. On later requests that block goes first in `messages`, unchanged, and the messages it covers are left out.[^2] Turns to be kept word for word are simply not sent for summarising; they follow the block afterwards.[^5]

![Sequence between an application and the Messages API. 1: messages 1 to 8 with the compaction parameter. 2: one compaction block comes back, no reply. The application swaps the block in for messages 1 to 8. 3: the block and user message 9. 4: an ordinary reply](figure:compaction-on-demand.svg "Asking for the summary is a request of its own; the block then stands in for the messages it covers.")

The API checks the swap. In tests made for this entry on 23 December 2026 with Claude Haiku 5.5 and Claude Opus 5.6, a request that left summarised messages in front of the block was refused with the error code `compaction_block_misplaced`, and one with an edited summary with `compaction_content_mismatch`; both are documented 400 errors.[^2] Two other mistakes can pass without an error, according to the documentation: leaving the block out of a later request, so that the model gets no summary, and leaving summarised messages after the block, so that they are sent again.[^2] Both were accepted with status 200 in the same tests. Every later request that carries the block also needs the beta header.[^2]

The conversation must still fit the window when the summary is requested, so compaction has to happen before the limit is reached. A tool call at the end of the conversation needs its result first.[^2]

### At a threshold

With the threshold form, the application adds one setting to its ordinary requests. When the input reaches the trigger, 150,000 tokens by default and at least 50,000, the API writes the summary partway through the request and then answers from the shortened context. `pause_after_compaction` stops after the summary instead, so that recent messages can be put back before the model continues.[^3] In tests on 23 December 2026 with Claude Haiku 5.5, a trigger of 49,999 was refused with a 400 error; with the default trigger, a prompt of about 118,000 tokens was answered without a summary and one of about 164,000 was summarised first.

### Clearing with context editing

Context editing works on the server before the prompt reaches the model, while the application keeps its full, unmodified history.[^4] The page on the memory tool says instead that context editing clears results "on the client".[^9] In a test on 23 December 2026 with Claude Haiku 5.5, the request carried five full results and the API itself cleared the two oldest and reported it in the response. The strategy `clear_tool_uses_20250919` replaces the oldest tool results with placeholder text once the prompt passes a trigger, 100,000 input tokens by default. The newest three tool uses are kept by default, and `exclude_tools` names tools whose results are never cleared. A second strategy, `clear_thinking_20251015`, removes the [[extended-thinking|thinking blocks]] of earlier turns.[^4] The documentation presents server-side compaction as the primary strategy for long conversations and context editing as the finer tool for specific cases.[^4]

## Trade-offs

**Lost detail.** A summary keeps what its author thought important. The context-engineering article warns that overly aggressive compaction can lose subtle but critical context whose importance only shows later, and advises tuning the prompt first for recall, so that everything relevant is captured, and then for precision.[^7] In the Claude API, custom `instructions` replace the default summarising prompt entirely.[^2][^3] Some things cannot be carried by a text at all: images, documents and fetched URLs inside the summarised messages are gone.[^2] Facts that must survive are safer outside the conversation, for example in [[agent-memory|agent memory]] files; the documentation suggests combining context editing with the memory tool for this reason.[^4]

**Cache invalidation.** [[prompt-caching|Prompt caching]] reuses an unchanged beginning of the prompt, and both techniques change it. Clearing tool results invalidates cached prefixes, so the documentation offers `clear_at_least`, a minimum that makes each clearing worth its cache write.[^4] After a compaction the summary is new content to be cached; a separate cache breakpoint at the end of the system prompt keeps that part readable from the cache.[^3]

![Bars for three consecutive requests. Before clearing, 18,681 input tokens are read from the cache. The first request that clears reads 3,651 and writes 4,032. The same request again reads 7,683](figure:compaction-cache.svg "Clearing shrinks the prompt, but the part after the change has to be written to the cache again.")

The figure shows a test made for this entry on 23 December 2026 with Claude Haiku 5.5: a cached system prompt, four tool results, and a clearing rule that kept only the newest. The first request with the rule read only the tools and system prompt from the cache and wrote the rest anew; the next one read everything.

**Cost of the summary.** Writing it is an extra model call, billed and rate limited like any other. It appears in `usage.iterations` and not in the top-level `input_tokens` and `output_tokens`, so an application with [[usage-metering|usage metering]] has to add up the iterations.[^2][^3] With threshold compaction the summary is written by the model named in the request; a cheaper one cannot be chosen for it.[^3]

| Technique | Extra model call | What is lost | History kept by the application |
|---|---|---|---|
| Clearing tool results | no | the cleared results | full |
| Compaction | yes | everything the summary omits | block plus later turns |
| [[subagents|Subagents]] | yes, separate contexts | what the reports omit | the main conversation |

## Example

This script applies both techniques to a simulated agent run and checks which facts survive. It runs offline: `requestSummary` is a stub that answers in the documented shape with a fixed text, and size is estimated at four characters per token. It was run with Node.js 22.

```js
// A rough size measure for the illustration (not a tokenizer): four characters per token.
const size = (messages) => Math.ceil(JSON.stringify(messages).length / 4);

// An agent run: the user's request, then six file reads, each a tool call and a long result.
const history = [{ role: "user", content: "Fix the login bug. Constraint: do not change the public API." }];
for (let i = 1; i <= 6; i++) {
  const text = `// file${i}.js\n` + "const x = 1;\n".repeat(300) + (i === 2 ? "const PORT = 5433;\n" : "");
  history.push({ role: "assistant", content: [{ type: "tool_use", id: `t${i}`, name: "read_file", input: { path: `file${i}.js` } }] });
  history.push({ role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: text }] });
}

// 1. Clearing: keep every call, replace all but the newest `keep` results with a placeholder.
function clearToolResults(messages, keep) {
  const ids = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_result").map((b) => b.tool_use_id);
  const old = new Set(ids.slice(0, -keep));
  return messages.map((m) => (Array.isArray(m.content)
    ? { ...m, content: m.content.map((b) => (old.has(b.tool_use_id) ? { ...b, content: "[cleared]" } : b)) }
    : m));
}

// Stand-in for POST /v1/messages with compaction: { type: "summarize" }. It answers in the documented
// shape (one compaction block, stop_reason "compaction"); a real summary is written by the model.
async function requestSummary(messages) {
  const summary = "Task: fix the login bug without changing the public API. Read file1.js to file4.js; no cause found yet.";
  return { role: "assistant", content: [{ type: "compaction", content: summary, signature: "stub" }], stop_reason: "compaction" };
}

// 2. Compaction: summarise all but the last `keep` messages and put the block in their place.
async function compact(messages, keep) {
  const response = await requestSummary(messages.slice(0, -keep));
  if (response.stop_reason !== "compaction") return messages;       // no summary: keep the history
  return [{ role: "assistant", content: response.content }, ...messages.slice(-keep)];
}

const cleared = clearToolResults(history, 2);
const compacted = await compact(history, 4);                         // the last two calls with results
for (const [name, m] of Object.entries({ full: history, cleared, compacted })) {
  const text = JSON.stringify(m);
  console.log(`${name.padEnd(9)} ${String(m.length).padStart(2)} messages  ~${size(m)} tokens  constraint: ${/public API/.test(text)}  port 5433: ${/5433/.test(text)}`);
}
```

Saved as an `.mjs` file and run, it prints:

```text
full      13 messages  ~6637 tokens  constraint: true  port 5433: true
cleared   13 messages  ~2428 tokens  constraint: true  port 5433: false
compacted  5 messages  ~2251 tokens  constraint: true  port 5433: false
```

Both versions are about a third of the original size. The user's constraint survives in both, once because user messages are not touched and once because the summary mentions it. The port number, which stood in one line of the second file, is gone from both: the summary's author did not know that it would matter. After clearing, the agent can still see that it read `file2.js` and can read it again.

The following request asks the real API for a summary. It needs an API key in `ANTHROPIC_API_KEY` and is billed.

```bash
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "anthropic-beta: compact-2026-09-04" \
  -H "content-type: application/json" \
  -d '{
    "model": "claude-haiku-5-5",
    "max_tokens": 16000,
    "compaction": {"type": "summarize"},
    "messages": [
      {"role": "user", "content": "Name the main entities of a recipe app. One line."},
      {"role": "assistant", "content": "Recipe, Ingredient, Step, RecipeIngredient."},
      {"role": "user", "content": "Good. Now suggest field names for Recipe."}
    ]
  }'
```

When it was run for this entry, the response had `stop_reason` `"compaction"`, one `compaction` block, zero in the top-level token counts, and one entry of type `compaction` in `usage.iterations`.

## Common mistakes

- **Compacting too late.** The conversation and the summarising prompt must still fit the window.[^2]
- **Not checking the stop reason.** A summarising call can end without a summary and still return HTTP 200 with empty `content`; the history must then be kept.[^2]
- **Keeping the summarised messages after an on-demand block.** They are sent to the model a second time, without an error.[^2]
- **Showing the summary to end users.** It can include confidential values from the conversation.[^2]
- **Replacing the default prompt without saying what to keep.** Custom instructions replace it completely.[^2]
- **Keeping old thinking after a home-made summary.** On models that check thinking blocks against the conversation that produced them, the thinking in turns kept after such a summary fails the check; the documentation says to remove it or let the API write the summary.[^6] Such a request returned a 400 error in tests with Claude Opus 5.6 and Claude Haiku 5.5, and was accepted once the thinking was removed.

## History

| Date | Event |
|---|---|
| 29 September 2025 | Context editing launches in beta on the Claude API, clearing older tool results and calls.[^8] |
| 28 October 2025 | Clearing of thinking blocks is added.[^8] |
| 24 November 2025 | Client-side compaction is added to the Python and TypeScript SDKs;[^8] it has since been deprecated in the TypeScript and Ruby SDKs and removed from the Python SDK.[^4] |
| 5 February 2026 | Server-side compaction at a threshold launches in beta, on Claude Opus 4.6.[^8] |
| 14 September 2026 | Compaction on demand is added in beta.[^8] |
