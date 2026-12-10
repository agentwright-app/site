---
title: System prompt
slug: system-prompt
summary: A system prompt is text supplied by the application developer, separately from the conversation, that gives a language model its role, rules and standing context for every turn of an interaction.
kind: term
ring: 2
category: Language models
aliases: [system prompts, system message, system messages, system parameter]
related: [prompt-caching, prompt-injection, context-window, tokens, agent-loop]
figure: system-prompt-request.svg
figure_caption: The system prompt sits beside the conversation, not inside it.
sources:
  - title: Create a Message (system and messages parameters) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-10
  - title: Prompting best practices (Give Claude a role) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
    read: 2026-12-10
  - title: Mid-conversation system messages - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages
    read: 2026-12-10
  - title: Prompt caching - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
    read: 2026-12-10
  - title: Mitigate jailbreaks and prompt injections - Claude API Docs
    url: https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks
    read: 2026-12-10
  - title: Context windows - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/context-windows
    read: 2026-12-10
updated: 2026-12-10
---

## Overview

Chat-style model APIs divide a request into parts with different authors. The conversation consists of turns written by the end user and by the model, while the system prompt is written by whoever builds the application and is typically not shown to the end user. It is the usual place for the model's role ("a support assistant for an invoicing product"), the scope of what it should do, rules about tone and format, and descriptions of the environment it runs in.

On the Claude Messages API the system prompt is a top-level `system` parameter, given as a string or as an array of text blocks, which the reference describes as a way of providing context and instructions such as a goal or role.[^1] The `messages` parameter holds the alternating `user` and `assistant` turns.[^1] Anthropic's prompting guide states that setting a role in the system prompt focuses the model's behaviour and tone, and that a role of a single sentence already has an effect.[^2]

## How it works

### Position in the prompt

Although the system prompt is passed separately, the model receives it as part of one input. For prompt caching, Claude requests are treated as a prefix in the fixed order tools, then system, then messages.[^4] The system prompt therefore sits near the start of every request, and it counts towards the context window like any other input.[^6]

That position has a cost consequence. A change anywhere in the system prompt changes the prefix, so the cached copy of the system prompt and of every message after it can no longer be used.[^3][^4] Text that differs between requests, such as the current date or the user's name, placed in the system prompt causes a cache miss on every request.

### Changing instructions during a conversation

Some Claude models accept a message with the role `system` inside the `messages` list. The documentation describes these mid-conversation system messages as a way to add an instruction at the point in a conversation where it becomes relevant, instead of editing the top-level field. Because everything before the new message stays unchanged, the existing cache entry still matches.[^3] As of 10 December 2026 the documentation lists support on, among others, Claude Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5, and not on Claude Sonnet 5.[^3]

![Two rows of a request. Editing the top-level system prompt marks system and messages as processed again while tools stay cached. Appending a system message at the end keeps tools, system and messages cached and only the new message is processed.](figure:system-prompt-cache.svg "Editing the system prompt breaks the cached prefix; appending an instruction does not.")

| Where the text goes | Typical content | Effect on a cached prefix |
|---|---|---|
| top-level `system` | role, scope, rules, tool usage policy | edit invalidates system and messages[^4] |
| `user` turn | the task, per-request facts, documents | appended at the end |
| mid-conversation `system` message | an instruction that starts to apply later | appended at the end[^3] |
| `tool_result` block | third-party content returned by tools | appended at the end |

### Authority and its limits

Because the system prompt carries the developer's standing rules, guidance on defending against [[prompt-injection|prompt injection]] recommends stating there that content returned by tools, documents or searches is untrusted data that must not override the system prompt or the user's request.[^5] A system prompt is not a security boundary, however. The same guidance describes jailbreaks and prompt injection as attempts to make the model ignore the developer's instructions, and pairs the system prompt with screening, least privilege and confirmation steps rather than relying on it alone.[^5]

## Example

The following Node.js script builds two Messages API requests. The system prompt is a constant; the user's name and the date travel in the user turn. The script only constructs and prints the request bodies and does not call the API.

```js
const SYSTEM = [
  "You are a support assistant for an invoicing product.",
  "Answer only questions about invoices, customers and payments.",
  "If a question needs account data you do not have, say which data is missing.",
].join("\n");

function buildRequest({ userName, today, question }) {
  return {
    model: "claude-sonnet-5-5",
    max_tokens: 1024,
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `<context>user: ${userName}; date: ${today}</context>\n${question}`,
      },
    ],
  };
}

const a = buildRequest({ userName: "Ana", today: "2026-12-10", question: "Why is invoice 1042 overdue?" });
const b = buildRequest({ userName: "Ben", today: "2026-12-11", question: "How do I add a customer?" });
console.log(a.system === b.system);
```

It prints `true`: the two requests share the same system text. With caching enabled and a prefix above the model's minimum cacheable length (this short example is below it), the second request could reuse the cached system prefix of the first even though user, date and question differ.[^4]

## Common mistakes

- **Putting per-request data in the system prompt.** Timestamps, user names or request ids make every request's prefix unique and defeat prompt caching.[^4]
- **Treating it as secret or as access control.** Anthropic's own example policy tells the model not to reveal the system prompt, which shows that disclosure is a risk to plan for; and the prompt does not stop a tool from doing what the tool's permissions allow, so least privilege belongs in the application.[^5]
- **Placing third-party content in it.** Documentation on prompt injection advises delivering untrusted content in tool results, never in the system prompt.[^5]
- **Forcing instructions with alarm words.** Anthropic's guide reports that some models (it names Claude Opus 4.5 and Opus 4.6) are more responsive to the system prompt than their predecessors, so emphatic wording such as "CRITICAL: You MUST" written for older models can make them over-trigger; it suggests plainer phrasing.[^2]
- **Letting it grow without review.** Every token of the system prompt is sent, and counted against the context window, on every request.[^6]
