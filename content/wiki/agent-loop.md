---
title: Agent loop
slug: agent-loop
summary: An agent loop is the control loop in which a program repeatedly calls a language model, runs the tools the model asks for, and feeds the results back, until the model produces a final answer or a limit is reached.
kind: code
ring: 1
category: Agent architecture
aliases: [agentic loop, agent loops, tool loop, tool-use loop]
related: [tool-use, prompt-caching, stop-reason, usage-metering, model-context-protocol, context-window]
figure: agent-loop-cycle.svg
figure_caption: Call, check the stop reason, run tools, append results, repeat.
sources:
  - title: How tool use works - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works
    read: 2026-12-10
  - title: Handle tool calls - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls
    read: 2026-12-10
  - title: Stop reasons and fallback - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
    read: 2026-12-26
  - title: Building effective agents - Anthropic
    url: https://www.anthropic.com/engineering/building-effective-agents
    read: 2026-12-10
  - title: "ReAct: Synergizing Reasoning and Acting in Language Models - arXiv:2210.03629"
    url: https://arxiv.org/abs/2210.03629
    read: 2026-12-10
  - title: Tool runner (SDK) - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-runner
    read: 2026-12-10
updated: 2026-12-26
---

## Overview

A single request to a model returns a single response. Tasks that need several steps (look something up, act on the answer, check the effect) need the program to call the model again with what happened in the meantime. The agent loop is that repetition. Anthropic's engineering article on agents describes agents as models "using tools based on environmental feedback in a loop", and distinguishes them from *workflows*, in which the code paths are fixed in advance.[^4]

With client tools in the Claude API, the model cannot run the application's code, so every tool call costs a round trip: the model asks, the application executes and reports back, and the model continues.[^1] The loop lives in the application. It decides what runs, keeps the history, and decides when to stop.

## How it works

The documented shape is a `while` loop keyed on the response's `stop_reason`:[^1]

1. Send a request with the `tools` array and the conversation so far.
2. Append the assistant response to the history exactly as returned.
3. If `stop_reason` is `tool_use`, run every `tool_use` block, then append one `user` message holding one `tool_result` per call, results first.[^2]
4. Repeat from step 1. Any other stop reason ends the loop.

![Flowchart: send, append the assistant turn, test stop_reason; on tool_use run tools, append results and loop back; otherwise or at the turn limit, return](figure:agent-loop-flow.svg "The loop exits on any stop reason other than tool_use, or when the turn limit is hit.")

**Stop reasons.** The value of `stop_reason` tells the loop what to do next. The values listed in the documentation on 26 December 2026 are below, except those that belong to beta features, with their documented meaning and a typical way for a loop to handle each:[^3]

| `stop_reason` | Meaning | Usual handling in a loop |
|---|---|---|
| `tool_use` | the model is calling a client tool | run the tools, send results, continue |
| `end_turn` | the answer is complete | return it |
| `max_tokens` | the output limit was reached | return a partial answer, or retry with a higher limit if a `tool_use` block was cut off |
| `stop_sequence` | a configured stop sequence appeared | return |
| `pause_turn` | a server-tool loop hit its iteration limit | send the history back unchanged to let it continue |
| `refusal` | the model declined | return and report the refusal |
| `model_context_window_exceeded` | the response filled the context window | shorten the history or stop |
| `schema_enforcement_failed` | the output did not match the output schema or a strict tool's schema (models later than Claude 5.5) | discard the response, run none of its tool calls, and send the request again or stop |

**Limits.** A loop that runs until the model stops can run for a long time, and a tool that keeps failing can be called again and again. The documentation advises capping retries after `is_error` results,[^2] and the engineering article notes that agents commonly carry stopping conditions such as a maximum number of iterations.[^4] A loop may also cap spend per run or check for cancellation between turns.

**Cost growth.** Each turn resends the whole history, so input grows with every step. Prompt caching lets the unchanged prefix be read from the cache instead of processed again.

**Ready-made loops.** Anthropic's SDKs include a beta "tool runner" that implements the cycle for tools defined in code; the documentation recommends a hand-written loop when calls need approval, custom logging or conditional execution.[^6]

## Example

The function below is a complete loop in plain JavaScript. The model call is passed in as `createMessage`, so the same code can run against the real API or a stand-in:

```js
async function runAgent({ createMessage, tools, handlers, messages, maxTurns = 10 }) {
  for (let turn = 1; turn <= maxTurns; turn++) {
    const response = await createMessage({ max_tokens: 1024, tools, messages });
    messages.push({ role: "assistant", content: response.content }); // keep it unchanged

    if (response.stop_reason !== "tool_use") {
      return { stopReason: response.stop_reason, turns: turn, messages };
    }

    const results = [];
    for (const block of response.content) {
      if (block.type !== "tool_use") continue;
      try {
        const output = await handlers[block.name](block.input);
        results.push({ type: "tool_result", tool_use_id: block.id, content: String(output) });
      } catch (err) {
        results.push({ type: "tool_result", tool_use_id: block.id, content: String(err.message), is_error: true });
      }
    }
    messages.push({ role: "user", content: results }); // results first, one per call
  }
  return { stopReason: "max_turns", turns: maxTurns, messages };
}
```

An unknown tool name makes `handlers[block.name]` undefined; the call throws and is reported back as an `is_error` result rather than crashing the loop.

To run it without an API key, `createMessage` can be a stand-in that returns two scripted responses in the documented shape: first a `tool_use` block calling `get_order`, then a final text with `end_turn`.

```js
const script = [
  { stop_reason: "tool_use", content: [
    { type: "text", text: "Checking the order." },
    { type: "tool_use", id: "toolu_1", name: "get_order", input: { id: "A-17" } } ] },
  { stop_reason: "end_turn", content: [{ type: "text", text: "Order A-17 shipped on 2 December." }] },
];
const result = await runAgent({
  createMessage: async () => script.shift(),
  tools: [{ name: "get_order", description: "Look up an order by its id and return its status.",
            input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } }],
  handlers: { get_order: async ({ id }) => JSON.stringify({ id, status: "shipped" }) },
  messages: [{ role: "user", content: "Where is order A-17?" }],
});
console.log(result.stopReason, result.turns, result.messages.length); // end_turn 2 4
```

Run with Node.js 22, this prints `end_turn 2 4`: two model calls and four messages (question, tool call, tool result, answer). Against the real API, `createMessage` would wrap the SDK's `client.messages.create` with a model name; that variant was not run here because it calls a paid API.

## Common mistakes

- **No turn limit.** Without a cap, a model that keeps calling a failing tool keeps the loop, and the bill, running.
- **Treating every stop as success.** `max_tokens`, `refusal`, `pause_turn` and `schema_enforcement_failed` each need their own handling; returning them as finished answers hides truncation, refusals and invalid output.
- **Losing the assistant turn.** Appending only the text of a response drops the `tool_use` blocks, and the next request then fails because its results answer calls that are not in the history.[^2]
- **One message per result.** Results for parallel calls belong together in a single user message.[^2]
- **Unbounded history.** The history grows each turn until it no longer fits the [[context-window|context window]]; long-running loops trim or summarise it.
- **Metering only the last call.** One user request can cause many model calls; usage metering has to sum all of them.

## History

The pattern of interleaving model reasoning with actions and observations was described in the ReAct paper by Yao and others, first submitted on 6 October 2022, which prompted a model to alternate reasoning steps with task actions.[^5] In the Claude API the action step is structured: tools are declared in the request and calls arrive as typed `tool_use` blocks.[^1] Anthropic's article "Building effective agents", published on 19 December 2024, set out the distinction between agents and predefined workflows used above.[^4]
