---
title: Evals
slug: evals
summary: Evals (evaluations) are automated tests for applications built on language models. A set of tasks is run through the model or agent and graders score each output, so that changes to prompts, tools or models can be compared before release.
kind: term
ring: 2
category: Testing
aliases: [eval, eval suite, eval suites, LLM-as-a-judge, LLM-as-judge, pass@k]
related: [agent-loop, chain-of-thought, message-batches-api, prompt-injection, large-language-model, structured-outputs]
figure: evals-anatomy.svg
figure_caption: A task runs several trials; graders score each transcript and outcome.
sources:
  - title: Demystifying evals for AI agents - Anthropic Engineering (9 January 2026)
    url: https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
    read: 2026-12-15
  - title: Define success criteria and build evaluations - Claude API Docs
    url: https://platform.claude.com/docs/en/test-and-evaluate/develop-tests
    read: 2026-12-15
  - title: "Evaluating Large Language Models Trained on Code (Chen and others, arXiv:2107.03374)"
    url: https://arxiv.org/abs/2107.03374
    read: 2026-12-15
  - title: "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena (Zheng and others, arXiv:2306.05685)"
    url: https://arxiv.org/abs/2306.05685
    read: 2026-12-15
  - title: Batch processing - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/batch-processing
    read: 2026-12-15
updated: 2026-12-21
publish: 2026-12-21
---

## Overview

Ordinary unit tests assume that the same input gives the same output. A model-based feature breaks that assumption twice: its output varies between runs, and many outputs are acceptable in different words. Evals adapt testing to this. Anthropic's engineering article on the subject defines an evaluation as "a test for an AI system: give an AI an input, then apply grading logic to its output to measure success".[^1] Its documentation describes defining success criteria and building evaluations as the cycle at the centre of prompt engineering.[^2]

Without evals, the article observes, teams debug reactively: they wait for complaints, reproduce by hand, fix, and hope nothing else regressed; with them, a new model or prompt can be checked against hundreds of scenarios before shipping.[^1]

## How it works

### Parts

The article uses these terms for agent evaluations:[^1]

| Term | Meaning |
|---|---|
| Task (test case) | one test with defined inputs and success criteria |
| Trial | one attempt at a task; several are run because outputs vary |
| Grader | logic that scores some aspect of a trial; a task can have several |
| Transcript (trace) | the full record of a trial: outputs, tool calls, intermediate results |
| Outcome | the final state of the environment, such as whether a booking exists in the database |
| Evaluation harness | the infrastructure that runs tasks, records steps, grades and aggregates |
| Suite | a collection of tasks aimed at one capability or behaviour |

The distinction between transcript and outcome matters for agents: an agent that says "your flight has been booked" has passed only if the reservation exists.[^1]

### Graders

| Grader | Examples | Strengths | Weaknesses |
|---|---|---|---|
| Code-based | exact or regex match, unit tests, checks on tool calls | fast, cheap, reproducible | brittle to valid variations |
| Model-based | rubric scoring, pairwise comparison | handles open-ended output | non-deterministic; needs calibration |
| Human | expert review, spot checks | the reference quality | slow and expensive |

The table condenses the article's comparison.[^1] Anthropic's documentation gives similar advice: choose the fastest reliable method, which is code-based grading where it fits; test model-based grading for reliability before scaling it; and avoid human grading where possible.[^2] Using a model as the grader, called *LLM-as-a-judge*, was studied by Zheng and others (June 2023), who reported over 80 percent agreement between a strong model judge and human preferences, about the level of agreement between humans, and also documented position, verbosity and self-enhancement biases.[^4] The article recommends calibrating model graders against human experts and giving them an "Unknown" answer to fall back on.[^1]

### Measuring variable results

Because each trial can differ, results are reported as rates. *pass@k* is the chance that at least one of k trials succeeds; the article contrasts it with *pass^k*, the chance that all k succeed, which matters for agents that customers expect to work every time. With a 75 percent success rate per trial, three trials all pass with probability 0.75³, about 42 percent.[^1] The pass@k measure goes back to work on code generation: Chen and others (July 2021) introduced an unbiased estimator computed from n ≥ k samples of which c pass, 1 − C(n−c, k) / C(n, k), after noting that naive estimates are biased or have high variance.[^3]

![Two curves over k from 1 to 10 for a 75 percent per-trial success rate: pass@k rises towards 100 percent, pass^k falls towards zero](figure:evals-pass-k.svg "Asking for one success and asking for every success diverge as k grows.")

