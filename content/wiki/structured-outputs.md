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
    read: 2026-12-26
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
  - title: Structured outputs schema rules - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules
    read: 2026-12-26
  - title: Structured outputs on Claude 5.5 and earlier - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/earlier-models
    read: 2026-12-26
  - title: Troubleshooting structured outputs - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/troubleshooting
    read: 2026-12-26
  - title: Structured outputs SDK helpers - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/sdk-helpers
    read: 2026-12-26
updated: 2026-12-26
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

The schema follows [[json-schema|JSON Schema]], restricted to a documented subset. The API compiles it, so the first request with a new schema has extra latency. On Claude 5.5 and earlier models the result is a grammar, cached for 24 hours from its last use; changing the schema's structure, or the set of tools when both features are used, invalidates that cache, while editing only `description` fields does not.[^7] On later models any change to a JSON output schema, a `description` included, compiles it again.[^6] The API also adds a system prompt describing the format, which costs input tokens, and changing `output_config.format` invalidates the prompt cache for the conversation.[^1]

The response format covers only the model's direct output; thinking and tool calls are not held to it.[^1] On Claude 5.5 and earlier models the grammar state resets between these sections.[^7]

![A response with three parts: a thinking block, unconstrained; a tool_use block whose input follows the tool's schema when strict is true; and a text block that follows output_config.format](figure:structured-outputs-scope.svg "Each feature constrains its own part of the response.")

### The subset

As documented on 26 December 2026, supported features include all basic types, `enum` and `const`, `anyOf` and `allOf` (with exceptions), `$ref` and `$defs`, `required`, a list of string formats such as `date`, `email` and `uuid`, and `minItems` of 0 or 1. Every object needs `additionalProperties: false`. Not supported: recursive schemas through `$defs` or `definitions`, `oneOf`, `not`, numerical constraints (`minimum`, `maximum`, `multipleOf`), array constraints other than that `minItems`, and external `$ref`. An unsupported feature returns a 400 error. A reference to the root schema (`"$ref": "#"`) is accepted, although recursion is not supported. `minLength` and `maxLength` are accepted but not enforced, so string lengths have to be checked in code.[^6] On models later than Claude 5.5, most keywords that are not part of JSON Schema, such as `nullable`, also return a 400 error.[^6] Most SDK helpers work around the gaps by removing such constraints and copying them into the field description, and the helpers that validate responses check them against the original schema.[^9]

There are also complexity limits per request. On Claude 5.5 and earlier models they are 20 strict tools, 24 optional parameters and 16 parameters with union types, counted across all strict schemas together; on later models the only fixed limit is 256 strict tools.[^6][^7] On all models, schemas that pass these limits can still exceed internal size limits, and the request then fails with "Schema is too complex for compilation."[^6]

### What is not guaranteed

| Situation | Signal | Output |
|---|---|---|
| Normal completion | `end_turn` | matches the schema |
| Safety refusal | `stop_reason: "refusal"`, HTTP 200 | may not match; generated tokens billed |
| Output limit | `stop_reason: "max_tokens"` | may be cut off; retry with a higher limit |
| No matching output (models later than Claude 5.5) | `stop_reason: "schema_enforcement_failed"` | does not match; tokens billed[^8] |
| `enum` or `const` strings (Claude 5.5 and earlier) | none | capitalization can differ, usually after a space[^7] |

The table follows the documentation's list of invalid outputs.[^8] On later models `enum` and `const` values match the schema exactly.[^6]

Property order also depends on the model. Claude 5.5 and earlier models write properties in the order the schema lists them, required or not; they can skip an optional property, and cannot return to it after writing a later one.[^7] On later models an optional property can appear in any position in JSON outputs, and strict tool inputs can have any order.[^6] Marking every property as required and allowing `null`, or listing optional properties last, avoids lost values.[^7]

![Flow after a response: if stop_reason is refusal, max_tokens or schema_enforcement_failed, do not trust the shape; otherwise parse the JSON, then compare enum values without regard to case](figure:structured-outputs-check.svg "The guarantee holds for completed responses; the stop reason, and on some models enum casing, still need code.")

### Relation to forced tool use

Another way to get a fixed shape is a tool whose schema is the desired output: the documentation lists guaranteed-shape outputs among the uses of tools,[^4] and pairs `tool_choice: {"type": "any"}` with strict tools to guarantee that one of them is called.[^3] On 15 December 2026 several models, including Claude Opus 5.5 and Claude Sonnet 5.5, rejected forced tool use with a 400 error, and the documentation pointed to strict tools with `auto`, or to structured outputs, instead.[^3]

## Example

The script below checks a schema against the documented restrictions before a request is sent, then reads a response in the documented shape. It was run with Node.js 22; no API was called.

```js
const UNSUPPORTED = ["minimum", "maximum", "multipleOf", "maxItems", "oneOf", "not"];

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
  if (response.stop_reason === "schema_enforcement_failed") return { error: "no output matched the schema" };
  if (response.stop_reason === "max_tokens") return { error: "truncated; retry with a higher max_tokens" };
  const data = JSON.parse(response.content.find((b) => b.type === "text").text);
  for (const [name, sub] of Object.entries(schema.properties)) {
    if (sub.enum && typeof data[name] === "string") {   // casing can differ on Claude 5.5 and earlier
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

- **Parsing before checking `stop_reason`.** Refusals and truncated responses are documented exceptions to the guarantee, and so is `schema_enforcement_failed` on later models.[^8]
- **Relying on constraints that are not enforced.** A `minimum` moved into a description guides the model but does not bind it,[^9] and `minLength` and `maxLength` are accepted without effect;[^6] validation stays in code.
- **Exact string comparison of enum values.** On Claude 5.5 and earlier models, casing can differ.[^7]
- **Maps with unknown keys.** With `additionalProperties: false`, an object without listed properties can only come back as `{}`; the documentation suggests an array of key–value items.[^6]
- **Marking every tool strict.** On Claude 5.5 and earlier models, optional parameters and unions count against shared limits;[^7] the documentation advises making only critical tools strict.[^8]
- **Combining with [[citations|citations]] or prefill.** Both are documented as incompatible with JSON outputs.[^1]
- **Changing the schema per request.** Each new structure compiles a new grammar and breaks the prompt cache.[^1]

## History

| Date | Event |
|---|---|
| 14 November 2025 | Structured outputs enter public beta, behind the `structured-outputs-2025-11-13` header, for Claude Sonnet 4.5 and Claude Opus 4.1.[^5] |
| 29 January 2026 | The feature leaves beta on the Claude API; the `output_format` parameter moves to `output_config.format`, with no header needed.[^5] |

On 15 December 2026 the documentation listed strict tool use as available on every model, and the old `output_format` parameter as deprecated and usable only with the beta header.[^1][^2]
