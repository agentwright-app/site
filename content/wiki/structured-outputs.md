---
title: Structured outputs
slug: structured-outputs
summary: Structured outputs are a Claude API feature that constrains a response, or a tool call's input, to a JSON Schema sent with the request. The result then parses and has the required fields and types.
kind: term
ring: 1
category: Claude API
aliases: [structured output, JSON outputs, strict tool use, output_config.format]
related: [tool-use, json-schema, stop-reason, prompt-caching, message-batches-api]
figure: structured-outputs-pipeline.svg
figure_caption: The schema is compiled into a grammar that limits what the model can generate.
sources:
  - title: Structured outputs - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
    read: 2026-12-15
  - title: Strict tool use - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use
    read: 2026-12-15
  - title: Define tools (forcing tool use) - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools
    read: 2026-12-15
  - title: How tool use works - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works
    read: 2026-12-15
  - title: Claude Developer Platform release notes - Claude API Docs
    url: https://platform.claude.com/docs/en/release-notes/api
    read: 2026-12-15
updated: 2026-12-20
publish: 2026-12-20
---

## Overview

Programs that consume model output usually need data, not prose: an object with fields to store, compare or pass to another function. Asking for JSON in the prompt works most of the time, and the documentation lists what goes wrong the rest of the time: invalid syntax, missing required fields, wrong types.[^1] Structured outputs remove that failure class by constraining generation itself.

The Claude API offers two features under the name:[^1]

| Feature | Request field | What is constrained | Where the result appears |
|---|---|---|---|
| JSON outputs | `output_config.format` with `type: "json_schema"` | the response's own text | a `text` block holding JSON |
| Strict tool use | `strict: true` on a tool definition | the tool name and its `input` | a `tool_use` block |

They can be combined in one request, for an agent that needs valid tool calls along the way and a structured final answer.[^1]

## How it works

### Schema to grammar

The schema follows [[json-schema|JSON Schema]], restricted to a documented subset. The API compiles it into a grammar, so the first request with a new schema has extra latency, and compiled grammars are cached for 24 hours from their last use. Changing the schema's structure, or the set of tools when both features are used, invalidates that grammar cache; editing only `name` or `description` fields does not.[^1] The API also adds a system prompt describing the format, which costs input tokens, and changing `output_config.format` invalidates the prompt cache for the conversation.[^1]

The grammar covers only the model's direct output. Thinking and tool calls are not held to the response format, and the grammar state resets between sections.[^1]

