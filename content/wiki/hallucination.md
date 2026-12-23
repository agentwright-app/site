---
title: Hallucination
slug: hallucination
summary: "A hallucination is output from a language model that reads as plausible but is false or not supported by its source. Researchers trace hallucinations partly to how models are trained and graded. Known techniques reduce and detect them but do not rule them out."
kind: term
ring: 2
category: Language models
aliases: [hallucinations, hallucinate, hallucinates, hallucinated, hallucinating, confabulation, confabulate]
related: [large-language-model, evals, temperature, chain-of-thought, context-window, prompt-injection]
figure: hallucination-support.svg
figure_caption: "Checked against a source, a statement is supported, contradicted or simply not there."
sources:
  - title: "Why Language Models Hallucinate - Kalai, Nachum, Vempala, Zhang (arXiv:2509.04664)"
    url: https://arxiv.org/abs/2509.04664
    read: 2026-12-23
  - title: "A Survey on Hallucination in Large Language Models - Huang et al. (arXiv:2311.05232)"
    url: https://arxiv.org/abs/2311.05232
    read: 2026-12-23
  - title: "On Faithfulness and Factuality in Abstractive Summarization - Maynez et al. (arXiv:2005.00661)"
    url: https://arxiv.org/abs/2005.00661
    read: 2026-12-23
  - title: "Reduce hallucinations - Claude API Docs"
    url: https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-hallucinations
    read: 2026-12-23
  - title: "Citations - Claude API Docs"
    url: https://platform.claude.com/docs/en/build-with-claude/citations
    read: 2026-12-23
  - title: "SelfCheckGPT - Manakul, Liusie, Gales (arXiv:2303.08896)"
    url: https://arxiv.org/abs/2303.08896
    read: 2026-12-23
  - title: "Survey of Hallucination in Natural Language Generation - Ji et al. (arXiv:2202.03629)"
    url: https://arxiv.org/abs/2202.03629
    read: 2026-12-23
updated: 2026-12-29
publish: 2026-12-29
---

## Overview

A [[large-language-model|large language model]] is trained to continue text in a likely way. Likely and true often coincide, but nothing in the generated text marks the places where they do not. A false date is written with the same fluency as a correct one. A paper by researchers at OpenAI and Georgia Tech opens with a small example: asked for the birthday of one of the authors, and told to answer only if it knew, a model gave three different dates in three attempts, all wrong.[^1]

The word is borrowed from human perception, and the same paper notes that the phenomenon differs fundamentally from it.[^1] Some writers prefer *confabulation*. In software the consequences are concrete: a citation of a document that does not exist, a function that a library does not have, a refund rule the company never made.

## Kinds of hallucination

An early distinction comes from research on summaries, where the source is known. *Intrinsic* hallucinations misrepresent information in the source, and *extrinsic* ones add information that cannot be inferred from it. That study found hallucinations of one kind or the other in more than 70 percent of the single-sentence summaries it examined, which were written by neural models of the time. It also noted that an addition can be true: a summary may correctly supply a year that the article omits. Over 90 percent of the extrinsic hallucinations were wrong, however.[^3]

A survey first published in 2023 sorts the errors of general-purpose models by what they conflict with:[^2]

| Type | Subtype | Example |
|---|---|---|
| Factuality: against real-world facts | factual contradiction | a wrong inventor for a known invention |
| | factual fabrication | a claim that cannot be verified anywhere |
| Faithfulness: against the input or itself | instruction inconsistency | answering a question that was to be translated |
| | context inconsistency | a figure that differs from the supplied report |
| | logical inconsistency | a final result that does not follow from the steps |

![A tree. Hallucination splits into factuality, with factual contradiction and factual fabrication, and faithfulness, with instruction, context and logical inconsistency](figure:hallucination-taxonomy.svg "The two branches need different checks: one against the world, one against the input.")

The branch decides how an error can be found. Faithfulness can be tested by comparing the answer with the input. Factuality needs knowledge from outside.

## Why models hallucinate

**Pretraining.** The paper mentioned above argues that errors would arise even from training data without mistakes. Facts that follow no pattern, such as birthdays, cannot be derived from other facts. If a fifth of such facts occur only once in the training data, the authors expect a model at this stage to get at least a fifth of them wrong.[^1]

**Grading.** Further training is meant to reduce such errors, but most benchmarks mark an answer as right or wrong and give nothing for "I don't know". Under that rule a guess can only gain, so a model tuned to score well learns to guess. The authors propose stating a confidence threshold *t* in the question and deducting *t*/(1−*t*) points for a wrong answer, which makes guessing worthwhile only above that confidence.[^1]

![Expected score of a guess against the chance of being right. If a wrong answer costs nothing, the line is above zero everywhere. If it costs 1 point it crosses zero at 50 percent, and at 3 points at 75 percent](figure:hallucination-scoring.svg "With no penalty for wrong answers, guessing always beats admitting uncertainty.")

**Missing context.** A model knows its training data up to a cutoff and whatever is in the [[context-window|context window]]. Asked about a private document that it was not given, or an event after the cutoff, it has only the pattern of an answer to go on.

[[temperature|Temperature]] is not the root cause. A higher setting makes unlikely words more frequent, but at a low one a model repeats its most probable answer, which may be the wrong one.

## Reducing hallucinations

Anthropic's documentation lists prompt techniques and adds that they reduce hallucinations significantly without eliminating them, so critical information should always be validated.[^4]

