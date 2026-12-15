---
title: Tool use
slug: tool-use
summary: Tool use, also called function calling, is the mechanism by which a language model asks the program around it to run a named function with structured arguments, then continues its answer using the function's result.
kind: term
ring: 1
category: Claude API
aliases: [function calling, tool calling, tool call, tool calls, tool_use, tool_result]
related: [agent-loop, model-context-protocol, prompt-caching, json-schema, stop-reason, prompt-injection]
figure: tool-use-roundtrip.svg
figure_caption: The model asks for a call; the application runs it and answers with the same id.
sources:
  - title: Tool use with Claude - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview
    read: 2026-12-15
  - title: How tool use works - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works
    read: 2026-12-15
  - title: Handle tool calls - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls
    read: 2026-12-15
  - title: Define tools - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools
    read: 2026-12-15
  - title: Handling stop reasons - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
    read: 2026-12-15
  - title: Pricing (tool use pricing) - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/pricing
    read: 2026-12-15
  - title: Tool runner (SDK) - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-runner
    read: 2026-12-15
  - title: MCP connector - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/mcp-connector
    read: 2026-12-15
updated: 2026-12-15
---

## Overview

A [[large-language-model|large language model]] on its own only produces text. Tool use lets it act on things outside the conversation: query a database, call an HTTP API, read a file, or do arithmetic exactly. The model never executes anything itself. It emits a structured request that names a tool and gives its arguments; code outside the model runs the operation, and the result goes back into the conversation.[^2]

In the Claude API, tools are declared in the `tools` parameter of a Messages request. The documentation sorts them by where their code runs; the examples are those listed on 15 December 2026:[^1][^2]

| Kind | Who writes the schema | Who runs it | Examples |
|---|---|---|---|
| User-defined client tools | the developer | the application | a `get_order` function, a database query |
| Anthropic-schema client tools | Anthropic | the application | `bash`, `text_editor`, `memory`, `computer`, `browser` |
| Server tools | Anthropic | Anthropic | `web_search`, `web_fetch`, `code_execution`, `tool_search` |

The documentation states that Claude calls Anthropic-schema tools more reliably than equivalent custom tools because it was trained on those exact signatures.[^2] Server tools run in a loop on Anthropic's side and their results appear in the same response. Remote servers that speak the Model Context Protocol can also be attached to a request through a connector that was in beta on 15 December 2026.[^8]

Repeating the request, run and return cycle until the model stops asking for tools is what turns a single model call into an agent loop.

## How it works

**Definition.** A user-defined tool has a `name`, a `description` and an `input_schema`. The name must match `^[a-zA-Z0-9_-]{1,128}$`, and the input schema is a [[json-schema|JSON Schema]] object describing the arguments.[^4] The documentation names a detailed description as the single most important factor in how well the model uses a tool.[^4] Optional properties include `input_examples` and `strict`; with `strict: true` the generated arguments are guaranteed to match the schema.[^4]

**The call.** When the model decides to use a client tool, the response has `stop_reason: "tool_use"` and its `content` holds one or more `tool_use` blocks, each with an `id`, the tool `name` and an `input` object. Text may come before them, and several calls may arrive in one response.[^3]

![Sequence between the application, the Claude API and the tool code over two requests](figure:tool-use-sequence.svg "A client tool call takes two requests: one that ends in tool_use, one that carries the result.")

**The result.** The documented procedure is: run each requested tool; keep the earlier messages and add the response's `content` unchanged as an `assistant` message; add a `user` message with one `tool_result` block for every `tool_use` block, even for tools that failed; and send the request again with the same `tools`.[^3] Each `tool_result` names the call it answers in `tool_use_id`. In that user message the `tool_result` blocks must come first; text placed before them is rejected with a 400 error.[^3] A `tool_result` can also carry an optional `status` field, which lets an application answer a slow tool's call at once and send the actual result in a later block.[^3]

