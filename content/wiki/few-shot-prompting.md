---
title: Few-shot prompting
slug: few-shot-prompting
summary: Few-shot prompting is the technique of putting a few worked examples of a task, inputs with desired outputs, into a model's prompt to show the pattern. The model continues it for a new input; its weights are not changed.
kind: term
ring: 2
category: Language models
aliases: [few-shot, few-shot learning, multishot prompting, multishot, in-context learning, one-shot prompting, zero-shot prompting]
related: [chain-of-thought, system-prompt, prompt-caching, tool-use, large-language-model, evals]
figure: few-shot-prompting-shots.svg
figure_caption: Zero, one or a few demonstrations before the new input; only the prompt changes.
sources:
  - title: Language Models are Few-Shot Learners (Brown and others, arXiv:2005.14165, 2020)
    url: https://arxiv.org/abs/2005.14165
    read: 2026-12-22
  - title: Prompting best practices (use examples effectively) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
    read: 2026-12-22
  - title: "Calibrate Before Use: Improving Few-Shot Performance of Language Models (Zhao and others, arXiv:2102.09690, 2021)"
    url: https://arxiv.org/abs/2102.09690
    read: 2026-12-22
  - title: "Rethinking the Role of Demonstrations: What Makes In-Context Learning Work? (Min and others, arXiv:2202.12837, 2022)"
    url: https://arxiv.org/abs/2202.12837
    read: 2026-12-22
  - title: Chain-of-Thought Prompting Elicits Reasoning in Large Language Models (Wei and others, arXiv:2201.11903, 2022)
    url: https://arxiv.org/abs/2201.11903
    read: 2026-12-22
  - title: Define tools (providing tool use examples) - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools
    read: 2026-12-22
  - title: Prompt caching - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
    read: 2026-12-22
updated: 2026-12-25
publish: 2026-12-25
---

## Overview

Instructions alone can leave a model unsure of the exact format, tone or boundary between categories that a task needs. A demonstration removes much of that doubt: after reading three tickets with their labels, a model has seen what a label looks like, which labels exist and how long an answer should be. Anthropic's prompting guide calls examples one of the most reliable ways to steer the format, tone and structure of Claude's output, and says a few well-made examples, known as few-shot or multishot prompting, improve accuracy and consistency.[^2]

The term comes from the GPT-3 paper of May 2020, "Language Models are Few-Shot Learners", which compared three settings that differ only in the prompt with fine-tuning, which changes the model's weights:[^1]

| Setting | What the prompt holds | Weights updated |
|---|---|---|
| Zero-shot | a natural-language description of the task | no |
| One-shot | the description and one demonstration | no |
| Few-shot | the description, if any, and K demonstrations; the paper usually used 10 to 100, as many as fit its 2,048-token context window | no |
| Fine-tuning | (training on typically thousands to hundreds of thousands of labelled examples) | yes |

The paper describes the few-shot setting as giving the model K examples of context and completion, then one more context, with the model expected to provide the completion.[^1] It names the advantages, much less task-specific data and less risk of learning an overly narrow distribution, and the main disadvantage at the time, results much worse than state-of-the-art fine-tuned models.[^1] The general ability is also called *in-context learning*: performing a new task by inference alone, conditioned on input–label pairs.[^4]

## How it works

### Writing the examples

Anthropic's guide asks for examples that are relevant (close to the real use case), diverse (covering edge cases and varied enough that the model does not pick up unintended patterns) and structured, wrapped in `<example>` tags inside `<examples>` so that the model can tell them apart from instructions. It suggests three to five examples.[^2]

