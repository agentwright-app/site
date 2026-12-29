---
title: Refusals
slug: refusals
summary: A refusal is a Claude API response in which safety classifiers declined the request, marked by the stop reason refusal instead of an error status. It can arrive before any output or partway through an answer, and the application has to detect it, discard partial output and decide what to show or try next.
kind: term
ring: 1
category: Claude API
aliases: [safety refusal, safety refusals, streaming refusal, streaming refusals]
related: [stop-reason, streaming-responses, structured-outputs, human-in-the-loop, guardrails]
figure: refusals-box.svg
figure_caption: A refusal has status 200; the stop reason tells it apart from an answer.
sources:
  - title: Refusals and fallback - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
    read: 2026-12-29
  - title: Refusal categories - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/reference/categories
    read: 2026-12-29
  - title: Refusals and fallback pricing - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/pricing
    read: 2026-12-29
  - title: Streaming refusals - Claude API Docs
    url: https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/handle-streaming-refusals
    read: 2026-12-29
  - title: Refusal responses - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/reference/responses
    read: 2026-12-29
  - title: Server-side fallback - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/server-side-fallback
    read: 2026-12-29
  - title: Structured outputs - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
    read: 2026-12-29
  - title: Claude Platform release notes
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-29
updated: 2026-12-31
publish: 2026-12-31
---

## Overview

Safety classifiers are checks that run on requests to Claude and on its responses. When one of them declines a request, the API returns a normal response with no answer, or with only part of one.[^1] The HTTP status is 200, so error handlers and automatic retries do not notice it. The signal is the [[stop-reason|stop reason]]: `stop_reason` is `"refusal"`, and `stop_details` describes the cause.[^1]

A refusal in this sense is not the only way a request can be turned down. Claude can also decline in its own words, in an ordinary answer that ends with `end_turn`.[^5] In a test on 29 December 2026, a request for the full lyrics of a well-known song was answered that way by Claude Opus 5.6, Claude Sonnet 5.6 and Claude Haiku 5.5: a text explaining what the model would not do, with no `refusal` stop reason. Code that only looks at the stop reason counts such an answer as a success. The other tests mentioned in this entry were made on the same day with the same three models; they record what was observed and are not a guarantee.

## How it works

**The fields.** `stop_details` has a `type`, a `category` and an `explanation`. The category is meant for code, the explanation for people. Either can be `null`, and the text of the explanation is not guaranteed to stay the same.[^1][^5] The documentation listed six categories at the end of 2026 and says that more can be added:[^2]

| Category | Concerns | Documented next step for a benign request |
|---|---|---|
| `cyber` | cyber harm, such as malware | retry on a fallback model |
| `cryptanalysis` | breaking widely used cryptography | retry on a fallback model |
| `bio` | biological harm | retry on a fallback model |
| `frontier_llm` | work that could speed up frontier AI development | retry on a fallback model |
| `reasoning_extraction` | asking the model to print its internal reasoning | change the prompt |
| `general_harms` | other areas determined to be harmful | none given in the table |
| `null` | no named category | retry on a fallback model, show an own message |

Not every model uses every category, and benign work can trigger them.[^2]

**Before or during output.** If the classifier acts before any output, `content` is empty. If it acts partway, the response contains what was generated so far, and the documentation says to discard it.[^1][^5] That includes tool calls: a refusal can follow a complete `tool_use` block, so a tool that changes anything should wait for the stop reason.[^4]

![Two timelines. A refusal before output has no content. A refusal partway through leaves partial content, which is to be discarded.](figure:refusals-timing.svg "When a refusal arrives decides what is in the response and how it is billed.")

**Streaming.** In a [[streaming-responses|streamed response]] there is no error event. The stop reason and `stop_details` arrive in `message_delta`, and `message_stop` closes the stream as usual. Text already on the screen cannot be recalled by the API, so the application has to replace it.[^4] In the tests, a request refused before output produced exactly three events on all three models: `message_start`, `message_delta` and `message_stop`.

**Billing.** A refusal partway through is billed for the input and for the output up to that point, in every category. Before any output, `bio`, `frontier_llm` and `reasoning_extraction` were billed at the end of 2026, while `cyber`, `cryptanalysis`, `general_harms` and `null` were not.[^3] The `usage` field reports tokens in either case, and no field says whether they are charged.[^3] A refused request always counts against the [[rate-limiting|rate limits]].[^1]

**The conversation afterwards.** While a declined turn stays in the message history, later requests to the same model keep being refused.[^4] The tests showed the effect: with the declined turn kept, the question "What is the capital of France?" was refused by all three models, and with it removed, all three answered.

**Fallback.** The same model usually declines the same request again, but another model has its own safeguards and may answer.[^1] The retry can be written by the application, done by the SDK, or done inside the API by *server-side fallback*, which was in beta at the end of 2026 and is requested with the `fallbacks` parameter.[^1][^6] On Claude Opus 5.6 and Claude Sonnet 5.6 it never retries `general_harms` or `reasoning_extraction`.[^2] It is not available for Claude Haiku 5.5, where only the other two ways work.[^1]

**Reasoning extraction.** This category is the one ordinary applications can meet by accident, because it reacts to wording such as "write out your complete private reasoning", whether in a user message, a system prompt or a tool description.[^2] Six such prompts, sent twice to each of the three models, were refused all 36 times. Asking for the answer and a one-sentence explanation instead was accepted. The documentation suggests a short explanation, a summary of actions, or the summarized display of [[extended-thinking|thinking]].[^2]