| Technique | Idea |
|---|---|
| Permission to say "I don't know" | uncertainty becomes an acceptable answer[^4] |
| Quotes first | for long documents, extract word-for-word quotes, then work from them[^4] |
| A source for every claim | a claim without a supporting quote is withdrawn[^4] |
| Restriction to the documents | the model is told not to use general knowledge[^4] |
| Several runs compared | answers that disagree point to a guess[^4] |

**Supplying the facts.** The most direct remedy for missing knowledge is to put it into the prompt. [[retrieval-augmented-generation|Retrieval-augmented generation]] searches a document collection and adds the passages it finds; [[tool-use|tool use]] lets a model query a database or the web. The OpenAI and Georgia Tech authors cite several studies in which search and retrieval reduce hallucinations, and add two limits: the incentive to guess remains whenever the search yields no confident answer, and search may not help with miscalculation.[^1]

**Citations by the API.** A model that is merely asked for sources can invent those too. The citations feature of the Claude API extracts the cited text from the supplied documents itself, and the documentation guarantees that the pointers are valid.[^5] In a small test for this entry on 23 December 2026, with Claude Haiku 5.5 and Claude Opus 5.6, all 12 citations matched the document at the stated positions. A valid pointer shows where a passage stands; whether the passage supports the claim is a separate question.

## Detecting hallucinations

- **Comparison with the source.** Quotes can be searched for by a program, as in the example below. Whether a paraphrase is supported needs a person or a second model as judge.
- **Agreement between samples.** SelfCheckGPT, a method published in 2023, asks a model the same thing several times. Facts it knows tend to come out alike, while hallucinated ones diverge and contradict each other.[^6] A mistake that the model makes consistently passes this test.
- **Measurement over a test set.** [[evals|Evals]] with known answers show how often an application is wrong. If "I don't know" is scored better than a wrong answer, the measurement does not reward guessing.
- **A person in the loop.** Where an error is expensive, a [[human-in-the-loop|human approval]] step checks facts before anything is sent or changed.

## Example

The first part of this script checks whether the quotes that accompany five claims occur in the source. The claims are written into the script in place of a model's answer. The second part computes the expected score of a guess for three thresholds. It was run with Node.js 22.

```js
const source = `Refunds are available within 30 days of purchase.
Annual plans are refunded in proportion to the unused months.
Support answers by email on working days.`;

// Stand-in for a model's answer: each claim comes with the quote that is meant to support it.
const claims = [
  { claim: "You can get a refund within 30 days.", quote: "Refunds are available within 30 days of purchase." },
  { claim: "Annual plans are refunded pro rata.", quote: "Annual plans are refunded  in proportion to the unused months" },
  { claim: "Support is available by phone at weekends.", quote: "Support answers by phone at weekends." },
  { claim: "Refunds take 5 to 10 days to arrive.", quote: null },
  { claim: "Support answers within one working day.", quote: "Support answers by email on working days." },
];

const normalise = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
const haystack = normalise(source);

for (const { claim, quote } of claims) {
  const verdict = !quote ? "no quote: remove" : haystack.includes(normalise(quote)) ? "quote found" : "quote not in source: remove";
  console.log(`${verdict.padEnd(28)} ${claim}`);
}

// Expected score of guessing when the chance of being right is c; "I don't know" scores 0.
// A wrong answer costs t / (1 - t) points, so guessing pays only when c is above t.
const guess = (c, t) => c - (1 - c) * (t / (1 - t));
for (const t of [0, 0.5, 0.75]) {
  console.log(`t = ${t}:`, [0.2, 0.5, 0.8].map((c) => `c=${c} ${guess(c, t).toFixed(2)}`).join("  "));
}
```

Saved as an `.mjs` file and run, it prints:

```text
quote found                  You can get a refund within 30 days.
quote found                  Annual plans are refunded pro rata.
quote not in source: remove  Support is available by phone at weekends.
no quote: remove             Refunds take 5 to 10 days to arrive.
quote found                  Support answers within one working day.
t = 0: c=0.2 0.20  c=0.5 0.50  c=0.8 0.80
t = 0.5: c=0.2 -0.60  c=0.5 0.00  c=0.8 0.60
t = 0.75: c=0.2 -2.20  c=0.5 -1.00  c=0.8 0.20
```

Two claims are caught: one quote does not exist, and one claim has none. The last claim shows the limit of the method. Its quote is genuine, but it says nothing about "one working day", so the claim is unsupported all the same. In the second part, a guess with a 20 percent chance of being right is worth 0.20 points when errors are free, and costs 2.20 points when the threshold is 0.75.

## Common mistakes

- **Reading fluency as evidence.** Style is the same for true and false statements.
- **Asking the model whether it is sure, and stopping there.** The answer is generated in the same way as the first one.
- **Accepting a citation because it exists.** It has to say what the claim says.
- **Lowering the temperature as a cure.** That affects variation, not knowledge.
- **Forbidding an answer such as "not found".** A prompt or an output schema with no place for a missing value pushes the model to fill it. [[json-schema|JSON Schema]] can allow `null` for this.
- **Treating retrieved text as true.** A page can be wrong, or can carry [[prompt-injection|prompt injection]].

## History

| Date | Event |
|---|---|
| May 2020 | Maynez and colleagues measure intrinsic and extrinsic hallucinations in machine-written summaries.[^3] |
| February 2022 | A survey by Ji and colleagues reviews the problem across tasks of text generation.[^7] |
| March 2023 | SelfCheckGPT proposes detection by comparing samples.[^6] |
| November 2023 | Huang and colleagues publish the taxonomy of factuality and faithfulness for large language models.[^2] |
| September 2025 | Kalai and colleagues attribute persistent hallucination to grading that rewards guessing.[^1] |
