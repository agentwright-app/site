---
title: Large language model
slug: large-language-model
summary: A large language model (LLM) is a neural network with very many parameters, trained on large amounts of text to predict the next token. It generates text one token at a time and, after further training, can follow instructions, answer questions and call tools.
kind: term
ring: 2
category: Language models
aliases: [LLM, LLMs, large language models, language model, language models]
related: [tokens, context-window, system-prompt, tool-use, stop-reason, streaming-responses]
figure: large-language-model-step.svg
figure_caption: Generation repeats one step: predict a distribution, pick a token, append it.
sources:
  - title: Glossary (LLM, Pretraining, RLHF, Fine-tuning, Temperature) - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/glossary
    read: 2026-12-11
  - title: Attention Is All You Need (Vaswani and others, arXiv:1706.03762)
    url: https://arxiv.org/abs/1706.03762
    read: 2026-12-11
  - title: Language Models are Few-Shot Learners (Brown and others, arXiv:2005.14165)
    url: https://arxiv.org/abs/2005.14165
    read: 2026-12-11
  - title: Scaling Laws for Neural Language Models (Kaplan and others, arXiv:2001.08361)
    url: https://arxiv.org/abs/2001.08361
    read: 2026-12-11
  - title: Training language models to follow instructions with human feedback (Ouyang and others, arXiv:2203.02155)
    url: https://arxiv.org/abs/2203.02155
    read: 2026-12-11
  - title: Training a Helpful and Harmless Assistant with Reinforcement Learning from Human Feedback (Bai and others, arXiv:2204.05862)
    url: https://arxiv.org/abs/2204.05862
    read: 2026-12-11
  - title: Models overview - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/models/overview
    read: 2026-12-26
  - title: API versions - Claude API Docs
    url: https://platform.claude.com/docs/en/api/versioning
    read: 2026-12-11
updated: 2026-12-26
publish: 2026-12-13
---

## Overview

Anthropic's glossary describes LLMs as language models with many parameters, trained on vast amounts of text, that can generate human-like text, answer questions and summarise information.[^1] "Large" refers to the number of parameters (the learned weights) and to the training data; there is no agreed threshold. GPT-3, described in May 2020, had 175 billion parameters, which its authors gave as ten times more than any earlier non-sparse language model.[^3]

For a developer, an LLM is usually reached through an API: the application sends text (and sometimes images or documents) and receives generated text, possibly including structured tool calls. Most of the practical behaviour of such APIs, from token-based prices to context limits and stop reasons, follows from how the model generates its output.

## How it works

### One token at a time

Models such as Claude are *autoregressive*: given the text so far, they predict the next piece of it.[^1] Text is split into [[tokens|tokens]], and at each step the model produces a probability for every token in its vocabulary. One token is chosen, appended to the input, and the step repeats, until the model emits an end marker or a length limit is reached. That is why output is priced and limited per token, why it can be streamed as it is produced, and why an API response reports whether it ended naturally or was cut off.

![Text so far feeds the model, which outputs a probability for each possible next token; one token is chosen and appended to the text, and the loop repeats until an end marker or the output limit](figure:large-language-model-loop.svg "The model sees its own output as input for the next step.")

The Transformer, an architecture proposed in June 2017, replaced recurrence with attention mechanisms and could be trained with more parallelism.[^2] GPT-3 used layers of this kind, in eight sizes from 125 million to 175 billion parameters.[^3] Empirical work published in January 2020 found that the training loss of language models falls as a power law of model size, data size and training compute, across more than seven orders of magnitude for some trends.[^4]

### From text predictor to assistant

| Stage | What the model learns | Source of the signal |
|---|---|---|
| Pretraining | to predict the next word of documents | a large unlabelled corpus of text[^1] |
| Supervised fine-tuning | to answer the way demonstrations do | examples of the desired behaviour[^5] |
| Reinforcement learning from human feedback (RLHF) | to prefer outputs people rank higher | human rankings of two or more outputs[^1][^5] |

The glossary notes that a pretrained model on its own is not inherently good at answering questions or following instructions; fine-tuning and RLHF make it useful for those tasks, and Claude is a model trained with RLHF to be a helpful assistant.[^1] The InstructGPT paper (March 2022) reported that making models bigger did not by itself make them follow a user's intent, and combined supervised demonstrations with RLHF to do so.[^5] Anthropic's own RLHF paper (April 2022) applied preference modelling and RLHF to train helpful and harmless assistants.[^6]

### Properties that matter in applications

