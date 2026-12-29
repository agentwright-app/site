---
title: Retrieval-augmented generation
slug: retrieval-augmented-generation
summary: Retrieval-augmented generation (RAG) is a technique in which a program searches a collection of documents and puts the best matches into a model's prompt. The model then answers from the supplied text instead of relying only on what it learned in training, which allows current or private information and makes sources traceable.
kind: term
ring: 2
category: Agent architecture
aliases: [RAG, retrieval augmented generation]
related: [hallucination, context-window, prompt-caching, tool-use, citations]
figure: retrieval-augmented-generation-box.svg
figure_caption: Search first, then generate from what was found.
sources:
  - title: "Lewis et al.: Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks (arXiv:2005.11401)"
    url: https://arxiv.org/abs/2005.11401
    read: 2026-12-29
  - title: Introducing Contextual Retrieval - Anthropic
    url: https://www.anthropic.com/engineering/contextual-retrieval
    read: 2026-12-29
  - title: "Karpukhin et al.: Dense Passage Retrieval for Open-Domain Question Answering (arXiv:2004.04906)"
    url: https://arxiv.org/abs/2004.04906
    read: 2026-12-29
  - title: "Robertson and Zaragoza: The Probabilistic Relevance Framework: BM25 and Beyond"
    url: https://www.staff.city.ac.uk/~sbrp622/papers/foundations_bm25_review.pdf
    read: 2026-12-29
  - title: "Cormack et al.: Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods"
    url: https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf
    read: 2026-12-29
  - title: Embeddings - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/embeddings
    read: 2026-12-29
  - title: Search results - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/search-results
    read: 2026-12-29
  - title: "Liu et al.: Lost in the Middle: How Language Models Use Long Contexts (arXiv:2307.03172)"
    url: https://arxiv.org/abs/2307.03172
    read: 2026-12-29
  - title: LLM08:2025 Vector and Embedding Weaknesses - OWASP
    url: https://genai.owasp.org/llmrisk/llm082025-vector-and-embedding-weaknesses/
    read: 2026-12-29
  - title: Citations - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/citations
    read: 2026-12-29
updated: 2026-12-31
publish: 2026-12-31
---

## Overview

A [[large-language-model|language model]] knows only what was in its training data and what is in its prompt. A company's contracts or yesterday's price list are in neither. Retrieval-augmented generation closes the gap at the time of the question: a search finds the passages that seem relevant, the application adds them to the prompt, and the model writes an answer from them.

The name comes from a paper by Patrick Lewis and others, first posted on 22 May 2020.[^1] Their system combined a text generator with a searchable index of Wikipedia and trained the generator together with the part that encodes the question, while the index stayed fixed.[^1] In current usage the term is broader and covers any pipeline that retrieves first and generates afterwards, usually with an unmodified model behind an API.

Retrieval is not always needed. Anthropic's guide on the subject says that a knowledge base of less than 200,000 tokens, about 500 pages, can simply be included in the prompt, where [[prompt-caching|prompt caching]] lowers the cost of repeating it.[^2]

## How it works

The work falls into two phases. Indexing happens ahead of time and again whenever documents change; retrieval and generation happen for every question.

![Two rows. Indexing: documents, chunks, index. Per question: question, search, prompt with the best chunks, model, answer.](figure:retrieval-augmented-generation-pipeline.svg "The index is built ahead of time and searched for every question.")

**Chunking.** Documents are split into passages, because a search should return the relevant paragraph rather than a whole manual. Anthropic's guide describes chunks of usually no more than a few hundred tokens and notes that chunk size, boundaries and overlap affect the result.[^2] A chunk can lose its meaning when it is cut from its document: a sentence saying that revenue grew by 3% does not say whose revenue or when. The guide's *contextual retrieval* has a model write a short explanation for each chunk, which is placed in front of it before indexing.[^2]

**Search.** Three approaches are common:

| Approach | Matches on | Strength | Weakness |
|---|---|---|---|
| Keyword, such as BM25 | shared words, weighted by rarity | exact names, codes and identifiers | misses other words for the same thing |
| Embedding | closeness of numeric vectors that represent meaning | paraphrases | can miss exact identifiers |
| Hybrid | both, with the rankings merged | covers both cases | two indexes to maintain |

BM25 scores a passage by how often the query's words occur in it, with diminishing returns for repetition, a correction for length, and more weight for rare words.[^4] An embedding model turns a text into a list of numbers, so that texts with similar meaning lie close together. Anthropic does not offer an embedding model of its own, and its documentation uses Voyage AI as an example provider.[^6] In the dense passage retrieval paper of April 2020, embeddings trained for the task beat a strong BM25 system by 9 to 19 percentage points in top-20 passage retrieval accuracy on most of the datasets tested.[^3] Keyword search keeps its place for queries such as an error code, where the exact string matters.[^2]

Rankings from two searches can be merged by position alone. Reciprocal rank fusion gives each passage the sum of 1 / (60 + rank) over the lists in which it appears.[^5]

**Reranking.** A first search is fast and rough. A reranking model then scores each candidate against the question, and only the best go into the prompt. In Anthropic's experiments the first step returned 150 chunks and the reranker kept 20.[^2] The share of relevant passages missing from the top 20 fell at each stage:[^2]

![Bar chart of retrieval failure rates: embeddings 5.7 percent, contextual embeddings 3.7, with contextual BM25 2.9, with reranking 1.9.](figure:retrieval-augmented-generation-failure-rate.svg "Top-20 retrieval failure rate in Anthropic's experiments of September 2024.")

