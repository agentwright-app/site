---
title: Citations (Claude API)
slug: citations
summary: Citations are a Claude API feature that links parts of an answer to the exact passages of the supplied documents. The API returns the quoted text and its position as structured data next to the answer, so that an application can show and check sources without asking the model to write them.
kind: term
ring: 1
category: Claude API
aliases: [citations feature, Claude citations]
related: [hallucination, retrieval-augmented-generation, web-search-tool, structured-outputs, prompt-caching]
figure: citations-box.svg
figure_caption: Each citation points from a piece of the answer to a passage.
sources:
  - title: Citations - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/citations
    read: 2026-12-29
  - title: Search results - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/search-results
    read: 2026-12-29
  - title: Structured outputs - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
    read: 2026-12-29
  - title: Prompt caching - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
    read: 2026-12-29
  - title: Claude Platform release notes
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-29
updated: 2027-01-02
publish: 2027-01-02
---

## Overview

A model can be asked in the prompt to quote its sources, but the quotes are then ordinary generated text and can be wrong. With the citations feature, the API splits the supplied documents into passages and returns references to them as separate fields. The documentation states that the citations are guaranteed to contain valid pointers to the supplied documents.[^1] This concerns the pointer, not the reasoning: whether the passage supports the statement still has to be judged.

In a test on 29 December 2026, 70 of 70 citations of plain text documents returned by Claude Opus 5.6, Claude Sonnet 5.6 and Claude Haiku 5.5 matched the document text at the given position. The other tests mentioned in this entry were made on the same day; they record what was observed and are not a guarantee.

## How it works

Citations are switched on for each document in the request with `"citations": {"enabled": true}`. They have to be on for all documents of a request or for none.[^1] In the tests, a mixture was rejected with status 400.

The answer comes back as several `text` blocks. A block that rests on a source has a `citations` list, and each item contains the quoted passage in `cited_text`, the number of the document, its title and a position.[^1] Joined in order, the blocks form the complete answer.

![A document split into numbered sentences on the left, answer blocks on the right; two blocks point to the sentences they rest on, connecting words have no citation.](figure:citations-blocks.svg "The answer arrives in blocks, and only blocks that rest on a passage carry citations.")

**Location types.** The form of the position depends on the source:[^1][^2]

| Source | Type | Position | Counted from |
|---|---|---|---|
| Plain text document | `char_location` | `start_char_index`, `end_char_index` | 0 |
| PDF | `page_location` | `start_page_number`, `end_page_number` | 1 |
| Custom content document | `content_block_location` | `start_block_index`, `end_block_index` | 0 |
| `search_result` block | `search_result_location` | block indexes, plus `source` and `search_result_index` | 0 |
| [[web-search-tool|Web search]] | `web_search_result_location` | URL and title | – |

End values are exclusive, so a citation of page 2 has the end page 3.[^1] The tests confirmed the first four rows on all three models.

**Passages.** Plain text and PDFs are divided into sentences automatically. Custom content is not divided further, so the application sets the smallest citable unit itself.[^1] That suits lists, transcripts and the chunks of a [[retrieval-augmented-generation|retrieval system]]. Images inside a PDF cannot be cited, nor can a scanned PDF without extractable text.[^1] The optional `title` and `context` fields of a document are shown to the model but are not citable.[^1]

**Streaming.** In a [[streaming-responses|streamed response]] each citation arrives in a `citations_delta` event, which belongs to the current text block.[^1]

## Tokens and caching

The quoted `cited_text` does not count as output, and it does not count as input when the answer is sent back in a later turn.[^1] In a test with Claude Opus 5.6, an answer that cited a passage of 7,394 characters used 36 output tokens.

The input grows, because the documents are marked up for the feature. The documentation speaks of a slight increase.[^1] Measured with the token-counting endpoint for Claude Opus 5.6, the increase depended strongly on the text:

| Document | Off | On |
|---|---|---|
| 2 short sentences | 87 | 840 |
| 33 sentences of prose | 1,258 | 2,587 |
| the same prose five times, 165 sentences | 6,086 | 9,847 |
| the 165 sentences as custom content in 5 blocks | 6,077 | 6,878 |

![Bar chart of input tokens for the same prose: 6,086 without citations, 9,847 with sentence citations, 6,878 with five custom blocks.](figure:citations-tokens.svg "Input tokens for the same 165 sentences, counted for Claude Opus 5.6 on 29 December 2026.")

Fewer, larger passages cost less and give coarser references.

Source documents can be cached with [[prompt-caching|prompt caching]] by setting `cache_control` on the document; the citation blocks of an answer cannot be cached themselves.[^1] Switching citations on or off changes the start of the prompt and invalidates the cache for the system prompt and messages.[^4]