![The follow-up request's messages: user question, assistant turn with a tool_use block, user turn starting with a tool_result that carries the same id](figure:tool-use-messages.svg "The result refers to the call by its id and leads the next user message.")

**Errors.** A failed or invalid call is reported as a `tool_result` with `is_error: true` and a message in `content`. The documentation recommends instructive messages that say what went wrong and what to try next, rather than a bare "failed". The model may then try again with different input, so it also advises limiting how many retries a loop allows.[^3] Server tools work differently: no `is_error` result is sent for them, and an error comes back inside the tool's own result block.[^3]

**Controlling the decision.** `tool_choice` takes four values:[^4]

| Value | Effect |
|---|---|
| `auto` | the model decides each turn (the default when tools are given) |
| `any` | the model must call one of the tools |
| `tool` | the model must call the named tool |
| `none` | no tool may be called |

Forcing a call (`any` or `tool`) is not accepted everywhere: on 15 December 2026 the documentation listed Claude Opus 5.5 and Claude Sonnet 5.5, among others, as returning a 400 error for it, and recommended `auto` with strict tools instead.[^4]

**Cost.** Tool definitions, `tool_use` blocks and `tool_result` blocks are billed as ordinary tokens. When tools are present the API also adds a tool-use system prompt whose size the pricing page lists per model: on 15 December 2026, 286 tokens for Claude Opus 5.5 and Sonnet 5.5 with `tool_choice` set to `auto` or `none`. Some server tools carry their own per-use charges.[^6]

**SDK helpers.** Anthropic's SDKs include a "tool runner", in beta on 15 December 2026, that runs the cycle automatically for tools defined in code. The documentation points to a hand-written loop when calls need human approval, custom logging or conditional execution.[^7]

## Example

The response below is the documentation's example of a model deciding to call a weather tool:[^3]

```json
{
  "id": "msg_01Aq9w938a90dw8q",
  "model": "claude-opus-5-5",
  "stop_reason": "tool_use",
  "role": "assistant",
  "content": [
    { "type": "text", "text": "I'll check the current weather in San Francisco for you." },
    {
      "type": "tool_use",
      "id": "toolu_01A09q90qw90lq917835lq9",
      "name": "get_weather",
      "input": { "location": "San Francisco, CA", "unit": "celsius" }
    }
  ]
}
```

The application runs its own `get_weather` function and sends the conversation again with this message appended (also from the documentation):[^3]

```json
{
  "role": "user",
  "content": [
    { "type": "tool_result", "tool_use_id": "toolu_01A09q90qw90lq917835lq9", "content": "15 degrees" }
  ]
}
```

### Answering several calls

The script below builds the next user message from one response. It checks inputs before running anything (the tool is not `strict`), turns every failure into an `is_error` result with an instructive message, keeps one result per call, and runs nothing from a response that did not stop for `tool_use`. The response is written by hand in the documented shape; it was run with Node.js 22 and calls no API.

```js
const TOOLS = {
  get_order: {
    required: { order_id: "string" },
    run: async ({ order_id }) => {
      if (!/^ord_\d+$/.test(order_id)) throw new Error(`No order "${order_id}". IDs look like ord_1042; ask the user for it.`);
      return { order_id, status: "shipped", eta: "2026-12-18" };
    },
  },
};

function check(tool, input) {                        // without strict: true, validate before running
  for (const [key, type] of Object.entries(tool.required))
    if (typeof input?.[key] !== type) return `Missing or invalid '${key}': expected a ${type}.`;
  return null;
}

async function answerToolCalls(response) {
  if (response.stop_reason !== "tool_use") return null;  // e.g. max_tokens: never run a cut-off call
  const calls = response.content.filter((block) => block.type === "tool_use");
  const results = await Promise.all(calls.map(async (call) => {
    const result = (content, isError) =>
      ({ type: "tool_result", tool_use_id: call.id, content, ...(isError && { is_error: true }) });
    const tool = TOOLS[call.name];
    if (!tool) return result(`Unknown tool '${call.name}'. Available: ${Object.keys(TOOLS).join(", ")}.`, true);
    const problem = check(tool, call.input);
    if (problem) return result(problem, true);
    try { return result(JSON.stringify(await tool.run(call.input)), false); }
    catch (e) { return result(e.message, true); }
  }));
  return { role: "user", content: results };         // one result per call, and nothing before them
}

const response = {                                   // hand-written, in the documented shape
  stop_reason: "tool_use",
  content: [
    { type: "text", text: "Let me look up those orders." },
    { type: "tool_use", id: "toolu_1", name: "get_order", input: { order_id: "ord_1042" } },
    { type: "tool_use", id: "toolu_2", name: "get_order", input: { order_id: "1043" } },
    { type: "tool_use", id: "toolu_3", name: "get_order", input: {} },
    { type: "tool_use", id: "toolu_4", name: "refund_order", input: { order_id: "ord_1042" } },
  ],
};
const next = await answerToolCalls(response);
for (const r of next.content) console.log(r.tool_use_id, r.is_error ? "error" : "ok   ", r.content);
console.log(await answerToolCalls({ ...response, stop_reason: "max_tokens" }));
```

Saved as an `.mjs` file and run, it prints:

```text
toolu_1 ok    {"order_id":"ord_1042","status":"shipped","eta":"2026-12-18"}
toolu_2 error No order "1043". IDs look like ord_1042; ask the user for it.
toolu_3 error Missing or invalid 'order_id': expected a string.
toolu_4 error Unknown tool 'refund_order'. Available: get_order.
null
```

Four calls produce four results, three of them errors that tell the model how to recover. The unknown-name check is defensive, for a tool list that changed between requests. Sending this message after the unchanged assistant turn is the agent loop's job.

## Common mistakes

- **Dropping a result.** Every `tool_use` block needs a matching `tool_result` in the next user message, including calls that failed.
- **Trusting arguments without `strict`.** Without strict mode the arguments are generated to fit the schema but not guaranteed to; tool code still validates them before acting.
- **Trusting tool output.** Results such as a fetched web page can contain instructions planted to steer the model, the risk known as [[prompt-injection|prompt injection]]. The documentation advises keeping such content inside `tool_result` blocks rather than in the system prompt.[^3]
- **Running a truncated call.** A response cut off by `max_tokens` can end inside a `tool_use` block; the documentation advises retrying with a higher limit rather than running it.[^5]
- **Unstable definitions.** Tools come first in the request, so reordering or editing them between requests defeats prompt caching.
