---
title: Temperature
slug: temperature
summary: "Temperature is a sampling setting that controls how random a language model is when it picks the next token. Low values favour the most likely tokens; high values spread the choice over less likely ones."
kind: term
ring: 2
category: Language models
aliases: [sampling temperature, temperature sampling, top_p, top_k, top-p sampling, top-k sampling, nucleus sampling]
related: [large-language-model, tokens, evals, hallucination, structured-outputs, chain-of-thought]
figure: temperature-shapes.svg
figure_caption: "The same scores at three temperatures: the order stays, the gaps change."
sources:
  - title: "Glossary (Temperature) - Claude API Docs"
    url: https://platform.claude.com/docs/en/about-claude/glossary
    read: 2026-12-23
  - title: "Distilling the Knowledge in a Neural Network - Hinton, Vinyals, Dean (arXiv:1503.02531)"
    url: https://arxiv.org/abs/1503.02531
    read: 2026-12-23
  - title: "The Curious Case of Neural Text Degeneration - Holtzman et al. (arXiv:1904.09751)"
    url: https://arxiv.org/abs/1904.09751
    read: 2026-12-23
  - title: "Hierarchical Neural Story Generation - Fan, Lewis, Dauphin (arXiv:1805.04833)"
    url: https://arxiv.org/abs/1805.04833
    read: 2026-12-23
  - title: "Migrating to API version 2026-10-21 - Claude API Docs"
    url: https://platform.claude.com/docs/en/api/migration-2026-10-21
    read: 2026-12-23
  - title: "API versions - Claude API Docs"
    url: https://platform.claude.com/docs/en/api/versioning
    read: 2026-12-23
  - title: "Claude Developer Platform release notes - Claude API Docs"
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-23
  - title: "Defeating Nondeterminism in LLM Inference - Thinking Machines Lab"
    url: https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/
    read: 2026-12-23
updated: 2026-12-26
publish: 2026-12-26
---

## Overview

A [[large-language-model|large language model]] does not produce a word directly. At each step it gives every [[tokens|token]] in its vocabulary a score, the scores become probabilities, and one token is drawn. Temperature acts between the scores and the probabilities. It does not change what the model has learned or the order in which it ranks the tokens, only how strongly the top of the ranking is preferred.

The glossary of the Claude documentation describes the effect on text: higher temperatures lead to more creative and diverse outputs, lower ones to more conservative outputs that stick to the most probable phrasing.[^1] The setting was long a standard parameter of model APIs. Newer Claude models no longer accept it, as described below.

## How it works

### The formula

The scores are called *logits*. The softmax function turns them into probabilities that add up to 1, and temperature *T* divides each logit first:[^2]

`p(i) = exp(z(i) / T) / sum over j of exp(z(j) / T)`

- At **T = 1** the probabilities are the model's own.[^2]
- **Below 1** the differences between the scores grow, and probability moves to the most likely tokens.[^3]
- **Above 1** the distribution becomes softer, that is, flatter.[^2]
- **At 0** the formula would divide by zero. Temperature 0 is understood as always taking the most probable token, called *greedy* sampling.[^8]

![Five steps from top to bottom: logits, divide by T, softmax, top-k or top-p, draw one token; the drawn token is added to the text and the steps repeat](figure:temperature-pipeline.svg "Temperature is one step between the model's scores and the random draw.")

### Top-k and top-p

Even at T = 1 a large vocabulary holds many very unlikely tokens, and over a long text one of them is drawn now and then. Two further settings cut off this tail before the draw, then rescale what remains:

| Setting | Keeps | Set size |
|---|---|---|
| top-k | the *k* most probable tokens[^3] | fixed |
| top-p, or nucleus sampling | the smallest set of most probable tokens whose probabilities together reach *p*[^3] | grows and shrinks with the distribution[^3] |

The paper that introduced nucleus sampling argues that a fixed *k* fits badly: in some contexts hundreds of continuations are reasonable, in others only one or two.[^3] Temperature reshapes the whole distribution, while the other two truncate it, and they can be combined.

![Bars for five tokens at T = 1: 65.7, 24.2, 8.9, 1.2 and 0.1 percent. top_k = 2 keeps the first two; top_p = 0.9 keeps the first three](figure:temperature-truncation.svg "Top-k counts tokens; top-p counts probability.")

### What the choice does to text

Lower is not simply better. The same paper reports that lowering the temperature improves quality at the cost of diversity, and in its own measurements on GPT-2 temperatures below 0.9 severely increased repetition loops.[^3] Pure sampling from the full distribution had the opposite fault, drifting into incoherent text.[^3] An earlier paper on story generation gave the reason for truncating: completely random sampling can introduce very unlikely words, which damage what follows because the model has not seen such mistakes in training.[^4] These results describe models of their time; how much the setting matters for a given model is a question for [[evals|evals]].

### Temperature 0 is not a guarantee

Greedy sampling is deterministic in theory, but hosted models are not in practice. The Claude glossary says that results are not fully deterministic even at temperature 0, and that identical inputs can give different outputs.[^1] One published study sampled an open model 1,000 times at temperature 0 with the same prompt and got 80 different completions. It traced the differences to batching: the result of a computation can depend slightly on how many other requests are processed with it, and that varies with the server's load.[^8] A small test may not show this: in one made for this entry on 23 December 2026, Claude Sonnet 4.6 at temperature 0 returned the same 1,000-token answer 20 times out of 20.

Temperature 0 also says nothing about truth. The most probable answer can be a [[hallucination|hallucination]], and at low temperature the same wrong answer simply comes back more reliably.

## In the Claude API

