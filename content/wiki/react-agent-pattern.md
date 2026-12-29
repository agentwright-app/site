---
title: ReAct pattern
slug: react-agent-pattern
summary: ReAct (reasoning and acting) is a pattern in which a language model alternates between written reasoning, actions and observations of their results. It was introduced in 2022 and is an ancestor of today's tool-using agents.
kind: term
ring: 2
category: Agent architecture
aliases: [ReAct prompting, ReAct paper, ReAct loop, thought-action-observation]
related: [agent-loop, tool-use, chain-of-thought, extended-thinking, hallucination, few-shot-prompting]
figure: react-agent-pattern-loop.svg
figure_caption: Thought and action come from the model; the observation comes from outside.
sources:
  - title: "ReAct: Synergizing Reasoning and Acting in Language Models (Yao and others, arXiv:2210.03629)"
    url: https://arxiv.org/abs/2210.03629
    read: 2026-12-29
  - title: "Chain-of-Thought Prompting Elicits Reasoning in Large Language Models (Wei and others, arXiv:2201.11903)"
    url: https://arxiv.org/abs/2201.11903
    read: 2026-12-29
  - title: "Reflexion: Language Agents with Verbal Reinforcement Learning (Shinn and others, arXiv:2303.11366)"
    url: https://arxiv.org/abs/2303.11366
    read: 2026-12-29
  - title: "ReWOO: Decoupling Reasoning from Observations for Efficient Augmented Language Models (Xu and others, arXiv:2305.18323)"
    url: https://arxiv.org/abs/2305.18323
    read: 2026-12-29
  - title: Thinking with tool use - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/thinking/reference/tool-use
    read: 2026-12-29
  - title: Refusal categories (reasoning extraction) - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/reference/categories
    read: 2026-12-29
  - title: Building effective agents - Anthropic
    url: https://www.anthropic.com/engineering/building-effective-agents
    read: 2026-12-29
updated: 2027-01-05
publish: 2027-01-05
---

## Overview

The name is a contraction of *reasoning* and *acting* and has nothing to do with the JavaScript library of similar spelling. The pattern comes from a paper by Yao and others, first submitted on 6 October 2022 and published at the ICLR conference in 2023.[^1]

Until then the two abilities were mostly studied apart. In [[chain-of-thought|chain-of-thought]] prompting[^2] a model reasons step by step, but only from what it already knows, so an invented fact early in the chain carries through to the answer. A model that only issues actions can look things up, but keeps no written plan. ReAct interleaves both: the reasoning decides what to do next, and the result of the action corrects the reasoning.[^1]

## How it works

### Thought, action, observation

A run consists of repeated steps:

1. **Thought.** The model writes free text: it breaks down the goal, draws a conclusion from the last result, or changes the plan. A thought has no effect on the outside world.
2. **Action.** The model writes a command from a fixed set.
3. **Observation.** The program carries out the command and appends the result to the text. Then the model continues.

For question answering, the paper's action set was a small Wikipedia interface with three commands: `search[entity]` returns the first five sentences of a page or suggests similar names, `lookup[string]` returns the next sentence that contains the string, and `finish[answer]` ends the task.[^1] The format was taught with [[few-shot-prompting|few-shot]] examples, six for HotpotQA and three for FEVER, written by hand as complete runs. In tasks with many actions, such as text games, thoughts appeared only where they were useful.[^1]

### Results in the paper

The paper reports these scores in percent for the model PaLM-540B with prompting only:[^1]

| Method | HotpotQA (exact match) | FEVER (accuracy) |
|---|---|---|
| Chain of thought | 29.4 | 56.3 |
| Actions only | 25.7 | 58.9 |
| ReAct | 27.4 | 60.9 |
| Best combination of ReAct with self-consistent chain of thought (a different one for each benchmark) | 35.1 | 64.6 |

ReAct alone was thus not better everywhere: on HotpotQA it was slightly behind chain of thought, and the best results came from combining the two, so that the model could use both its own knowledge and looked-up facts. On two interactive benchmarks, ALFWorld and WebShop, ReAct prompting exceeded imitation and reinforcement learning methods by 34 and 10 percentage points in success rate.[^1]

### Strengths and failure modes

The authors labelled 200 HotpotQA runs by hand. Among the failures of chain of thought, 56 percent were due to [[hallucination|hallucinated]] reasoning or facts; among those of ReAct, none. ReAct had other weaknesses:[^1]

- **Reasoning errors** made up 47 percent of its failures, against 16 percent for chain of thought. A frequent case was a loop in which the model repeated its earlier thoughts and actions.
- **Uninformative searches** made up 23 percent. An empty result derailed the reasoning, and the model found it hard to recover.

A written trace also lets a person see where a run went wrong. It does not prove that the text reflects how the model reached its answer.

### From text to tool calls

In the original form everything is one text. The program has to find the action with a pattern match and must stop the model before it writes an observation itself, usually with a stop sequence. Current model APIs express the same loop in structured messages:

| ReAct as text | Claude API |
|---|---|
| `Thought:` line | thinking block, or ordinary text |
| `Action: search[...]` | `tool_use` block with JSON input |
| `Observation:` line | `tool_result` block |
| `finish[...]` | a final text and the stop reason `end_turn` |
| examples in the prompt | tool definitions with a JSON Schema |