These are one company's figures for its own test collections, not a prediction for others.

**Generation.** The chosen passages are placed in the prompt with an instruction to answer from them and to say when they are not enough. More passages raise the chance that the right one is included, but they also use up the [[context-window|context window]] and can distract the model.[^2] Position can matter as well: a 2023 study found that the models it tested often used information best at the beginning or the end of a long input.[^8]

**Citing sources.** An answer is easier to check when each statement points to a passage. The Claude API accepts passages as `search_result` blocks, which carry a source, a title and text, and can return [[citations|citations]] to them.[^7][^10] The blocks can be sent in a user message or returned by a [[tool-use|tool]]. In the second form the model decides when to search and with which words.

## Example

The script contains a small BM25 index over five passages and a function that assembles a prompt. It needs no packages and no API key, and was run with Node.js 22. The formula follows the survey by Robertson and Zaragoza,[^4] with 1 added inside the logarithm so that common words cannot score below zero.

```js
const chunks = [
  { id: "billing#1", text: "Refunds are issued within 14 days of purchase. Contact support with the invoice number." },
  { id: "billing#2", text: "Plans renew monthly. A cancelled plan stays active until the end of the paid period." },
  { id: "errors#1", text: "Error code TS-999 means the upload exceeded the size limit of 25 MB." },
  { id: "errors#2", text: "Error code TS-104 means the session expired. Sign in again." },
  { id: "security#1", text: "Two-factor sign in can be required for every member of a workspace." },
];
const tokenize = (s) => s.toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [];

function createIndex(chunks, { k1 = 1.2, b = 0.75 } = {}) {
  const docs = chunks.map((c) => ({ ...c, terms: tokenize(c.text) }));
  const avgLength = docs.reduce((n, d) => n + d.terms.length, 0) / docs.length;
  const df = new Map(); // in how many chunks does each term occur?
  for (const d of docs) for (const t of new Set(d.terms)) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t) => Math.log(1 + (docs.length - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));

  return (query, topK = 2) => docs
    .map((d) => {
      let score = 0;
      for (const t of new Set(tokenize(query))) {
        const tf = d.terms.filter((x) => x === t).length;
        score += idf(t) * tf / (k1 * (1 - b + b * d.terms.length / avgLength) + tf);
      }
      return { id: d.id, text: d.text, score };
    })
    .filter((d) => d.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, topK);
}

function buildPrompt(question, hits) {
  const documents = hits.map((h) => `<document id="${h.id}">\n${h.text}\n</document>`).join("\n");
  return `${documents}\n\nAnswer from the documents above and name the id you used. ` +
    `If they do not contain the answer, say so.\n\nQuestion: ${question}`;
}

const search = createIndex(chunks);
for (const q of ["What does TS-999 mean?", "When does a cancelled plan end?", "Can I get my money back?"]) {
  console.log(q, "->", search(q).map((h) => `${h.id} ${h.score.toFixed(2)}`).join(", ") || "nothing found");
}
console.log("\n" + buildPrompt("What does TS-999 mean?", search("What does TS-999 mean?", 1)));
```

```text
What does TS-999 mean? -> errors#1 0.63
When does a cancelled plan end? -> billing#2 2.14, security#1 0.41
Can I get my money back? -> security#1 0.65

<document id="errors#1">
Error code TS-999 means the upload exceeded the size limit of 25 MB.
</document>

Answer from the documents above and name the id you used. If they do not contain the answer, say so.

Question: What does TS-999 mean?
```

The first question shows the strength of keyword search and the third its weakness. The passage about refunds does not contain "money" or "back", so it is not found, and a passage about two-factor sign-in is returned only because it contains "can". An embedding search would be expected to handle such a paraphrase better.

The prompts for the first and third questions were also sent to Claude Opus 5.6, Claude Sonnet 5.6 and Claude Haiku 5.5 on 29 December 2026, once each. All three explained the error code and named `errors#1`. For the third, all three said that the documents did not contain the answer, which is what the prompt asks for. The user still got no answer although the collection held one: the fault lay in the retrieval, and no prompt could repair it.

## Failure modes

- **The passage was not found.** Wording, chunk boundaries or missing documents are typical causes. Measuring retrieval separately from the answers shows which half failed.
- **The passage was found but not used well.** It may be buried among irrelevant ones, or contradict another.
- **The answer goes beyond the passages.** Retrieval reduces [[hallucination|hallucination]] but does not exclude it.
- **The index is out of date.** The original paper showed how strongly answers follow the index: asked about world leaders, the system was right in 70% of cases when index and leaders were both from 2016, but in only 4% when the index from 2016 was asked about the leaders of 2018.[^1]
- **The wrong person sees the passage.** In a store shared by several customers, passages of one can surface in the answers for another. OWASP recommends permission-aware stores and strict partitioning.[^9]
- **The passage contains instructions.** Retrieved text is untrusted input and a route for [[prompt-injection|prompt injection]]. OWASP also lists poisoned documents among the risks.[^9]

## Common mistakes

- **Building a pipeline for a small collection.** A few dozen pages may fit into the prompt.
- **Using embeddings alone.** Product codes and names are often better served by keyword search.
- **Filtering by permission after generation.** Access has to be checked before a passage reaches the prompt.
- **Judging only the final answer.** A test set of questions with their known passages allows retrieval to be scored on its own; see [[evals|evals]].
- **Passing an empty result silently.** The Claude documentation recommends a plain text block such as "No results found." when a search returns nothing.[^7]
