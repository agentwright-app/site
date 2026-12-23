---
title: Agent memory
slug: agent-memory
summary: Agent memory is the information an AI agent keeps outside a single model request and brings back later, such as notes, preferences or task progress. The model itself does not remember; the agent's code stores and reloads it.
kind: term
ring: 2
category: Agent architecture
aliases: [long-term memory, memory tool, persistent memory, agentic memory, memory_20250818]
related: [context-window, agent-loop, tool-use, subagents, prompt-injection, large-language-model]
figure: agent-memory-tiers.svg
figure_caption: What fits in the context window is used now; the rest waits in storage the application controls.
sources:
  - title: Memory tool - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool
    read: 2026-12-22
  - title: Effective context engineering for AI agents - Anthropic (29 September 2025)
    url: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
    read: 2026-12-22
  - title: Cognitive Architectures for Language Agents (Sumers and others, arXiv:2309.02427; TMLR, February 2024)
    url: https://arxiv.org/abs/2309.02427
    read: 2026-12-22
  - title: "MemGPT: Towards LLMs as Operating Systems (Packer and others, arXiv:2310.08560, 2023)"
    url: https://arxiv.org/abs/2310.08560
    read: 2026-12-22
  - title: How Claude remembers your project - Claude Code Docs
    url: https://code.claude.com/docs/en/memory
    read: 2026-12-22
  - title: Context windows - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/context-windows
    read: 2026-12-22
  - title: How we built our multi-agent research system - Anthropic (13 June 2025)
    url: https://www.anthropic.com/engineering/multi-agent-research-system
    read: 2026-12-22
  - title: Claude Developer Platform release notes - Claude API Docs
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-22
updated: 2026-12-28
publish: 2026-12-28
---

## Overview

A language model keeps nothing between requests. Anthropic's documentation describes the context window as the model's "working memory", different from the corpus it was trained on: it holds the text of one request and the response being generated.[^6] Anything an agent should know later, a user's preferences, the plan of a long task, what was tried yesterday, has to be stored somewhere else by the program around the model and put back into a later request.

Anthropic's engineering article on context engineering calls the practice *structured note-taking* or *agentic memory*: the agent regularly writes notes that are persisted outside the context window and pulled back into it later.[^2] The same article names it as one of three techniques for long tasks, next to compaction (summarising a conversation near the window's limit and starting a new window with the summary) and multi-agent architectures.[^2]

## How it works

### Kinds of memory

The CoALA framework (Sumers and others, 2023) borrows terms from cognitive science to sort what an agent keeps:[^3]

| Kind | Holds | Typical form in an agent |
|---|---|---|
| Working memory | what is active in the current decision cycle: inputs, goals, intermediate results | the prompt assembled for the next model call |
| Episodic memory | experience from earlier cycles | event histories, past trajectories, input–output pairs |
| Semantic memory | knowledge about the world and the agent itself | documents or a knowledge base read by retrieval, and notes the agent writes |
| Procedural memory | how to act: the model's weights and the agent's code | the agent's code, prompts and tool implementations |

In CoALA, working memory is a data structure that persists across model calls, from which each call's input is synthesised.[^3] The long-term kinds are reached through retrieval into working memory and can be written to as a form of learning.[^3]

![Two sessions and the storage between them. Session 1 holds the system prompt, the conversation and a note, which is written to storage before its context is discarded. Session 2 starts with the system prompt and a new request, and the note is read back from storage into it](figure:agent-memory-loop.svg "Memory is a write to storage now and a read into the context later.")

### Paging in and out

MemGPT (Packer and others, October 2023) framed the problem like an operating system's virtual memory: data is moved between a fast, small tier (the context window) and a slow, large one, giving the appearance of a larger memory, with interrupts used to manage control flow between the system and the user.[^4] The paper evaluated it on documents far larger than the context window and on multi-session chat.[^4]

