---
title: Tokens
slug: tokens
summary: Tokens are the units into which a language model's tokenizer splits text and other input before processing it; prompts, outputs, context limits, rate limits and prices of model APIs are all measured in them.
kind: term
ring: 2
category: Language models
aliases: [tokenizer, tokenizers, tokenization, tokenisation, token count, token counts, token counting]
related: [context-window, prompt-caching, usage-metering, system-prompt, large-language-model]
figure: tokens-split.svg
figure_caption: A tokenizer turns text into a sequence of vocabulary pieces.
sources:
  - title: Glossary (Tokens) - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/glossary
    read: 2026-12-10
  - title: Token counting - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/token-counting
    read: 2026-12-10
  - title: Context windows - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/context-windows
    read: 2026-12-10
  - title: Pricing - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/pricing
    read: 2026-12-10
  - title: Rate limits - Claude API Docs
    url: https://platform.claude.com/docs/en/api/rate-limits
    read: 2026-12-10
  - title: Neural Machine Translation of Rare Words with Subword Units (Sennrich, Haddow, Birch; arXiv:1508.07909)
    url: https://arxiv.org/abs/1508.07909
    read: 2026-12-10
  - title: Create a Message (response usage object) - Claude API Reference
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-10
updated: 2026-12-10
---

## Overview

A language model does not read characters or words directly. Before a prompt reaches the model, a tokenizer maps it to a sequence of entries from a fixed vocabulary, and the model's output is produced as a sequence of entries from the same vocabulary that is decoded back into text. Depending on the vocabulary, a token can stand for a whole word, part of a word, a single character or a byte.[^1]

For developers, tokens matter mostly as a unit of measure. A model's context window is stated in tokens, API prices are quoted per million input and output tokens, and rate limits on the Claude API count input tokens per minute and output tokens per minute alongside requests per minute.[^3][^4][^5] Every response reports how many tokens it consumed.[^7]

## How it works

### Subword vocabularies

Whole-word vocabularies cannot represent words they have never seen, and character-level ones produce very long sequences. Most current models therefore use subword units: frequent strings get a token of their own, and rare words are built from smaller pieces. Anthropic's glossary describes the trade-off: larger tokens make training and inference more efficient, while smaller ones let a model handle uncommon or new words.[^1]

One widely used way to build such a vocabulary is byte pair encoding (BPE), adapted for neural machine translation by Sennrich, Haddow and Birch in a paper first submitted in August 2015.[^6] The method starts from single characters, counts which adjacent pair occurs most often in a training corpus, merges that pair into a new symbol, and repeats until the vocabulary has the desired size. To tokenize new text, the learned merges are applied in the order they were learned.

![Five rows show the word lowest as it is merged step by step: l o w e s t, then l o we s t, then lo we s t, then lo we st, then lowe st](figure:tokens-bpe.svg "Each learned merge joins one adjacent pair; the order of merges is the vocabulary.")

### What gets counted

In a Claude API request, everything the model receives counts as input tokens: the system prompt, every message including tool results, images and documents, and the tool definitions. Output tokens include the visible answer and, when thinking is enabled, the thinking tokens, which are billed as output.[^3] With prompt caching, the input is reported in three fields (`input_tokens`, `cache_creation_input_tokens` and `cache_read_input_tokens`) whose sum is the total input.[^3]

### Counts differ between models

Token counts are a property of a tokenizer, not of the text. Anthropic states that Claude models from 4.7 onwards use a newer tokenizer that yields roughly 30 percent more tokens for the same text than earlier models, on which one token was about 3.5 English characters.[^1] The token counting documentation therefore advises recounting prompts against the model that will actually be used rather than reusing older counts.[^2]

| Quantity | Measured in tokens | Where it shows |
|---|---|---|
| Context window | input plus output of one request | model overview, error or stop reason when exceeded |
| Price | per million input / output tokens | pricing page, cost reports |
| Rate limit | input and output tokens per minute | `anthropic-ratelimit-*` response headers |
| Usage | per response | `usage` object of each response |

## Example

The Claude API offers a token counting endpoint, `POST /v1/messages/count_tokens`, that accepts the same structure as a message request and returns only the input token count. The following request and response shape is taken from the documentation (the request is not executed here); the documentation notes that the count is an estimate and that the endpoint is free to use but rate limited.[^2]

```json
{
  "model": "claude-opus-5-5",
  "system": "You are a scientist",
  "messages": [{ "role": "user", "content": "Hello, Claude" }]
}
```

```json
{ "input_tokens": 14 }
```

The mechanics of BPE can be shown without any API. The following self-contained script learns six merges from a toy corpus and applies them to two unseen words. Its vocabulary is tiny and unrelated to any production tokenizer.

```js
function mergePair(seq, [a, b]) {
  const out = [];
  for (let i = 0; i < seq.length; i++) {
    if (seq[i] === a && seq[i + 1] === b) { out.push(a + b); i++; }
    else out.push(seq[i]);
  }
  return out;
}

function learnMerges(words, count) {
  let seqs = words.map((w) => [...w]);
  const merges = [];
  while (merges.length < count) {
    const freq = new Map();
    for (const s of seqs)
      for (let i = 0; i < s.length - 1; i++) {
        const key = JSON.stringify([s[i], s[i + 1]]);
        freq.set(key, (freq.get(key) ?? 0) + 1);
      }
    if (freq.size === 0) break;
    let best = null;
    for (const [key, n] of freq) if (!best || n > best[1]) best = [key, n];
    const pair = JSON.parse(best[0]);
    merges.push(pair);
    seqs = seqs.map((s) => mergePair(s, pair));
  }
  return merges;
}

function tokenize(word, merges) {
  return merges.reduce((seq, pair) => mergePair(seq, pair), [...word]);
}

const corpus = ["lower", "lowest", "newer", "newest", "wider", "widest", "low", "new"];
const merges = learnMerges(corpus, 6);
console.log(merges.map(([a, b]) => a + b).join(" "));
console.log(tokenize("slowest", merges).join(" | "));
console.log(tokenize("renewer", merges).join(" | "));
```

Run with Node.js, it prints `we lo st ne lowe newe`, then `s | lowe | st`, then `r | e | newe | r`. The unseen word "slowest" is still covered, as three pieces.

## Common mistakes

- **Estimating tokens from characters or words.** Ratios such as characters per token depend on the language, the content and the tokenizer; a counting endpoint or the `usage` figures are the reliable source.[^1][^2]
- **Reusing counts across models.** A prompt measured on one model can be noticeably longer on a model with a different tokenizer, which changes cost and context fit.[^2]
- **Forgetting the parts that are not messages.** Tool definitions, the system prompt, images and documents count as input; thinking counts as output.[^3]
- **Reading `input_tokens` as the whole input.** With prompt caching, cached tokens are reported in separate fields.[^3]
- **Expecting exact counts in advance.** The counting endpoint returns an estimate that can differ slightly from the tokens actually used, and it may include tokens the provider adds that are not billed.[^2]