## Structured outputs

Citations need text and references to alternate, which conflicts with a strict JSON format. The documentation says that a request combining enabled citations with `output_config.format` returns a 400 error.[^1][^3] The tests on Claude Opus 5.6, Claude Sonnet 5.6 and Claude Haiku 5.5 agreed for `document` blocks. For `search_result` blocks they did not: the request succeeded on all three models, and the JSON simply contained no citations. The documentation describes that outcome only for web search.[^3] An application should rely on neither behaviour and keep the two features in separate requests.

To obtain fields with sources, the documentation suggests asking for one field per line, so that each value becomes a cited text block.[^1] With such a prompt, all three models returned a citation for both requested fields. A prompt that asks only for JSON may return few or no citations.[^1] Most test runs with such a prompt returned none; one run on Claude Opus 5.6 and one on Claude Haiku 5.5 returned some.

## Example

The function turns a response into text with numbered notes and checks every position against the document. The response is a stand-in in the documented shape, so the script runs without an API key. It was run with Node.js 22.

```js
function toFootnotes(response, documents) {
  const notes = [];
  let text = "";
  for (const block of response.content) {
    if (block.type !== "text") continue;
    text += block.text;
    for (const c of block.citations ?? []) {
      if (c.type !== "char_location") continue;           // other source types have other fields
      const source = [...documents[c.document_index]];     // code points, not UTF-16 units
      const found = source.slice(c.start_char_index, c.end_char_index).join("");
      if (found !== c.cited_text) throw new Error("citation does not match its document");
      let n = notes.findIndex((x) => x.document_index === c.document_index
        && x.start_char_index === c.start_char_index) + 1;
      if (!n) n = notes.push(c);
      text += ` [${n}]`;
    }
  }
  const list = notes.map((c, i) => `[${i + 1}] ${c.document_title}: "${c.cited_text.trim()}"`);
  return [text, ...list].join("\n");
}

const documents = ["\u{1F33F} Care sheet. Water the fern twice a week. Keep it out of direct sun."];
const cite = (cited_text, start_char_index, end_char_index) => ({
  type: "char_location", cited_text, document_index: 0, document_title: "Fern care",
  start_char_index, end_char_index,
});
const response = { stop_reason: "end_turn", content: [ // stands in for an API response
  { type: "text", text: "The fern needs water twice a week",
    citations: [cite("Water the fern twice a week. ", 14, 43)] },
  { type: "text", text: " and should stay out of direct sun",
    citations: [cite("Keep it out of direct sun.", 43, 69)] },
  { type: "text", text: "." },
] };
console.log(toFootnotes(response, documents));
console.log("UTF-16 slice:", JSON.stringify(documents[0].slice(14, 43)));
```

```text
The fern needs water twice a week [1] and should stay out of direct sun [2].
[1] Fern care: "Water the fern twice a week."
[2] Fern care: "Keep it out of direct sun."
UTF-16 slice: " Water the fern twice a week."
```

The last line shows a detail that the tests brought to light. The positions count Unicode characters (code points), while JavaScript strings count UTF-16 units, in which an emoji takes two. A plain `slice` is then off by one for each such character in front of the passage. Splitting the string with `[...text]` avoids this. All three models behaved this way.

The same document can be sent to the real API. The request needs an API key in `ANTHROPIC_API_KEY` and is billed.

```bash
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "content-type: application/json" \
  -d '{
    "model": "claude-haiku-5-5",
    "max_tokens": 300,
    "messages": [{"role": "user", "content": [
      {"type": "document", "title": "Fern care",
       "source": {"type": "text", "media_type": "text/plain",
         "data": "🌿 Care sheet. Water the fern twice a week. Keep it out of direct sun."},
       "citations": {"enabled": true}},
      {"type": "text", "text": "How do I care for the fern?"}
    ]}]
  }'
```

On 29 December 2026 it returned the positions 14 to 43 and 43 to 69, the same as in the stand-in.

## Common mistakes

- **Reading only the first text block.** The answer is spread over several blocks.
- **Dropping the citations when storing an answer.** The positions cannot be reconstructed from the text alone.
- **Taking a citation as proof.** The passage exists, but it may not support the claim, and the document itself may be wrong. See [[hallucination|hallucination]].
- **Expecting a citation for every sentence.** Statements that do not rest on a passage come without one.
- **Putting citable facts into `context`.** The model can read them but cannot cite them.[^1]
- **Changing the document after the request.** Positions refer to the text exactly as it was sent.

## History

Citations were released in the Claude API on 23 January 2025, together with plain text and custom content documents.[^5] `search_result` blocks left beta on the Claude API on 8 August 2025.[^5]