- **No memory between requests.** The model works from its context window, which the glossary calls its working memory and distinguishes from the training data.[^1] In chat-style APIs, a conversation continues because the application sends the earlier turns again with each request.
- **A knowledge cutoff.** What the model knows comes from training data up to a date. On 26 December 2026 the documentation gave a reliable knowledge cutoff of October 2026 for Claude Opus 5.6 and Sonnet 5.6, and of June 2026 for Claude Fable 5.2 and Haiku 5.5.[^7] Later facts reach the model only through the prompt or tools.
- **Variable output.** Choosing tokens involves sampling. The glossary states that outputs are not fully deterministic even at temperature 0.[^1] The Claude API version `2026-10-21` removed the `temperature`, `top_p` and `top_k` request parameters altogether; a request that sends them under that version is rejected with a 400 error.[^8]
- **Fluent errors.** The glossary's description of an honest model, one that does not hallucinate or confabulate and acknowledges its uncertainty, names a failure that training aims to reduce:[^1] generated text can read as confident and still be wrong.

## Example

The following script imitates the generation loop with a hand-written table instead of a neural network. Each entry gives the probabilities of the next token after the last one; the loop picks a token, appends it, and stops at an end marker or at a token limit.

```js
const NEXT = {
  "<start>": { The: 0.6, A: 0.4 },
  The: { order: 0.7, invoice: 0.3 },
  A: { refund: 1.0 },
  order: { shipped: 0.8, is: 0.2 },
  invoice: { is: 1.0 },
  refund: { is: 1.0 },
  is: { late: 0.5, paid: 0.5 },
  shipped: { ".": 1.0 },
  late: { ".": 1.0 },
  paid: { ".": 1.0 },
  ".": { "<end>": 1.0 },
};

function generate({ maxTokens, pick }) {
  const out = [];
  let last = "<start>";
  while (out.length < maxTokens) {
    const next = pick(NEXT[last]);              // choose one token from a distribution
    if (next === "<end>") return { text: out.join(" "), stop: "end_turn" };
    out.push(next);
    last = next;                                 // the choice becomes input for the next step
  }
  return { text: out.join(" "), stop: "max_tokens" };
}

const greedy = (dist) => Object.entries(dist).sort((a, b) => b[1] - a[1])[0][0];
function seededSampler(seed) {
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  return (dist) => {
    let r = rand();
    for (const [token, p] of Object.entries(dist)) if ((r -= p) < 0) return token;
    return Object.keys(dist).at(-1);
  };
}

console.log(generate({ maxTokens: 10, pick: greedy }));
console.log(generate({ maxTokens: 2, pick: greedy }));
for (const seed of [1, 3, 4, 7]) console.log(seed, generate({ maxTokens: 10, pick: seededSampler(seed) }).text);
```

Run with Node.js 22, it prints:

```text
{ text: 'The order shipped .', stop: 'end_turn' }
{ text: 'The order', stop: 'max_tokens' }
1 The order shipped .
3 The order is paid .
4 The invoice is paid .
7 The order shipped .
```

Always taking the most likely token gives the same sentence each time; a limit of two tokens cuts it off, and the result says so, much as a real API reports a `max_tokens` [[stop-reason|stop reason]]. Sampling from the same table gives different sentences for different random seeds. A real model differs in scale, not in this outer loop: its table is computed by a network over the whole context, for a vocabulary of many thousands of tokens.

## Common mistakes

- **Treating the model as a database.** Its knowledge stops at a cutoff and is not looked up; current or private facts have to be supplied in the prompt or through tools.[^1][^7]
- **Expecting identical output for identical input.** Even settings meant to reduce randomness do not make outputs fully deterministic.[^1]
- **Assuming the model remembers earlier requests.** Each request stands alone; the application carries the history.
- **Measuring text in words.** Limits and prices are in tokens.
- **Using output without checks.** Fluent text can still be wrong; consequential output is checked by code or people.

## History

![Timeline: June 2017 Transformer; January 2020 scaling laws; May 2020 GPT-3 with 175 billion parameters; March 2022 InstructGPT; April 2022 Anthropic's RLHF assistant paper](figure:large-language-model-timeline.svg "Architecture, scale and then human feedback.")

| Date | Event |
|---|---|
| June 2017 | "Attention Is All You Need" proposes the Transformer.[^2] |
| January 2020 | "Scaling Laws for Neural Language Models" reports power-law relations between loss and size, data and compute.[^4] |
| May 2020 | "Language Models are Few-Shot Learners" introduces GPT-3, 175 billion parameters, tested on tasks given only as [[few-shot-prompting|a few examples in the prompt]].[^3] |
| March 2022 | InstructGPT fine-tunes GPT-3 with demonstrations and RLHF to follow instructions.[^5] |
| April 2022 | Anthropic publishes its RLHF work on helpful and harmless assistants.[^6] |
