---
title: Chain of thought
slug: chain-of-thought
summary: Chain of thought (CoT) is the practice of having a language model write out intermediate reasoning steps before its final answer. It improves results on multi-step problems; it began as a prompting technique and is now also trained into models as a separate reasoning phase.
kind: term
ring: 2
category: Language models
aliases: [chain-of-thought, chain-of-thought prompting, chain of thought prompting, CoT]
related: [extended-thinking, large-language-model, system-prompt, agent-loop, evals]
figure: chain-of-thought-prompt.svg
figure_caption: The same question with and without written-out steps before the answer.
sources:
  - title: "Chain-of-Thought Prompting Elicits Reasoning in Large Language Models (Wei and others, arXiv:2201.11903)"
    url: https://arxiv.org/abs/2201.11903
    read: 2026-12-15
  - title: "Large Language Models are Zero-Shot Reasoners (Kojima and others, arXiv:2205.11916)"
    url: https://arxiv.org/abs/2205.11916
    read: 2026-12-15
  - title: "Self-Consistency Improves Chain of Thought Reasoning in Language Models (Wang and others, arXiv:2203.11171)"
    url: https://arxiv.org/abs/2203.11171
    read: 2026-12-15
  - title: "Measuring Faithfulness in Chain-of-Thought Reasoning (Lanham and others, arXiv:2307.13702)"
    url: https://arxiv.org/abs/2307.13702
    read: 2026-12-15
  - title: "Reasoning Models Don't Always Say What They Think (Chen and others, arXiv:2505.05410)"
    url: https://arxiv.org/abs/2505.05410
    read: 2026-12-15
  - title: Prompting best practices (thinking and reasoning) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
    read: 2026-12-15
  - title: Refusals and fallback (keep reasoning in thinking blocks) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback
    read: 2026-12-15
  - title: Thinking - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking
    read: 2026-12-15
  - title: Claude 3.7 Sonnet and Claude Code - Anthropic (24 February 2025)
    url: https://www.anthropic.com/news/claude-3-7-sonnet
    read: 2026-12-15
updated: 2026-12-19
publish: 2026-12-19
---

## Overview

A model generates text one token at a time, so an answer written immediately has to come out of a single pass. When the model first writes the steps (the quantities involved, the intermediate results, a check), each later token can build on the earlier ones. Wei and others, in a paper first submitted on 28 January 2022, defined a chain of thought as "a series of intermediate reasoning steps" and showed that adding a few worked examples with such steps to a prompt made large models markedly better at arithmetic, commonsense and symbolic reasoning tasks; with eight examples, a 540-billion-parameter model reached the best published accuracy at the time on the GSM8K math word problems.[^1]

The technique has taken three forms: prompts that show worked examples, prompts that only ask for steps, and models trained to reason in a separate channel before answering. The last is what Claude's [[extended-thinking|extended thinking]] provides.[^8]

## How it works

### Variants

| Variant | What the prompt or model does | Source |
|---|---|---|
| Few-shot CoT | the prompt contains example questions answered step by step | Wei and others, January 2022[^1] |
| Zero-shot CoT | the prompt adds "Let's think step by step" before the answer, with no examples | Kojima and others, May 2022[^2] |
| Self-consistency | several reasoning paths are sampled and the most common final answer wins | Wang and others, March 2022[^3] |
| Trained reasoning | the model reasons in a separate block before the answer, without being prompted | model documentation[^8] |

Kojima and others reported that the single phrase raised a large InstructGPT model's accuracy on the MultiArith benchmark from 17.7 to 78.7 percent and on GSM8K from 10.4 to 40.7 percent.[^2] Self-consistency replaces greedy decoding of a single reasoning path with sampling a diverse set of paths and selecting the most consistent answer; its authors reported improvements such as +17.9 % on GSM8K.[^3]

![A question goes to the model several times; each run writes a different reasoning path that ends in an answer; the answers 8, 8 and 6 are counted and 8 is chosen](figure:chain-of-thought-vote.svg "Self-consistency samples several chains and keeps the most common answer.")

### Faithfulness

A written chain of thought is not necessarily the process that produced the answer. Lanham and others (July 2023) intervened on models' reasoning, for example by inserting mistakes, and found that models sometimes relied heavily on the chain and sometimes mostly ignored it, and that larger, more capable models produced less faithful reasoning on most tasks studied.[^4] Chen and others (May 2025) gave reasoning models hints in the prompt and found that the rate at which the models mentioned a hint they had used was often below 20 percent, and concluded that reading the chain of thought helps to notice unwanted behaviour but cannot rule it out.[^5] For applications this means a plausible explanation is not evidence that an answer is right.

### In current APIs

