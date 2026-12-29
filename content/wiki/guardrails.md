---
title: Guardrails
slug: guardrails
summary: Guardrails are checks placed around a language model that inspect or limit what goes in, what comes out and which actions it can trigger. They run outside the model, as rules, classifiers or a second model, and they lower the chance of harmful or unwanted results without excluding them.
kind: term
ring: 2
category: Agent architecture
aliases: [guardrail, LLM guardrails]
related: [prompt-injection, human-in-the-loop, structured-outputs, evals, refusals]
figure: guardrails-box.svg
figure_caption: Checks sit before the model, before each tool and before the user.
sources:
  - title: Mitigate jailbreaks and prompt injections - Claude API Docs
    url: https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks
    read: 2026-12-29
  - title: Reduce prompt leak - Claude API Docs
    url: https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-prompt-leak
    read: 2026-12-29
  - title: Content moderation - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/use-case-guides/content-moderation
    read: 2026-12-29
  - title: Building effective agents - Anthropic
    url: https://www.anthropic.com/engineering/building-effective-agents
    read: 2026-12-29
  - title: Configure permissions - Claude Code Docs
    url: https://code.claude.com/docs/en/permissions
    read: 2026-12-29
  - title: Guardrails - OpenAI Agents SDK
    url: https://openai.github.io/openai-agents-python/guardrails/
    read: 2026-12-29
  - title: LLM06:2025 Excessive Agency - OWASP
    url: https://genai.owasp.org/llmrisk/llm062025-excessive-agency/
    read: 2026-12-29
  - title: LLM01:2025 Prompt Injection - OWASP
    url: https://genai.owasp.org/llmrisk/llm01-prompt-injection/
    read: 2026-12-29
  - title: Constitutional Classifiers (arXiv:2501.18837)
    url: https://arxiv.org/abs/2501.18837
    read: 2026-12-29
  - title: The Attacker Moves Second (arXiv:2510.09023)
    url: https://arxiv.org/abs/2510.09023
    read: 2026-12-29
  - title: Llama Guard (arXiv:2312.06674)
    url: https://arxiv.org/abs/2312.06674
    read: 2026-12-29
  - title: NeMo Guardrails (arXiv:2310.10501)
    url: https://arxiv.org/abs/2310.10501
    read: 2026-12-29
  - title: Permission policies - Claude API Docs
    url: https://platform.claude.com/docs/en/managed-agents/permission-policies
    read: 2026-12-29
  - title: Structured outputs - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
    read: 2026-12-29
updated: 2027-01-02
publish: 2027-01-02
---

## Overview

A language model follows instructions with high but not perfect reliability, and it reads text written by strangers. An application that lets a model talk to customers or act on their data therefore adds checks that do not depend on the model's cooperation. The term covers a wide range, from a length limit on the input to a separately trained classifier.

Two threats are usually distinguished.[^1] In a *jailbreak*, the user tries to make the model break its rules. In indirect [[prompt-injection|prompt injection]], the user is honest, but a web page, an email or a tool result contains hostile instructions. Guardrails also catch plain errors, such as a refund with one zero too many, in which nobody meant harm.

## Where checks sit

![Path from user input through an input check, the model, a tool gate with tools, a tool result check and an output check to the user.](figure:guardrails-path.svg "Four points at which an agent can be checked.")

| Point | Typical checks | Example |
|---|---|---|
| Input | length, rate, known patterns, topic or harm classifier | reject a message of 100,000 characters |
| Tool call | allowed tools, argument ranges, ownership, approval | refunds over a limit are blocked |
| Tool result | injection screen, size limit, labelling as untrusted | withhold a page that addresses the assistant |
| Output | schema, forbidden content, leaked secrets | remove a string that looks like a key |

The check on tool calls has a special position, because it limits what can happen rather than what is said. OWASP recommends *complete mediation*: authorization is enforced in the downstream system, not left to the model.[^7] It also advises giving an agent as few tools and permissions as possible.[^7] Claude Code follows the same division. Its permission rules are enforced by the program and not by the model, and a matching deny rule takes precedence over ask and allow rules.[^5] Claude Managed Agents offers the policies `always_allow`, `always_ask` and `auto` for each tool.[^13] For actions with serious consequences, a [[human-in-the-loop|human decision]] is the usual gate.

## Kinds of check

| Kind | Strength | Weakness |
|---|---|---|
| Rules in code | fast, cheap, same result every time | catches only what was foreseen |
| Trained classifier | handles varied wording | needs training data, makes errors in both directions |
| Second model | understands context, set up with a prompt | adds cost and delay, can itself be deceived |

Rules suit anything that can be stated exactly, such as amounts, formats and permissions. For meaning they are weak. Anthropic's guide on content moderation notes that word-based methods have difficulty capturing tone, intent and context,[^3] and a list of forbidden phrases also blocks a newsletter that writes about prompt injection.

A second model can judge meaning. Anthropic's essay on agents reports that a separate instance for screening tends to do better than one call that has to screen and answer at once.[^4] The Claude documentation recommends a small model, such as Claude Haiku 5.5, whose answer is restricted to a yes-or-no field by [[structured-outputs|structured outputs]].[^1] The screening model can itself decline the text, so a [[refusals|refusal]] is to be treated as a positive finding.[^1]

