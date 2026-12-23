---
title: "Answer in the user's language: a multilingual Claude agent with one cached prompt"
description: "How to make a Claude agent answer in each user's language without a prompt per language: one static rule in the system prompt, the language hint in the message instead of the prompt, tools and data that stay in English, UI strings outside the model, and evals in more than one language."
date: 2027-01-03
slug: agent-reply-in-user-language
tags: [ai, llm, typescript, i18n]
---

<p class="lede">Your first users outside your home country write in their own language, and the agent answers in English. The quick fix is a system prompt per language, or the user's locale pasted into the prompt. Both work, and both split your prompt cache into one copy per language. This post keeps one prompt for everyone and still answers each user in theirs.</p>

## Claude already follows the user's language, mostly

Claude models answer in the language the user writes in, without being told. The trouble is the edges:

- A short message ("ok", "thanks", a pasted error message) has no clear language.
- Tool results in English pull the answer toward English.
- A system prompt written in English, with English examples, does the same.
- A user writes in one language but wants the answer in another.

So the goal is not to teach the model a language. It is to make the choice explicit at those edges, without changing the cached part of the request.

## One static rule in the system prompt

Add a single rule to the system prompt and keep it identical for every request:

```text
Language: answer in the language of the user's latest message. If that message is too short to tell
(a word, a number, code or an error message), use the language of their earlier messages. If a
<preferred_language> tag is present, use that language. Tool results may be in English; translate
what you quote from them.
```

The rule never names a specific language, so it is the same bytes for everyone and the [cached prefix](/blog/prompt-caching-claude-agent-loop/) stays shared. Putting the user's locale into the system prompt would give you one cache entry per language, each written at the higher cache-write price before it starts saving anything.

## The language hint goes in the message

When you do know the user's preference (they chose it in settings), send it where per-user data belongs: in the user turn, after the cached prefix.

```ts
function userTurn(text: string, preferred?: string): Anthropic.MessageParam {
  const hint = preferred ? `<preferred_language>${preferred}</preferred_language>\n` : "";
  return { role: "user", content: hint + text };
}
```

Use the language name, not only a code: "Korean" or "Brazilian Portuguese" is clearer to the model than `ko` or `pt-BR`. Add the hint to every user message, not just the first, so it survives [compaction of long conversations](/blog/long-agent-conversations-compaction-context-editing/).

Where does `preferred` come from? In order: an explicit setting, then the language of the browser (`Accept-Language`), then nothing, and the rule in the system prompt takes over. Do not guess from the user's country; many people in a country do not write its main language.

## Keep tools and data in English

Tool names, tool descriptions and the JSON your tools return stay in one language, usually English:

- Tool definitions are part of the cached prefix. Translated descriptions would split it again.
- Your search index, database values and error codes are in one language anyway.
- The model translates fine; it is better at mapping a Korean question to an English search query than you are at keeping five translations of a tool description in sync.

For search tools, tell the model in the description: "Queries must be in English; translate the user's question first." Without that line, a search over English documents gets queries in the user's language and finds nothing.

## UI strings do not go through the model

Buttons, error banners, plan limits and emails are your text, not the model's. Translate them with your normal i18n files. Do not ask the model to produce "You have reached your monthly limit" in Japanese on every request: it costs tokens, it varies between requests, and it can be wrong in exactly the place where you need it precise.

The same goes for messages the agent shows but did not write, like a [plan-cap notice](/blog/per-user-spend-limits-in-dollars/) or a [refusal message](/blog/handle-claude-stop-reasons-agent/). Map the code to a translated string in the UI.

## Generated titles and summaries

Short generated texts follow the same rule. If a cheap model writes [conversation titles](/blog/conversation-titles-summaries-haiku/), tell it to write the title in the language of the conversation, and pass the same `preferred_language` hint. Otherwise a German conversation gets an English title in the sidebar, which looks like a bug.

## Tokens per language

The same sentence costs a different number of tokens in different languages. Languages that use non-Latin scripts often need more tokens for the same meaning than English does. That matters in two places:

- **Plan caps.** A cap in tokens is effectively smaller for some languages. A cap in dollars has the same problem. If your users are spread across languages, look at average tokens per request by language before you set limits.
- **Context length.** Long conversations reach your compaction threshold sooner.

Measure it on your own data with the token counting endpoint, which is free: take ten typical user messages, translate them, and count each version on the model you use.

## Test in more than one language

Add a few eval cases per language you support, with checks you can run without a judge:

```ts
{ name: "ko: short follow-up stays Korean",
  messages: [ko("환불은 어떻게 하나요?"), assistantKo, user("ok")],
  check: (answer) => /[\uac00-\ud7a3]/.test(answer) },
{ name: "preferred language wins over message language",
  messages: [userTurn("What does this error mean? ECONNRESET", "Spanish")],
  check: (answer) => detectLanguage(answer) === "es" },
```

The short-message and pasted-error cases are the ones that fail first, so test those, not only long questions. A thumbs-down rate per language from [user feedback](/blog/thumbs-feedback-agent-answers-evals/) tells you where to add the next cases.

## Summary

- Claude follows the user's language; make the edge cases explicit.
- One static language rule in the system prompt keeps a single shared cache.
- Put a known preference in the user turn as a tag, on every message.
- Keep tool definitions, tool data and search queries in English.
- Translate UI strings and fixed notices yourself, not through the model.
- Check tokens per language before you set caps, and add evals per language.

<!-- site-only -->

*Agentwright Starter keeps its system prompt in `lib/agent/system-prompt.ts` identical for every request, one of the rules in its `AGENTS.md`, so the cached prefix is shared. It ships without language settings or translated UI strings; the hint and the rule in this post are what you would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