![Two columns for the same step. As text: lines Thought, Action and Observation in one string. As messages: a thinking block and a tool_use block from the model, then a tool_result block from the application](figure:react-agent-pattern-map.svg "The same step as prompt text and as API messages.")

With interleaved thinking the model can reason again after each tool result, which corresponds to the thought that follows an observation.[^5] The control flow around it is the [[agent-loop|agent loop]]; Anthropic's article on agents describes agents in similar terms, as models that use tools based on feedback from the environment in a loop.[^7]

The text form does not carry over to every current model. The Claude documentation states that a prompt asking for the model's reasoning in the output in a fixed format can be refused with the category `reasoning_extraction`, and lists the models concerned.[^6] In a small test on 29 December 2026, with four to seven runs per model, a classic prompt with `Thought:` lines was refused by Claude Opus 5.6, Sonnet 5.6, Haiku 5.5 and Opus 5, while Claude Sonnet 5, Opus 4.6, Sonnet 4.6 and Haiku 4.5 followed it. Another prompt or a later date may give another result. The documented alternatives are to use thinking blocks, or to ask for a short explanation.[^6] In the same test, the models that followed the format invented their own observations in the two runs each that had no stop sequence.

### Successors

| Method | First submitted | Change compared with ReAct |
|---|---|---|
| Reflexion[^3] | 20 March 2023 | after a failed attempt the model writes a reflection, which is kept in memory for the next attempt |
| ReWOO[^4] | 23 May 2023 | plans all the reasoning first, without waiting for observations, to save repeated tokens |

## Example

The script runs the text form of the loop. A stub with fixed replies stands in for the model, so that it works offline; its second reply repeats an action, to show a guard against the loop described in the paper. It was run with Node.js 22; no API was called.

```js
const pages = {
  "Eiffel Tower": "The Eiffel Tower was built by the company of Gustave Eiffel.",
  "Gustave Eiffel": "Gustave Eiffel was a French engineer born in Dijon.",
};
const actions = {
  search: (q) => pages[q] ?? `No page "${q}". Similar: ${Object.keys(pages).join(", ")}.`,
};

// Stub model: a real one would receive the transcript. It would stop at "\nObservation:".
const replies = [
  "Thought: I need to know whose company built the tower.\nAction: search[Eiffel Tower]",
  "Thought: I should check the tower.\nAction: search[Eiffel Tower]",
  "Thought: It was Gustave Eiffel. Where was he born?\nAction: search[Gustave Eiffel]\nObservation: He was born in Paris.",
  "Thought: He was born in Dijon.\nAction: finish[Dijon]",
];
const model = (transcript, stop) => replies.shift().split(stop)[0];

function react(question, maxSteps = 7) {
  let transcript = `Question: ${question}`;
  const done = new Set();
  for (let step = 1; step <= maxSteps; step++) {
    const text = model(transcript, "\nObservation:");      // cut off an invented observation
    transcript += `\n${text}`;
    const [, name, arg] = text.match(/Action: (\w+)\[(.*)\]\s*$/) ?? [];
    if (name === "finish") return { answer: arg, steps: step, transcript };
    let observation;
    if (!actions[name]) observation = "Unknown action. Use search[...] or finish[...].";
    else if (done.has(`${name}[${arg}]`)) observation = "You already did this. Try something else.";
    else observation = actions[name](arg);
    done.add(`${name}[${arg}]`);
    transcript += `\nObservation: ${observation}`;
  }
  return { answer: null, steps: maxSteps, transcript };
}

const { answer, steps, transcript } = react("In which city was the engineer whose company built the Eiffel Tower born?");
console.log(transcript);
console.log("---\nanswer:", answer, "| steps:", steps);
```

Saved as an `.mjs` file and run, it prints:

```text
Question: In which city was the engineer whose company built the Eiffel Tower born?
Thought: I need to know whose company built the tower.
Action: search[Eiffel Tower]
Observation: The Eiffel Tower was built by the company of Gustave Eiffel.
Thought: I should check the tower.
Action: search[Eiffel Tower]
Observation: You already did this. Try something else.
Thought: It was Gustave Eiffel. Where was he born?
Action: search[Gustave Eiffel]
Observation: Gustave Eiffel was a French engineer born in Dijon.
Thought: He was born in Dijon.
Action: finish[Dijon]
---
answer: Dijon | steps: 4
```

The third reply tried to add an observation of its own ("He was born in Paris"). The stop sequence removes it, and the real page gives Dijon.

## Common mistakes

- **No stop sequence in the text form.** The model may then invent observations and reason from them.
- **No limit on steps.** Repetition was a known failure from the start; the authors stopped at 7 steps for HotpotQA and 5 for FEVER.[^1]
- **Empty error messages.** An observation that names similar entries or valid actions gives the model a way to recover.
- **Parsing text where tool calls exist.** Structured tool use avoids the pattern match and checks the input against a schema.
- **Asking current models for written thoughts.** Some refuse such prompts; their thinking blocks serve the purpose.[^6]
- **Trusting observations as instructions.** Text from a web page enters the same transcript, and with it a possible [[prompt-injection|prompt injection]].