| Models | API version `2023-06-01` | API version `2026-10-21` |
|---|---|---|
| Claude 4.7 and later | only the default value is accepted[^5] | the parameter is removed: 400 error[^5][^6] |
| models that accept other values, such as Claude Sonnet 4.6 | other values work[^5] | the parameter is removed: 400 error[^5][^6] |

The change covers `temperature`, `top_p` and `top_k`. In version `2026-10-21` even the default value is refused. Without the parameters a request samples with the defaults, including a temperature of 1.0, and the migration guide says that no other setting replaces a lowered temperature.[^5]

Tests made for this entry on 23 December 2026 agree. Claude Opus 5.6 refused a temperature of 0.2 under the older version with the message "`temperature` is deprecated for this model", accepted 1, and refused even 1 under the newer version. For `top_p` it accepted 0.99 and refused 1. Claude Opus 4.7, Claude Sonnet 5.6 and Claude Haiku 5.5 behaved the same way. Claude Sonnet 4.6 under the older version still showed the classic effect: asked 20 times to invent a name for a small coffee shop, it gave one name 20 times at temperature 0, and between five and eight different names in each of four rounds at temperature 1.

Where the setting is unavailable, the goals people used it for are reached in other ways. [[structured-outputs|Structured outputs]] fix the form of an answer, precise instructions and examples ([[few-shot-prompting|few-shot prompting]]) narrow its content, and a request for several different options produces variety within one answer.

## Example

The script computes the probabilities for five made-up scores, applies top-k and top-p, and draws 1,000 tokens at three temperatures. A seeded random generator makes the run repeatable. It needs no model and was run with Node.js 22.

```js
const tokens = ["blue", "clear", "grey", "falling", "cheese"];
const logits = [5.0, 4.0, 3.0, 1.0, -2.0];           // made-up scores for the next token

function softmax(z, T) {
  const top = Math.max(...z);                         // subtracting the maximum avoids overflow
  const e = z.map((x) => Math.exp((x - top) / T));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / sum);
}

// Keep the k most likely tokens, or the smallest set whose probabilities reach p; then rescale.
function truncate(probs, { k = Infinity, p = 1 }) {
  const order = probs.map((q, i) => [q, i]).sort((a, b) => b[0] - a[0]);
  const kept = new Set();
  let mass = 0;
  for (const [q, i] of order) {
    if (kept.size >= k || mass >= p) break;
    kept.add(i);
    mass += q;
  }
  return probs.map((q, i) => (kept.has(i) ? q / mass : 0));
}

function rng(seed) {                                  // small seeded generator, so runs repeat
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function sample(probs, random) {
  let r = random();
  for (let i = 0; i < probs.length; i++) if ((r -= probs[i]) < 0) return i;
  return probs.length - 1;
}

const row = (label, values) => console.log(label.padEnd(20) + values.map((v) => String(v).padStart(9)).join(""));
row("", tokens);
for (const T of [0.2, 0.5, 1, 2]) row(`T = ${T}`, softmax(logits, T).map((q) => q.toFixed(3)));
row("T = 1, top_k = 2", truncate(softmax(logits, 1), { k: 2 }).map((q) => q.toFixed(3)));
row("T = 1, top_p = 0.9", truncate(softmax(logits, 1), { p: 0.9 }).map((q) => q.toFixed(3)));

for (const T of [0.2, 1, 2]) {
  const random = rng(7), counts = tokens.map(() => 0), probs = softmax(logits, T);
  for (let n = 0; n < 1000; n++) counts[sample(probs, random)]++;
  row(`1000 draws, T = ${T}`, counts);
}
```

Saved as an `.mjs` file and run, it prints:

```text
                         blue    clear     grey  falling   cheese
T = 0.2                 0.993    0.007    0.000    0.000    0.000
T = 0.5                 0.867    0.117    0.016    0.000    0.000
T = 1                   0.657    0.242    0.089    0.012    0.001
T = 2                   0.467    0.283    0.172    0.063    0.014
T = 1, top_k = 2        0.731    0.269    0.000    0.000    0.000
T = 1, top_p = 0.9      0.665    0.245    0.090    0.000    0.000
1000 draws, T = 0.2       992        8        0        0        0
1000 draws, T = 1         626      264       97       12        1
1000 draws, T = 2         425      308      182       70       15
```

At T = 0.2 the first token, "blue", is drawn in 992 of 1,000 cases. At T = 2 it is still the most frequent, but fewer than half the draws pick it, and "cheese" appears 15 times. In the top-k and top-p rows the removed tokens have probability 0 and the others have been scaled up to add to 1 again.

## Common mistakes

- **Expecting identical output at 0.** Hosted inference can still vary.[^1][^8]
- **Using a low temperature to make answers true.** It makes them more predictable, not more accurate.
- **Sending the parameter to every model.** Recent Claude models and API versions answer with a 400 error.[^5]
- **Changing temperature, top-p and top-k together.** Their effects overlap, so it is hard to tell which one helped. Claude Opus 4.1 accepted `temperature` or `top_p`, but not both.[^7] Claude Sonnet 4.6 and Claude Opus 4.6 refused the pair in the same way in the tests.
- **Testing an application once.** With sampling, one good answer proves little; repeated runs show how often it is good.

## History

| Date | Event |
|---|---|
| March 2015 | Hinton, Vinyals and Dean use a raised softmax temperature to transfer knowledge from a large network to a small one.[^2] |
| May 2018 | Fan and colleagues generate stories by sampling from the 10 most likely tokens and tune a temperature.[^4] |
| April 2019 | Holtzman and colleagues propose nucleus sampling.[^3] |
| 21 October 2026 | Claude API version `2026-10-21` removes `temperature`, `top_p` and `top_k`.[^6][^7] |