![A prompt from top to bottom: the instruction naming the labels; an examples block with three example elements, each holding a ticket and its label; then the new ticket, with the model's answer below it as the continuation](figure:few-shot-prompting-layout.svg "Examples sit between the instruction and the input, marked off by tags.")

Examples can also teach a method rather than a format. Chain-of-thought prompting, introduced in January 2022, gives a few demonstrations whose answers include the intermediate reasoning; with eight such exemplars, a 540-billion-parameter model reached state-of-the-art accuracy on the GSM8K maths benchmark.[^5] For models that think before answering, Anthropic's guide says multishot examples in the prompt shape how Claude approaches similar problems in its thinking, and suggests presenting each as a problem, the method to apply and the expected answer.[^2]

### What the model takes from them

Two studies qualify the intuitive picture of a model "learning" from its examples. Zhao and others (February 2021) found GPT-3's few-shot results unstable: the prompt format, the choice of examples and even their order could move accuracy from near chance to near state of the art. They traced this to biases towards certain answers, for example those placed near the end of the prompt or common in the pre-training data, and proposed a correction they called contextual calibration.[^3]

Min and others (February 2022) found that the labels in the demonstrations matter less than expected: replacing them with random labels barely hurt performance on a range of classification and multiple-choice tasks, across 12 models including GPT-3. What drove performance were other aspects of the demonstrations: the set of possible labels, the distribution of the input text and the overall format.[^4]

![Three properties of a demonstration set, each with a risk: balance of labels, with a bias towards the majority label; order, with a bias towards the label at the end; and format, which the model copies, along with any quirks](figure:few-shot-prompting-bias.svg "The model copies more from examples than the intended answer.")

Taken together, the findings suggest treating examples as strong signals of format and label space, and checking a set for imbalance and for patterns that should not be copied.

### Examples in tool definitions

The Claude API has a field for examples of tool calls. A tool definition may carry `input_examples`, an array of inputs that must each be valid against the tool's `input_schema`; the examples are added to the prompt next to the schema, to show when optional parameters are included and how complex inputs are structured. Each example costs input tokens: the documentation estimates about 100 for one with a few flat values and about 200 for one with nested objects.[^6]

### Cost and caching

Every example is sent with every request. Because the examples of a task rarely change, they suit [[prompt-caching|prompt caching]]: Anthropic's documentation lists prompts with many examples among the uses of caching and advises placing static content, examples included, at the beginning of the prompt and marking the end of the reusable part with `cache_control`.[^7] Examples chosen per request, for instance by similarity to the input, change the prompt each time and give up that saving.

## Example

The following script assembles a few-shot classification prompt in the tagged form Anthropic's guide describes and checks the example set for the label imbalance and end-of-prompt repetition that Zhao and others found models are biased by.[^2][^3] It builds the request only; no model is called. It was run with Node.js 22.

```js
const examples = [
  { input: "I was charged twice this month.", label: "billing" },
  { input: "The export button does nothing in Firefox.", label: "bug" },
  { input: "Please add dark mode to the dashboard.", label: "feature" },
  { input: "Can I pay by invoice instead of card?", label: "billing" },
  { input: "My refund has not arrived after ten days.", label: "billing" },
];

function checkExamples(examples, labels) {
  const counts = Object.fromEntries(labels.map((l) => [l, 0]));
  for (const e of examples) counts[e.label] += 1;
  const warnings = [];
  for (const [label, n] of Object.entries(counts)) if (n === 0) warnings.push(`no example for "${label}"`);
  const top = Math.max(...Object.values(counts));
  if (top > examples.length / 2) warnings.push(`one label has ${top} of ${examples.length} examples`);
  if (examples.at(-1).label === examples.at(-2).label) warnings.push(`the last two examples share the label "${examples.at(-1).label}"`);
  return { counts, warnings };
}

function buildSystem(examples, labels) {           // stable text: the same for every request
  const shots = examples
    .map((e) => `<example>\n<ticket>${e.input}</ticket>\n<label>${e.label}</label>\n</example>`)
    .join("\n");
  return `Classify the support ticket as one of: ${labels.join(", ")}. Answer with the label only.\n<examples>\n${shots}\n</examples>`;
}

const labels = ["billing", "bug", "feature"];
console.log(checkExamples(examples, labels));

const balanced = [examples[0], examples[1], examples[2], examples[3], { input: "Charts are blank after the update.", label: "bug" }, { input: "Could you support SSO with Okta?", label: "feature" }];
console.log(checkExamples(balanced, labels));

const request = { system: buildSystem(balanced, labels), messages: [{ role: "user", content: "<ticket>Why did my card get declined?</ticket>" }] };
console.log(request.system.split("\n").slice(0, 6).join("\n"));
console.log(`... ${request.system.split("\n").length} lines in the system prompt`);
```

Saved as an `.mjs` file and run, it prints:

```text
{
  counts: { billing: 3, bug: 1, feature: 1 },
  warnings: [
    'one label has 3 of 5 examples',
    'the last two examples share the label "billing"'
  ]
}
{ counts: { billing: 2, bug: 2, feature: 2 }, warnings: [] }
Classify the support ticket as one of: billing, bug, feature. Answer with the label only.
<examples>
<example>
<ticket>I was charged twice this month.</ticket>
<label>billing</label>
</example>
... 27 lines in the system prompt
```

By the findings of Zhao and others, the first set risks leaning the model towards "billing" twice over, by majority and by position.[^3] The second set has two examples per label in alternating order. The examples go into the [[system-prompt|system prompt]], which stays identical between requests and can be cached, while the new ticket goes into the user message. Whether a set actually helps is an empirical question, best answered with [[evals]] that compare it against zero-shot instructions.

## Common mistakes

- **Examples that all look alike.** The model can pick up patterns that were not meant; the guide asks for diverse examples.[^2]
- **Unbalanced labels or a run of one label at the end.** Both bias answers.[^3]
- **Examples mixed into the instructions.** Tags keep the two apart.[^2]
- **Relying on correct labels alone.** Format and label space carry much of the effect.[^4]
- **Rebuilding the example block per request without need.** It breaks the cacheable prefix.[^7]
- **Invalid `input_examples`.** They must match the tool's schema; the API usually rejects an invalid one with a 400 error, but not always.[^6]

## History

| Date | Event |
|---|---|
| May 2020 | "Language Models are Few-Shot Learners" defines zero-, one- and few-shot settings for GPT-3.[^1] |
| February 2021 | "Calibrate Before Use" reports that example choice, format and order make few-shot results unstable.[^3] |
| January 2022 | Chain-of-thought prompting uses few-shot demonstrations with written-out reasoning.[^5] |
| February 2022 | "Rethinking the Role of Demonstrations" finds random labels barely hurt in-context learning.[^4] |
