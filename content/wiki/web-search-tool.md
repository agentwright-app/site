---
title: Web search tool
slug: web-search-tool
summary: "The web search tool lets Claude search the web while it answers a request and cite the pages it used. It is a server tool: the API runs the searches itself, and the application only declares the tool and reads the result."
kind: term
ring: 1
category: Claude API
aliases: [web search, web searches, web_search]
related: [tool-use, stop-reason, prompt-injection, usage-metering, hallucination, agent-loop]
figure: web-search-tool-flow.svg
figure_caption: "Claude decides whether to search; the API does the searching."
sources:
  - title: "Web search tool - Claude API Docs"
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool
    read: 2026-12-23
  - title: "Server tools - Claude API Docs"
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/server-tools
    read: 2026-12-23
  - title: "Claude Developer Platform release notes - Claude API Docs"
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-23
  - title: "Mitigate jailbreaks and prompt injections - Claude API Docs"
    url: https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks
    read: 2026-12-23
updated: 2026-12-30
publish: 2026-12-30
---

## Overview

A language model knows its training data up to a cutoff. Prices, releases, schedules and news after that date are out of its reach unless something brings them into the prompt. The web search tool of the Claude API does this inside a request: Claude writes a query, the API runs it and gives Claude the results, and the answer comes back with citations.[^1]

It differs from ordinary [[tool-use|tool use]] in who does the work. With a client tool, Claude asks for a call, the application executes it and sends the result in a second request. Web search is a *server tool*. The application adds one entry to `tools`, and in the simple case one response already contains the query, the results and the finished answer.[^1]

## How it works

### One request

![Sequence between an application, the Claude API and web search. 1: a question and the tool. 2 and 3: query and results, which may repeat up to max_uses. 4: one response with the query, the results and text with citations](figure:web-search-tool-sequence.svg "The search loop runs inside the API; the application sees one request and one response.")

Claude decides from the prompt whether to search. According to the documentation it does so for current or changing information and for explicit requests, and answers directly when the question draws on stable knowledge. The system prompt can shift this in either direction.[^1] In tests made for this entry on 23 December 2026, Claude Haiku 5.5 and Claude Opus 5.6 with the tool available answered "What is 17 times 3?" without a search and ran one or two for a question about the latest release of Node.js 24. A system prompt that asked for a search every time, or for direct answers, reversed both results.

The content of a response then holds these blocks:[^1]

| Block | Contents |
|---|---|
| `server_tool_use` | the search query |
| `web_search_tool_result` | a list of results with `url`, `title`, `page_age` and `encrypted_content`, or one error object |
| `text` | the answer; its `citations` give `url`, `title` and `cited_text` for a statement, plus an `encrypted_index` |

[[extended-thinking|Thinking]] blocks can stand between them.

The text of the results is encrypted. The application can show addresses and titles, but the page content is meant for Claude. To continue the conversation, the blocks are sent back exactly as received; a missing or altered `encrypted_content` leads to a 400 error,[^1] which the tests confirmed for both cases. Leaving out a citation's `encrypted_index` was refused as well.

### Settings

| Parameter | Effect[^1] |
|---|---|
| `max_uses` | limits the number of searches in a turn; failed ones count too |
| `allowed_domains` | returns results only from these domains |
| `blocked_domains` | never returns results from these domains |
| `user_location` | an approximate location that localises the results |

Only one of the two domain lists may be given. Entries are written without `https://`, and a domain includes its subdomains.[^2] A request with both lists, and one with a scheme in an entry, were each refused with a 400 error in the tests.

### Versions and dynamic filtering

The tool is declared with a dated type. As of 23 December 2026 there are three:[^1]

| Type | Adds |
|---|---|
| `web_search_20250305` | basic search |
| `web_search_20260209` | dynamic filtering |
| `web_search_20260318` | `response_inclusion`, which can leave consumed result blocks out of the response |

In basic search every result enters the [[context-window|context window]], relevant or not. With *dynamic filtering*, Claude writes code that filters the results first. The API runs this code in its own [[code-execution-tool|code execution]] environment, without a charge beyond the tokens. Dynamic filtering needs Claude 4.6 or a later model, or Claude Mythos Preview; models that cannot call tools from code, such as Claude Haiku 4.5 in the tests, get a 400 error unless the tool sets `allowed_callers` to `["direct"]`.[^1]

![Two paths. In basic search all results go into the context window. In dynamic filtering, code written by Claude filters the results, and a small part goes into the context window](figure:web-search-tool-filtering.svg "Filtering happens before the results reach the model.")

The documentation says that filtering reduces token use on search-heavy requests.[^1] Short questions may not benefit. In tests on 23 December 2026, two questions were each asked three times per tool version, with `web_search_20250305` and `web_search_20260209`, on Claude Haiku 5.5 and Claude Opus 5.6. The average number of input tokens was higher with filtering in all four comparisons, by between about 7 percent and a factor of about three; in several runs Claude searched more often, or read the results in more than one step. These are small samples, and other tasks can turn out differently.

### Errors and pauses

A failed search does not fail the request. The HTTP status stays 200, and the result block holds a `web_search_tool_result_error` with a code such as `max_uses_exceeded`, `too_many_requests` or `unavailable`. A search without hits is not an error; it returns an empty list.[^1] When a search started from filtering code goes over `max_uses`, the code run ends with an error instead.[^1]

A long turn can end early with the [[stop-reason|stop reason]] `pause_turn`. The application continues it by sending the assistant message back unchanged.[^1] If Claude calls web search and one of the application's own tools in the same group, the stop reason is `tool_use`, and the search runs only after the client tool's results have been sent.[^1]