Anthropic's article describes a similar idea as "just in time" context: rather than pre-processing all relevant data up front, an agent keeps lightweight identifiers such as file paths, stored queries and links, and loads the data into context with tools when it needs it, maintaining only what is necessary in working memory and using note-taking for longer persistence.[^2]

### The Claude memory tool

The Claude API has a client-side tool for this, declared as `{"type": "memory_20250818", "name": "memory"}`. Claude asks for file operations under a `/memories` directory, and the application performs them on storage it controls, a per-user directory or keys in a database, returning the result in a `tool_result` block.[^1] The commands are `view`, `create`, `str_replace`, `insert`, `delete` and `rename`, each with documented return strings that an implementation may change.[^1] When the tool is present, the API adds an instruction to the system prompt telling Claude to view its memory directory before doing anything else and to record progress, because "your context window might be reset at any moment".[^1]

![Sequence. 1: the user asks for help with a ticket. 2: Claude calls the memory tool with view on /memories. 3: the application reads its storage and returns the directory listing. 4: Claude calls view on one file. 5: the application returns the file with line numbers. 6: Claude answers using the stored guidelines](figure:agent-memory-sequence.svg "The model only asks; the application reads and writes the storage.")

The documentation pairs memory with the two ways of shrinking a context: context editing, which clears specific tool results before the prompt reaches the model, and compaction, which summarises the conversation on the server when it nears the window's limit. Compaction keeps the active context small, and memory preserves what must survive the summary.[^1] For software projects spanning several sessions, it describes a deliberate layout: a first session sets up a progress log and a feature checklist, each later session starts by reading them, and each ends by updating the log.[^1]

### Other forms

- **Instruction files.** Claude Code starts every session with a fresh context window and carries knowledge across sessions in two ways: CLAUDE.md files, instructions written by people and loaded into every session, and auto memory, notes Claude writes itself from corrections and preferences, of which the first 200 lines or 25 KB of `MEMORY.md` are loaded.[^5] The documentation stresses that both are context, not enforced configuration.[^5]
- **Shared notes between agents.** Anthropic's multi-agent research system has its lead agent save its plan to memory, because a context window over 200,000 tokens would be truncated, and lets agents near the limit hand work to fresh [[subagents]] with clean contexts while keeping continuity through stored context.[^7]

## Risks

Memory turns one conversation's content into every later conversation's input. The memory tool's documentation lists the safeguards the application is responsible for: keeping sensitive information out of memory files (Claude usually refuses to write it, but validation gives stronger guarantees), capping file sizes, deleting files that have not been accessed for a long time, and validating every path so that a request such as `/memories/../../secrets.env` cannot reach files outside the memory directory.[^1] Text stored from an untrusted source, such as a web page or an email, comes back later with the authority of the agent's own notes, which makes memory a channel for [[prompt-injection|prompt injection]] as well.

## Example

The following script implements the storage side of the memory tool for three of its commands, with one store per user and the path check the documentation requires. It runs offline: the tool calls are written in the documented input shape instead of coming from a model.[^1] It was run with Node.js 22.