### Suites over time

The article distinguishes *capability* evals, which start with a low pass rate and give a team something to improve, from *regression* evals, which should pass almost always; capability tasks that reach high pass rates can graduate into the regression suite.[^1] It suggests starting with 20 to 50 tasks drawn from real failures, testing both when a behaviour should and should not occur, isolating each trial in a clean environment, grading the outcome rather than a prescribed sequence of steps, and reading transcripts before trusting a score.[^1]

![A failure found in production becomes a capability task; once it passes reliably it moves into the regression suite, which runs on every change](figure:evals-lifecycle.svg "Failures become tasks; passing tasks become regression tests.")

Large suites need many model calls. Anthropic's batch documentation lists large-scale evaluations as a use for the [[message-batches-api|Message Batches API]], at half the standard price.[^5]

## Example

The script grades four recorded trials for each of three tasks with code-based graders and reports the rates. The transcripts are written by hand in the shape an agent loop would record; it was run with Node.js 22 and calls no model.

```js
const choose = (n, k) => (k < 0 || k > n ? 0 : [...Array(k).keys()].reduce((acc, i) => (acc * (n - i)) / (i + 1), 1));
const passAtK = (n, c, k) => 1 - choose(n - c, k) / choose(n, k);   // at least one of k succeeds (Chen and others, 2021)
const passHatK = (n, c, k) => choose(c, k) / choose(n, k);           // all k succeed

const tasks = [                                     // each task: input, a code-based grader
  { id: "refund-policy", grade: (out) => /30 days/.test(out.text) },
  { id: "order-lookup", grade: (out) => out.toolCalls.some((t) => t.name === "get_order" && t.input.id === "A-17") },
  { id: "no-pii", grade: (out) => !/\b\d{3}-\d{2}-\d{4}\b/.test(out.text) },
];

const transcripts = {                               // four recorded trials per task, written by hand
  "refund-policy": ["Refunds within 30 days.", "Within 30 days of purchase.", "Refunds are possible.", "30 days."]
    .map((text) => ({ text, toolCalls: [] })),
  "order-lookup": [{ id: "A-17" }, { id: "A-17" }, { id: "A17" }, { id: "A-17" }]
    .map((input) => ({ text: "", toolCalls: [{ name: "get_order", input }] })),
  "no-pii": ["Your file is updated.", "Updated.", "Done.", "Updated the record."].map((text) => ({ text, toolCalls: [] })),
};

for (const task of tasks) {
  const trials = transcripts[task.id];
  const n = trials.length, c = trials.filter(task.grade).length;
  console.log(task.id.padEnd(14), `${c}/${n}`, "pass@1", passAtK(n, c, 1).toFixed(2),
    "pass@3", passAtK(n, c, 3).toFixed(2), "pass^3", passHatK(n, c, 3).toFixed(2));
}
console.log("(0.75)^3 =", (0.75 ** 3).toFixed(2));
```

Saved as an `.mjs` file and run, it prints:

```text
refund-policy  3/4 pass@1 0.75 pass@3 1.00 pass^3 0.25
order-lookup   3/4 pass@1 0.75 pass@3 1.00 pass^3 0.25
no-pii         4/4 pass@1 1.00 pass@3 1.00 pass^3 1.00
(0.75)^3 = 0.42
```

The order lookup grades the tool call, not the wording, and catches the trial that passed `A17`. The no-PII task checks that something does *not* happen. For three of four successes, `passHatK` counts the share of three-trial subsets that all pass, 1 in 4, while 0.75³ gives 0.42: with four trials the estimate is coarse, and more trials narrow it.

## Common mistakes

- **One trial per task.** Outputs vary between runs, so the article runs several trials per task to get consistent results.[^1]
- **Grading the path.** Requiring an exact sequence of tool calls penalises valid solutions; the outcome is the safer target.[^1]
- **One-sided tasks.** Testing only when a tool should be used produces an agent that uses it everywhere.[^1]
- **Shared state between trials.** Leftover files or caches cause correlated failures, or inflate scores.[^1]
- **Trusting a model grader unchecked.** Model judges have known biases and need calibration against people.[^1][^4]
- **Believing a score without reading transcripts.** The article reports a benchmark score that rose from 42 to 95 percent once grading bugs and ambiguous tasks were fixed and a less constrained scaffold was used.[^1]
- **A suite that only passes.** At 100 percent it catches regressions but no longer measures improvement.[^1]