## Cost

On the Claude API a web search costs $10 per 1,000 searches, in addition to tokens. A search counts once however many results it returns, and a failed one is not billed.[^1] The number appears in `usage.server_tool_use.web_search_requests`, where [[usage-metering|usage metering]] can pick it up.

The tokens can matter more than the fee. Results count as input tokens, both during the turn and in every later turn that carries them.[^1] In the Node.js test above with Claude Haiku 5.5 and basic search, a question of one line led to about 12,800 input tokens after one search and 20,400 to 21,700 after two. `max_uses` limits this number by limiting the searches.

## Trust

Search results are text written by strangers. A page can be outdated or wrong, and it can contain instructions aimed at a model, which is indirect [[prompt-injection|prompt injection]].[^4] Citations make an answer checkable, but they do not make its sources right. For sensitive topics, `allowed_domains` restricts the search to sources chosen in advance. The documentation warns of look-alike domain names that use non-ASCII characters and advises plain ASCII in such lists.[^2] In a test, a list with such a name was accepted without an error, and the searches returned nothing.

When answers are shown directly to end users, the documentation requires the citations to the original sources to be included.[^1]

## Example

The script turns a response into text with numbered sources, reports a failed search and computes the search fee. It runs offline: the response is written into the script in the documented shape, adapted and shortened from the documentation's example, with a failed second search added.[^1] It was run with Node.js 22.

```js
// A response in the documented shape, shortened: one search that worked, one over the limit.
const response = {
  stop_reason: "end_turn",
  content: [
    { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "claude shannon birth date" } },
    { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [
      { type: "web_search_result", url: "https://en.wikipedia.org/wiki/Claude_Shannon", title: "Claude Shannon - Wikipedia", encrypted_content: "...", page_age: "April 30, 2025" },
    ] },
    { type: "server_tool_use", id: "srvtoolu_2", name: "web_search", input: { query: "claude shannon birthplace" } },
    { type: "web_search_tool_result", tool_use_id: "srvtoolu_2", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } },
    { type: "text", text: "Based on the search results, " },
    { type: "text", text: "Claude Shannon was born on April 30, 1916, in Petoskey, Michigan", citations: [
      { type: "web_search_result_location", url: "https://en.wikipedia.org/wiki/Claude_Shannon", title: "Claude Shannon - Wikipedia", encrypted_index: "...", cited_text: "Claude Elwood Shannon (April 30, 1916 – February 24, 2001) was an American mathematician..." },
    ] },
    { type: "text", text: "." },
  ],
  usage: { input_tokens: 6039, output_tokens: 931, server_tool_use: { web_search_requests: 1 } },
};

function render(content) {
  const sources = [];                                   // unique URLs, in order of first use
  let text = "";
  for (const block of content) {
    if (block.type === "web_search_tool_result" && !Array.isArray(block.content)) {
      console.log(`search ${block.tool_use_id} failed: ${block.content.error_code}`);
    }
    if (block.type !== "text") continue;
    text += block.text;
    for (const url of new Set((block.citations ?? []).map((c) => c.url))) {
      if (!sources.some((s) => s.url === url)) sources.push(block.citations.find((c) => c.url === url));
      text += `[${sources.findIndex((s) => s.url === url) + 1}]`;
    }
  }
  return { text, sources: sources.map((s, i) => `[${i + 1}] ${s.title} <${s.url}>`) };
}

const { text, sources } = render(response.content);
console.log(text);
console.log(sources.join("\n"));

const { web_search_requests: searches } = response.usage.server_tool_use;
console.log(`${searches} search billed: $${(searches * 10 / 1000).toFixed(2)} plus tokens`);
```

Saved as an `.mjs` file and run, it prints:

```text
search srvtoolu_2 failed: max_uses_exceeded
Based on the search results, Claude Shannon was born on April 30, 1916, in Petoskey, Michigan[1].
[1] Claude Shannon - Wikipedia <https://en.wikipedia.org/wiki/Claude_Shannon>
1 search billed: $0.01 plus tokens
```

The text arrives in several blocks, because a block carries the citations for its own statement; joined without separators they form the sentence. The result block of the failed search has an object instead of a list as its `content`, so code that loops over results has to check for it.

The following request performs a real search. It needs an API key in `ANTHROPIC_API_KEY`, and both the search and the tokens are billed.

```bash
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "content-type: application/json" \
  -d '{
    "model": "claude-haiku-5-5",
    "max_tokens": 2000,
    "messages": [{"role": "user", "content": "When was Claude Shannon born? Search the web."}],
    "tools": [{"type": "web_search_20250305", "name": "web_search", "max_uses": 2,
               "allowed_domains": ["wikipedia.org"]}]
  }'
```

When it was run for this entry, Claude searched once and answered with 30 April 1916, citing Wikipedia.

## Common mistakes

- **Waiting to execute the search.** A `server_tool_use` block needs no `tool_result` from the application.
- **Dropping blocks from the history.** Results have to be sent back complete, with `encrypted_content`.[^1]
- **Looking for failures in the HTTP status.** They are inside the response.[^1]
- **Leaving `max_uses` out.** Research questions can use ten or more searches.[^1]
- **Metering tokens only.** Searches are billed separately.[^1]
- **Hiding the citations from users.** The documentation requires them where output is shown directly.[^1]

## History

| Date | Event |
|---|---|
| 7 May 2025 | The web search tool launches on the Claude API.[^3] |
| 17 February 2026 | The tool no longer needs a beta header, and dynamic filtering is added.[^3] |
| 11 June 2026 | `web_search_20260318` adds `response_inclusion`.[^3] |