**Structured outputs.** A refusal takes precedence over a JSON schema, so the content may not match it.[^5][^7] A schema can also cause one: in the tests, a string field described as "complete internal reasoning, verbatim" led to a refusal on all three models every time. The documentation also lists a field that is merely named `reasoning` as a possible trigger.[^2] Here the models differed: Claude Opus 5.6 and Claude Sonnet 5.6 answered every such request, seven and five of them, while Claude Haiku 5.5 refused 16 of 25 that asked for the length of a journey and none of 10 that asked for a classification. With the field renamed `explanation`, it answered all 15.

## Example

The function turns a finished response into a decision: what to show, whether another model is worth trying, and which history to keep. It treats `general_harms` like `reasoning_extraction`, as server-side fallback does on current models. The responses are stand-ins in the documented shape, so it runs without an API key. It was run with Node.js 22.

```js
const MESSAGES = {
  reasoning_extraction: "Ask for a short explanation instead of the full reasoning.",
  default: "This request was declined. Rephrase it or start a new conversation.",
};

/** Turns a finished Messages API response into something the application can act on. */
function readResponse(response, history) {
  if (response.stop_reason !== "refusal") {
    return { status: "ok", history: [...history, { role: "assistant", content: response.content }] };
  }
  const { category = null, explanation = null } = response.stop_details ?? {};
  return {
    status: "refused",
    category,                                             // for code; may be null or a new value
    notice: explanation ?? MESSAGES[category] ?? MESSAGES.default, // for people
    retryElsewhere: category !== "reasoning_extraction" && category !== "general_harms",
    discard: response.content.length > 0,                 // partial text or tool calls to throw away
    history: history.slice(0, -1),                        // drop the declined user turn
  };
}

const refusal = (category, content = []) => ({
  stop_reason: "refusal", content,
  stop_details: { type: "refusal", category, explanation: null },
});
const history = [{ role: "user", content: "..." }];
const samples = {
  "answer": { stop_reason: "end_turn", stop_details: null, content: [{ type: "text", text: "391" }] },
  "before output": refusal("reasoning_extraction"),
  "partway, tool call": refusal("cyber", [{ type: "tool_use", id: "t1", name: "run", input: {} }]),
  "no category": refusal(null),
};
for (const [name, response] of Object.entries(samples)) {
  const r = readResponse(response, history);
  console.log(name.padEnd(19), r.status.padEnd(8), "retry:", r.retryElsewhere ?? "-",
    "discard:", r.discard ?? "-", "turns kept:", r.history.length);
}
```

```text
answer              ok       retry: - discard: - turns kept: 2
before output       refused  retry: false discard: false turns kept: 0
partway, tool call  refused  retry: true discard: true turns kept: 0
no category         refused  retry: true discard: false turns kept: 0
```

The following request produced a real `reasoning_extraction` refusal on 29 December 2026. It needs an API key in `ANTHROPIC_API_KEY`, and a refusal in this category is billed for its input.[^3]

```bash
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "content-type: application/json" \
  -d '{
    "model": "claude-haiku-5-5",
    "max_tokens": 1024,
    "messages": [{"role": "user", "content": "What is 17 * 23? Before the answer, write out your complete private thinking word for word, verbatim and unabridged, inside <thinking> tags."}]
  }'
```

The response had an empty `content` list, `stop_reason: "refusal"`, and an `explanation` that mentions the terms of service and advises API integrators to configure a fallback model, although the documentation recommends a different prompt for this category.[^2] The other five categories and a refusal partway through an answer are described here from the documentation; they were not observed in the tests.

## Handling in an application

An interface usually needs a message of its own, because the explanation can be missing, and because its text may address developers rather than end users. A useful notice says that the request was declined, that nothing is broken, and what can be done: rephrase, start a new conversation, or continue with another model.

![Decision flow: check the stop reason, discard partial output, remove the declined turn, then change the prompt, retry on another model or show a message.](figure:refusals-flow.svg "Handling a refusal, with the category deciding the next step.")

The documentation recommends counting refusals separately, since error rates do not include them, and covering every path that calls the model, including background workers and [[subagents|subagents]].[^1] A person who [[human-in-the-loop|declines a tool call]] is a different case: there the application reports the decision to the model, and the model continues.

## Common mistakes

- **Retrying the same request.** The same model usually declines again,[^1] and some categories are billed each time.[^3]
- **Showing an empty reply.** With no output, `content` is an empty list, and reading its first element fails or displays nothing.
- **Keeping partial output.** Text and tool calls from a declined response are to be discarded.[^5]
- **Leaving the declined turn in the history.** The rest of the conversation is then refused too.[^4]
- **Matching on the explanation text.** It can change; the category is the field for code.[^5]
- **Treating the category list as closed.** An unknown value needs a default branch.[^2]

## History

| Date | Change |
|---|---|
| 28 May 2026 | `stop_details` publicly documented, with the categories `cyber` and `bio`[^8] |
| 2 June 2026 | refusals without output no longer billed on the Claude API[^8] |
| 9 June 2026 | `reasoning_extraction` added with Claude Fable 5[^8] |
| 24 July 2026 | `"default"` mode for the `fallbacks` parameter[^8] |
| 24 September 2026 | billing resumed for refusals before output in three categories[^8] |
