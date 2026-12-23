---
title: "Summarizing documents longer than you want to send: chunk, summarize, combine"
description: "How to summarize long documents with Claude at a predictable cost: when one request with the whole document is fine, when to split it, chunking on headings instead of character counts, summarizing chunks in parallel on a small model, combining the partial summaries, keeping page references, and caching the result per document version."
date: 2027-01-27
slug: summarize-long-documents-claude-chunks
tags: [ai, llm, typescript, performance]
---

<p class="lede">Users upload a 300-page contract, a year of meeting notes, a long technical spec, and ask for a summary. Modern Claude models have large context windows, so often you can send the whole thing. Sometimes you should not: the cost per request is high, the answer gets slower, and the same document is summarized again for every question. This post covers both paths and the switch between them.</p>

## First: can you just send it?

If the document fits comfortably in the model's context window together with your prompt and the answer, one request is the simplest design and often the best summary, because the model sees everything at once. [Count the tokens](/blog/count-tokens-before-sending-claude/) first; the endpoint is free.

Send the whole document when:

- it fits with room to spare,
- it is summarized once (or the result is cached),
- the cost of one large request is acceptable for that plan.

For PDFs, Claude reads the file directly, including tables and layout; see [PDF uploads](/blog/pdf-uploads-claude-agent-files-api/).

## When to split

Split when the document does not fit, when one request would cost more than the plan allows, or when you want to use a smaller, cheaper model that has less context or does better on shorter inputs. Splitting is also the natural design if users ask many questions about many large documents: summaries per section become a reusable index.

## Chunk on structure, not character counts

Cutting every 10,000 characters splits sentences, tables and sections in half. Split on the document's own structure:

```ts
function chunkByHeadings(markdown: string, maxTokensPerChunk: number, countTokens: (s: string) => number) {
  const sections = markdown.split(/\n(?=#{1,3} )/);  // headings start a new section
  const chunks: string[] = [];
  let current = "";
  for (const s of sections) {
    if (current && countTokens(current + s) > maxTokensPerChunk) { chunks.push(current); current = ""; }
    current += (current ? "\n" : "") + s;
  }
  if (current) chunks.push(current);
  return chunks; // a single section larger than the limit still needs splitting by paragraph
}
```

Use a quick estimate (for example characters divided by four) inside the loop, and the real count only to check the final chunks. Keep each chunk's heading path and page numbers, so the summary can point back to the source.

## Summarize chunks in parallel, on a small model

Each chunk gets the same static prompt and its own text:

```ts
const CHUNK_PROMPT = `Summarize this section of a longer document for a reader who will combine several such summaries.
Keep: decisions, numbers, dates, names, obligations, open questions. Drop: examples, repetition.
Write at most 150 words. Start with the section title. Keep page references like (p. 12).`;

const partials = await Promise.all(chunks.map((c) =>
  client.messages.create({ model: "claude-haiku-5-5", max_tokens: 400, system: CHUNK_PROMPT, messages: [{ role: "user", content: c.text }] })));
```

- The prompt is identical for every chunk, so it caches.
- Limit concurrency (for example 5 at a time) so one large upload does not use all your rate limit.
- A small model is usually enough for section summaries; save the larger model for the final combine step, where judgment matters.
- If the result is not needed right away, the [Message Batches API](/blog/message-batches-claude-background-jobs/) halves the cost.

## Combine

Send the partial summaries, in order, to one final request:

```ts
const combined = await client.messages.create({
  model: "claude-sonnet-5-6",
  max_tokens: 1500,
  system: "Combine these section summaries into one summary of the whole document. Lead with the five most important points. Keep page references. Do not add facts that are not in the summaries.",
  messages: [{ role: "user", content: partials.map((p, i) => `<section n="${i + 1}">${text(p)}</section>`).join("\n") }],
});
```

If there are too many partial summaries for one request, combine in groups first, then combine the group results. Two levels are enough for almost any document.

## What you lose, and how to limit it

A chunked summary only knows what each section summary kept. Connections across sections (a definition on page 3 that changes the meaning of a clause on page 140) can get lost. Two mitigations:

- Ask chunk summaries to keep definitions and cross-references explicitly.
- For questions rather than summaries, retrieve the relevant original sections and answer from them, instead of answering from the summary. Summaries are for overview; the source is for detail.

## Cache by document version

A summary of the same file is the same summary. Store it keyed by a hash of the document's content and the prompt version, and reuse it for every user question about that document. When the user uploads a new version, the hash changes and a new summary is made. Meter the summary once, against the user who uploaded, like any [model call](/blog/meter-claude-api-costs-per-user-nextjs/).

## Summary

- If the document fits, one request is simplest; count tokens first.
- Split when it does not fit, costs too much, or will be queried often.
- Chunk on headings and paragraphs; keep heading paths and page numbers.
- Summarize chunks in parallel with a static prompt on a small model.
- Combine with a stronger model; group first if there are many parts.
- Use summaries for overview and original sections for detailed questions.
- Cache summaries by content hash and prompt version.

<!-- site-only -->

*Agentwright Starter meters every model call made through `runAgent` (`lib/agent/loop.ts`, `lib/billing/metering.ts`) and has price rows for Haiku, Sonnet and Opus, so a summary pipeline that mixes models is metered per call. Chunking and document summaries are not included. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