![A response with three parts: a thinking block, unconstrained; a tool_use block whose input follows the tool's schema when strict is true; and a text block that follows output_config.format](figure:structured-outputs-scope.svg "Each feature constrains its own part of the response.")

### The subset

As documented on 15 December 2026, supported features include all basic types, `enum` and `const`, `anyOf` and `allOf` (with exceptions), `$ref` and `$defs`, `required`, a list of string formats such as `date`, `email` and `uuid`, and `minItems` of 0 or 1. Every object needs `additionalProperties: false`. Not supported: recursive schemas, `oneOf`, `not`, numerical constraints (`minimum`, `maximum`, `multipleOf`), string length limits and external `$ref`. An unsupported feature returns a 400 error.[^1] Most SDK helpers work around the gaps by removing such constraints and copying them into the field description, and the helpers that validate responses check them against the original schema.[^1]

There are also complexity limits per request: at most 20 strict tools, 24 optional parameters and 16 parameters with union types across all strict schemas together, beyond which, or past internal grammar-size limits, the request fails with "Schema is too complex for compilation."[^1]

### What is not guaranteed

| Situation | Signal | Output |
|---|---|---|
| Normal completion | `end_turn` | matches the schema |
| Safety refusal | `stop_reason: "refusal"`, HTTP 200 | may not match; tokens billed |
| Output limit | `stop_reason: "max_tokens"` | may be cut off; retry with a higher limit |
| `enum` or `const` strings | none | capitalization can differ, usually after a space |

The table follows the documentation's list of invalid outputs.[^1] Properties also come out with required ones first, then optional ones, each in schema order.[^1]

![Flow after a response: if stop_reason is refusal or max_tokens, do not trust the shape; otherwise parse the JSON, then compare enum values without regard to case](figure:structured-outputs-check.svg "The guarantee holds for completed responses; two stop reasons and enum casing still need code.")

### Relation to forced tool use

Another way to get a fixed shape is a tool whose schema is the desired output: the documentation lists guaranteed-shape outputs among the uses of tools,[^4] and pairs `tool_choice: {"type": "any"}` with strict tools to guarantee that one of them is called.[^3] On 15 December 2026 several models, including Claude Opus 5.5 and Claude Sonnet 5.5, rejected forced tool use with a 400 error, and the documentation pointed to strict tools with `auto`, or to structured outputs, instead.[^3]

## Example

The script below checks a schema against the documented restrictions before a request is sent, then reads a response in the documented shape. It was run with Node.js 22; no API was called.

```js
const UNSUPPORTED = ["minimum", "maximum", "multipleOf", "minLength", "maxLength", "oneOf", "not"];

function lintSchema(schema, path = "$") {             // documented limits, checked before sending
  const problems = [];
  for (const key of UNSUPPORTED) if (key in schema) problems.push(`${path}: ${key} is not supported`);
  if (schema.type === "object" && schema.additionalProperties !== false)
    problems.push(`${path}: additionalProperties must be false`);
  if ("minItems" in schema && schema.minItems > 1) problems.push(`${path}: minItems above 1`);
  for (const [name, sub] of Object.entries(schema.properties ?? {})) problems.push(...lintSchema(sub, `${path}.${name}`));
  if (schema.items) problems.push(...lintSchema(schema.items, `${path}[]`));
  return problems;
}

function readStructured(response, schema) {           // after the call
  if (response.stop_reason === "refusal") return { error: "refused; output may not match the schema" };
  if (response.stop_reason === "max_tokens") return { error: "truncated; retry with a higher max_tokens" };
  const data = JSON.parse(response.content.find((b) => b.type === "text").text);
  for (const [name, sub] of Object.entries(schema.properties)) {
    if (sub.enum && typeof data[name] === "string") {   // capitalization is not guaranteed
      const match = sub.enum.find((v) => v.toLowerCase() === data[name].toLowerCase());
      if (match) data[name] = match;
    }
  }
  return { data };
}

const schema = {
  type: "object",
  properties: {
    name: { type: "string" },
    plan_interest: { type: "string", enum: ["Starter", "Enterprise plan"] },
    seats: { type: "integer", minimum: 1 },
  },
  required: ["name", "plan_interest", "seats"],
};
console.log(lintSchema(schema));

const fixed = { ...schema, additionalProperties: false,
  properties: { ...schema.properties, seats: { type: "integer", description: "At least 1." } } };
console.log(lintSchema(fixed));

const ok = { stop_reason: "end_turn", content: [{ type: "text", text: '{"name":"Ana","plan_interest":"Enterprise Plan","seats":12}' }] };
console.log(readStructured(ok, fixed));
console.log(readStructured({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"name":"An' }] }, fixed));
```

Saved as an `.mjs` file and run, it prints:

```text
[
  '$: additionalProperties must be false',
  '$.seats: minimum is not supported'
]
[]
{ data: { name: 'Ana', plan_interest: 'Enterprise plan', seats: 12 } }
{ error: 'truncated; retry with a higher max_tokens' }
```

The first schema would be rejected; the fixed one moves the minimum into the description, as the SDK helpers do, so the application still has to check `seats >= 1` itself. The response's "Enterprise Plan" is mapped back to the enum value "Enterprise plan", and the truncated response is never parsed.

## Common mistakes

- **Parsing before checking `stop_reason`.** Refusals and truncated responses are the documented exceptions to the guarantee.[^1]
- **Relying on constraints the API drops.** A `minimum` moved into a description guides the model but is not enforced; validation stays in code.[^1]
- **Exact string comparison of enum values.** Casing can differ.[^1]
- **Maps with unknown keys.** With `additionalProperties: false`, an object without listed properties can only come back as `{}`; the documentation suggests an array of key–value items.[^1]
- **Marking every tool strict.** Optional parameters and unions count against shared limits; the documentation advises making only critical tools strict.[^1]
- **Combining with citations or prefill.** Both are documented as incompatible with JSON outputs.[^1]
- **Changing the schema per request.** Each new structure compiles a new grammar and breaks the prompt cache.[^1]

## History

| Date | Event |
|---|---|
| 14 November 2025 | Structured outputs enter public beta, behind the `structured-outputs-2025-11-13` header, for Claude Sonnet 4.5 and Claude Opus 4.1.[^5] |
| 29 January 2026 | The feature leaves beta on the Claude API; the `output_format` parameter moves to `output_config.format`, with no header needed.[^5] |

On 15 December 2026 the documentation listed strict tool use as available on every model, and the old `output_format` parameter as deprecated and usable only with the beta header.[^1][^2]