```js
import { posix } from "node:path";

// Storage the application controls: one map of files per user (a database table in production).
const stores = new Map();

function safePath(raw) {
  if (typeof raw !== "string" || /%2e|%2f|\\/i.test(raw)) return null;   // encoded or Windows-style traversal
  const p = posix.normalize(raw);
  return p === "/memories" || p.startsWith("/memories/") ? p : null;    // stays under the memory root
}

function numbered(text) {
  return text.split("\n").map((line, i) => `${String(i + 1).padStart(6)}\t${line}`).join("\n");
}

// Runs one memory tool call from Claude and returns the text for the tool_result block.
function runMemoryTool(userId, input) {
  const files = stores.get(userId) ?? stores.set(userId, new Map()).get(userId);
  const path = safePath(input.path);
  if (!path) return { content: `Error: The path ${input.path} is outside /memories`, is_error: true };
  switch (input.command) {
    case "view":
      if (path === "/memories")
        return { content: [`Here're the files and directories up to 2 levels deep in /memories, excluding hidden items and node_modules:`, ...[...files].map(([p, t]) => `${t.length}\t${p}`)].join("\n") };
      if (!files.has(path)) return { content: `The path ${path} does not exist. Please provide a valid path.`, is_error: true };
      return { content: `Here's the content of ${path} with line numbers:\n${numbered(files.get(path))}` };
    case "create":
      if (files.has(path)) return { content: `Error: File ${path} already exists`, is_error: true };
      files.set(path, input.file_text);
      return { content: `File created successfully at: ${path}` };
    case "str_replace": {
      const text = files.get(path);
      if (text === undefined) return { content: `Error: The path ${path} does not exist. Please provide a valid path.`, is_error: true };
      if (!text.includes(input.old_str)) return { content: `No replacement was performed, old_str \`${input.old_str}\` did not appear verbatim in ${path}.`, is_error: true };
      if (text.split(input.old_str).length > 2) return { content: `No replacement was performed. Multiple occurrences of old_str \`${input.old_str}\`. Please ensure it is unique`, is_error: true };
      files.set(path, text.replace(input.old_str, input.new_str ?? ""));
      return { content: "The memory file has been edited." };
    }
    default:
      return { content: `Error: unsupported command ${input.command}`, is_error: true };
  }
}

// Session 1: Claude records what it learned (inputs written in the documented shape).
console.log(runMemoryTool("user_42", { command: "view", path: "/memories" }).content);
console.log(runMemoryTool("user_42", { command: "create", path: "/memories/prefs.md", file_text: "- invoices in EUR\n- reply in German" }).content);
console.log(runMemoryTool("user_42", { command: "str_replace", path: "/memories/prefs.md", old_str: "German", new_str: "English" }).content);

// Session 2: a fresh context window. The notes come back only through the tool.
console.log(runMemoryTool("user_42", { command: "view", path: "/memories/prefs.md" }).content);
console.log(runMemoryTool("user_7", { command: "view", path: "/memories/prefs.md" }).content);
console.log(runMemoryTool("user_42", { command: "view", path: "/memories/../../app/.env" }));
```

Saved as an `.mjs` file and run, it prints:

```text
Here're the files and directories up to 2 levels deep in /memories, excluding hidden items and node_modules:
File created successfully at: /memories/prefs.md
The memory file has been edited.
Here's the content of /memories/prefs.md with line numbers:
     1	- invoices in EUR
     2	- reply in English
The path /memories/prefs.md does not exist. Please provide a valid path.
{
  content: 'Error: The path /memories/../../app/.env is outside /memories',
  is_error: true
}
```

The documentation notes that the first view of an empty store is not an error; this implementation returns the header alone, where the SDK's reference implementation also lists the empty directory.[^1] The second user has no such file, because stores are separate per user, and the traversal attempt is refused before any storage is touched. Some strings are shortened: the documented success message of `str_replace` is followed by a snippet of the edited file, and the documented error for a repeated `old_str` also lists the line numbers.[^1] Human-readable directory sizes, `view_range`, `insert`, `delete` and `rename` are left out for brevity.

## Common mistakes

- **Expecting the model to remember.** Without a stored note and a later read, nothing carries over.[^6]
- **Loading all memory into every request.** It fills the window; read notes when they are needed.[^2]
- **One store for all users.** The storage is the application's, and so is its separation by user.[^1]
- **Unchecked paths.** Every path in every command has to be validated.[^1]
- **Never forgetting.** Old files should expire and file sizes should be capped.[^1]
- **Treating instruction files as rules.** They steer the model; they do not enforce anything.[^5]

## History

| Date | Event |
|---|---|
| September 2023 | CoALA, published in TMLR in February 2024, sorts agent memory into working, episodic, semantic and procedural memory.[^3] |
| October 2023 | MemGPT proposes virtual context management between memory tiers.[^4] |
| 29 September 2025 | Anthropic launches the memory tool in beta[^8] and publishes its article on context engineering.[^2] |
| 17 February 2026 | The memory tool no longer needs a beta header.[^8] |
