---
title: "Screening user input in an AI product: abuse, oversized requests and content you do not want"
description: "What to check in your own code before a user's message reaches Claude: size limits, file types, repeated and automated requests, content that breaks your terms, and how a small classifier call fits in. Plus what to do when a request is refused, so honest users are not punished."
date: 2027-01-24
slug: screen-user-input-before-claude
tags: [ai, security, saas, llm]
---

<p class="lede">Claude has its own safety training and will decline clearly harmful requests. That does not make input screening unnecessary for your product. You still pay for every request, your terms may forbid uses that are perfectly legal, and some inputs are a problem because of their size, not their content. This post covers the checks that belong in your own code, in the order they should run: cheapest first.</p>

## Why screen at all

Three reasons, none of them about replacing the model's safety:

- **Cost.** A 400-page paste, a script sending a thousand requests, a file the model cannot use. Each costs money before anything useful happens.
- **Your terms.** A coding assistant may not want to be a general essay writer; a children's education product has stricter rules than a developer tool. Those are your decisions.
- **A clear answer.** A specific "files over 20 MB are not supported" beats a confusing model error halfway through a run.

## 1. Size and shape (free)

Check before anything else:

```ts
const MAX_MESSAGE_CHARS = 20_000;
const MAX_FILES = 5;
if (message.length > MAX_MESSAGE_CHARS) return refuse("MESSAGE_TOO_LONG", `Messages are limited to ${MAX_MESSAGE_CHARS.toLocaleString()} characters. Attach long text as a file instead.`);
if (files.length > MAX_FILES) return refuse("TOO_MANY_FILES", `Up to ${MAX_FILES} files per message.`);
```

Validate files by their content, not their extension or the browser's MIME type: check the first bytes for PDF, PNG and JPEG signatures, and reject anything else your product does not support. For limits that depend on tokens rather than characters, [count tokens first](/blog/count-tokens-before-sending-claude/); the endpoint is free.

Set the limits per plan. A paid plan can allow larger inputs, and the limit becomes a reason to upgrade instead of a wall.

## 2. Rate and repetition (cheap)

[Rate limits per user](/blog/rate-limit-llm-endpoints-postgres/) catch bursts. Two more patterns are worth a check:

- **The same message, many times.** Hash the normalized message and count repeats per user in the last hour. A human rarely sends the identical text ten times; a script does.
- **Many accounts, one source.** New accounts from the same network or device fingerprint sending similar first messages. That belongs with your [free-tier abuse](/blog/free-tier-abuse-ai-saas/) checks.

## 3. Your own rules (cheap, sometimes a small model call)

For rules about what the product is for, a keyword list is usually too blunt. A short classifier call to a small model works well and costs a fraction of a cent:

```ts
const verdict = await client.messages.create({
  model: "claude-haiku-5-5",
  max_tokens: 50,
  system: SCREEN_PROMPT, // static: your product's allowed and disallowed uses, with examples
  messages: [{ role: "user", content: `<message>${message.slice(0, 4000)}</message>` }],
  output_config: { format: { type: "json_schema", schema: VERDICT_SCHEMA } },
});
```

Keep the screening prompt static so it caches, use [structured output](/blog/structured-outputs-claude-typescript/) for a parseable verdict (`allow`, `off_topic`, `disallowed` with a reason), and run it in parallel with loading the conversation so it adds little latency. Meter it like any model call; it is part of the request's cost.

Use it only where you have rules the main model would not apply on its own. If your product has no such rules, skip this step: the main model's own judgment plus your terms is enough.

## 4. The model itself

The main model still declines harmful requests, and Claude reports that through the `refusal` stop reason. Handle it as a normal outcome, not an error: show a clear message and record it, as in [handling stop reasons](/blog/handle-claude-stop-reasons-agent/).

## Refusing well

How you refuse matters as much as what:

- **Specific messages.** "Messages are limited to 20,000 characters" is actionable. "Your request could not be processed" is not.
- **No charge for refused requests.** A request stopped by your own checks before the model call costs the user nothing against their plan.
- **Log refusals with a code**, not the full text, unless your privacy policy allows keeping it. Review counts by code weekly: a spike in `off_topic` may mean your marketing promises something the product does not do.
- **A way to object.** A short "think this is a mistake? tell us" link. Misclassification happens, and honest users who hit it once should not leave.
- **Escalating consequences only for repeat abuse.** One refusal is not a ban. Many disallowed requests in a short time can lead to a review, by a person.

## What not to do

- Do not put long lists of forbidden topics into the main system prompt. It makes the model refuse more often, including things that were fine, and changes the tone of every answer.
- Do not silently drop requests. Users who get no answer retry, which costs you more.
- Do not screen tool results with the same rules as user input; they need [prompt injection defenses](/blog/prompt-injection-defenses-agent-tools/), which is a different problem.

## Summary

- Screen for cost, your terms and clear answers, not to replace the model's safety.
- Cheapest first: size and file checks, then rate and repetition, then a small classifier where you have rules.
- Keep the screening prompt static, use structured output and meter the call.
- Treat the model's `refusal` stop reason as a normal outcome.
- Refuse specifically, do not charge for refused requests, log codes, offer a way to object.

<!-- site-only -->

*Agentwright Starter validates the request body with zod and applies a per-plan rate limit before any model call (`app/api/agent/route.ts`, `lib/ratelimit/index.ts`), and turns the `refusal` stop reason into a clear error (`AgentRefusedError` in `lib/agent/loop.ts`). Size limits per plan and a screening call are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