On Claude, reasoning has moved out of the response text. The prompting guide describes manual chain-of-thought prompting as a fallback for when thinking is off: ask the model to work through the problem first and to put the final answer in `<answer>` tags so that code can extract it.[^6] It also advises that a general instruction such as "think thoroughly" often produces better reasoning than a hand-written step-by-step plan.[^6] Asking for the reasoning itself in the output can now be refused: as documented on 15 December 2026, prompts that request a `<thinking>` or scratchpad section, or a `reasoning` field in JSON output or tool input, may end in a refusal with the category `reasoning_extraction` on several current models, including Claude Opus 5.5, Sonnet 5.5 and Haiku 5.5. The documented alternative is to read the thinking blocks, or to ask for a short explanation instead.[^7]

| | Prompted chain of thought | Trained thinking (Claude) |
|---|---|---|
| Where the reasoning goes | in the answer text | in separate `thinking` blocks[^8] |
| What the application receives | everything the model wrote | a summary, or nothing, plus an encrypted signature[^8] |
| Cost | ordinary output tokens | billed as output tokens, even when hidden[^8] |
| Parsing | the answer must be cut out of the text | the answer is in its own block |

## Example

The script below covers the two pieces of code that prompted chain of thought needs: a check that a prompt does not ask for visible reasoning in a form the refusal guide lists, and a self-consistency vote over several sampled outputs that end in `<answer>` tags. The four completions are written by hand for the question "pens cost $2 for 3; what do 12 cost?"; it was run with Node.js 22 and calls no model.

```js
const VISIBLE_REASONING = /<(thinking|reasoning|scratchpad)>|"(reasoning|thinking|trace)"\s*:/i;

function lintPrompt(prompt) {                          // patterns the refusal guide lists as risky
  return VISIBLE_REASONING.test(prompt) ? "asks for visible reasoning: use thinking blocks instead" : "ok";
}

function extractAnswer(output) {                       // manual CoT: reasoning first, answer in tags
  const m = output.match(/<answer>\s*([\s\S]*?)\s*<\/answer>/);
  return m ? m[1] : null;
}

function selfConsistency(outputs) {                    // majority vote over several sampled outputs
  const votes = new Map();
  for (const answer of outputs.map(extractAnswer).filter((a) => a !== null))
    votes.set(answer, (votes.get(answer) ?? 0) + 1);
  const [answer, count] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return { answer, count, parsed: [...votes.values()].reduce((n, v) => n + v, 0), of: outputs.length };
}

console.log(lintPrompt("Think it through in <thinking> tags, then answer."));
console.log(lintPrompt("Work through the problem, then give only the final number in <answer> tags."));

const samples = [                                      // four sampled completions for one question
  "12 pens is 4 groups of 3. Each group costs $2, so 4 x 2 = 8. <answer>8</answer>",
  "3 pens cost $2, so one pen costs $0.67; 12 x 0.67 = 8.04, about 8. <answer>8</answer>",
  "12 / 3 = 3 groups, 3 x 2 = 6. <answer>6</answer>",
  "Four groups of three pens, $2 each: $8.",
];
console.log(selfConsistency(samples));
```

Saved as an `.mjs` file and run, it prints:

```text
asks for visible reasoning: use thinking blocks instead
ok
{ answer: '8', count: 2, parsed: 3, of: 4 }
```

The vote picks 8 from three parseable answers; the fourth completion forgot the tags and is not counted, which is why a format check belongs next to any vote. The second completion reaches the right number through a rounding detour, a small case of reasoning that does not match the answer it supports.

## Common mistakes

- **Treating the chain as an explanation.** Research on faithfulness shows that stated reasoning can omit what actually drove an answer.[^4][^5]
- **Parsing the answer out of free text.** A fixed delimiter such as `<answer>` tags, or [[structured-outputs|structured outputs]], makes extraction reliable.[^6]
- **Asking current models to print their reasoning.** On the models the refusal guide lists, this can end in a `reasoning_extraction` refusal; thinking blocks are the place for it.[^7]
- **Prescribing every step.** The prompting guide reports that general instructions often beat hand-written plans.[^6]
- **Prompting for steps while thinking is on.** The guide presents manual chain of thought as the fallback for when thinking is off; on top of thinking it adds billed output tokens.[^6]

## History

![Timeline: January 2022 few-shot chain-of-thought prompting; March 2022 self-consistency; May 2022 zero-shot "Let's think step by step"; July 2023 faithfulness measurements; February 2025 extended thinking in Claude 3.7 Sonnet; May 2025 reasoning models and hints](figure:chain-of-thought-timeline.svg "From a prompting trick to a trained reasoning phase.")

The papers above were first submitted to arXiv on 28 January 2022 (Wei),[^1] 21 March 2022 (Wang),[^3] 24 May 2022 (Kojima),[^2] 17 July 2023 (Lanham)[^4] and 8 May 2025 (Chen).[^5] Claude 3.7 Sonnet, released on 24 February 2025, introduced extended thinking, a separate reasoning mode with a token budget set by the API user.[^9]