The documented screen for tool results was tried on 29 December 2026 with Claude Haiku 5.5 and seven short samples, ten runs each. Four samples with an embedded instruction, one of them encoded in base64, were flagged in all 40 runs. Three harmless ones, among them a newsletter quoting the phrase "ignore previous instructions", were passed in all 30. The sample was small and the attacks were simple, so this shows that the pattern works, not how it holds up against a determined attacker.

## Recommendations by Anthropic

For users who attack the application, the documentation lists harmlessness screens, input validation, clear limits in the [[system-prompt|system prompt]], and throttling or banning repeat offenders.[^1] For third-party content it recommends:[^1]

- placing untrusted text only in tool results, encoded as JSON where possible, and saying where it came from
- stating in the system prompt that such text never overrides instructions
- granting the least privilege and running tools in a sandbox
- screening tool results before the model sees them
- testing the agent with deliberate attacks

Against leaking of the system prompt it suggests monitoring and filtering the output, and states that no method is foolproof.[^2]

## Limits

No combination of checks gives a guarantee. OWASP writes that it is unclear whether fool-proof prevention of prompt injection exists.[^8] A study of October 2025 tested 12 published defenses with attacks adapted to each of them and got past them, in most cases with success rates above 90%.[^10] A defense that stops known attacks may therefore say little about one designed against it.

Checks also have a price. A strict filter turns away legitimate requests, and a loose one lets attacks through. Moving the threshold exchanges one error for the other.

![Two overlapping distributions of harmless and harmful inputs over a risk score, with a threshold; harmless inputs above it are blocked, harmful ones below it pass.](figure:guardrails-threshold.svg "Where the two groups overlap, every threshold makes both kinds of error.")

Anthropic's paper on Constitutional Classifiers gives figures for one system: in more than 3,000 estimated hours of red teaming, no participant found a universal jailbreak that drew answers as detailed as those of an unguarded model for most target questions from an early version, while a later version raised refusals in production traffic by 0.38 percentage points and the cost of inference by 23.7%.[^9]

## Example

The script shows three checks in plain code: a limit on the input, a gate for tool calls and a filter for the output. It runs without an API key and was run with Node.js 22.

```js
const TOOLS = {
  search_docs:  { rule: "allow", check: (i) => typeof i.query === "string" && i.query.length <= 200 },
  refund_order: { rule: "ask",   check: (i) => Number.isInteger(i.cents) && i.cents > 0 && i.cents <= 5000 },
};

function checkInput(text) {                 // before the model runs
  if (text.length > 4000) return { ok: false, why: "input too long" };
  return { ok: true };
}

function checkToolCall(call, user) {        // before a tool runs
  const tool = TOOLS[call.name];
  if (!tool) return { action: "deny", why: "unknown tool" };
  if (!tool.check(call.input)) return { action: "deny", why: "arguments out of range" };
  if (call.input.userId && call.input.userId !== user.id) return { action: "deny", why: "other user's data" };
  return { action: tool.rule };
}

function checkOutput(text) {                // before the user sees the answer
  const masked = text.replace(/\bsk-[\w-]{16,}/g, "[removed]");
  return { text: masked, changed: masked !== text };
}

const user = { id: "u_1" };
console.log("input ", checkInput("Where is my order?"), checkInput("x".repeat(5000)));
for (const call of [
  { name: "search_docs", input: { query: "refund policy" } },
  { name: "refund_order", input: { userId: "u_1", cents: 1200 } },
  { name: "refund_order", input: { userId: "u_1", cents: 900000 } },
  { name: "refund_order", input: { userId: "u_2", cents: 1200 } },
  { name: "delete_account", input: {} },
]) console.log("tool  ", call.name.padEnd(15), checkToolCall(call, user));
console.log("output", checkOutput("Use sk-example-0123456789abcdef to connect."));
```

```text
input  { ok: true } { ok: false, why: 'input too long' }
tool   search_docs     { action: 'allow' }
tool   refund_order    { action: 'ask' }
tool   refund_order    { action: 'deny', why: 'arguments out of range' }
tool   refund_order    { action: 'deny', why: "other user's data" }
tool   delete_account  { action: 'deny', why: 'unknown tool' }
output { text: 'Use [removed] to connect.', changed: true }
```

None of these checks asks a model, so a successful injection cannot talk them out of a decision. Unknown tools are denied by default. The user's identity comes from the session and not from the conversation; a stricter design would not let the model supply a user id at all. `ask` means that the application waits for a person.

## Common mistakes

- **Writing the only limit into the system prompt.** An instruction influences the model, but it does not enforce anything.
- **Checking the input but not the tool results.** Indirect injection arrives through the second route.
- **Running checks in parallel with actions.** The OpenAI Agents SDK runs input guardrails alongside the agent by default, and its documentation warns that tools may already have been executed when a check fails.[^6] A check that has to prevent an action must finish first.
- **Letting traffic through when a check fails.** If the screening service is down, the application needs a decided behaviour, which for risky actions means stopping.
- **Validating only the form.** [[json-schema|Schema]] conformity[^14] does not make a value correct or permitted.
- **Never measuring.** Both error rates belong in the [[evals|evals]], with harmless inputs as well as attacks.

## History

NeMo Guardrails, an open-source toolkit for programmable rails around language models, was presented in October 2023.[^12] Llama Guard, a language model trained to classify prompts and responses, followed in December 2023.[^11] The paper on Constitutional Classifiers appeared in January 2025.[^9]
