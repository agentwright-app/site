---
title: JSON Schema
slug: json-schema
summary: JSON Schema is a vocabulary, written in JSON, for describing the structure of JSON data and validating documents against it. Model APIs use it as the contract for tool inputs and structured outputs, often accepting only a subset.
kind: term
ring: 3
category: Data formats
aliases: [JSON schemas, input_schema, inputSchema, additionalProperties, json-schema]
related: [tool-use, structured-outputs, model-context-protocol, prompt-injection]
figure: json-schema-contract.svg
figure_caption: A schema states what a valid document looks like; a validator checks each document against it.
sources:
  - title: JSON Schema Core, draft-bhutton-json-schema-01 (2020-12)
    url: https://json-schema.org/draft/2020-12/json-schema-core
    read: 2026-12-22
  - title: JSON Schema Validation, draft-bhutton-json-schema-validation-01 (2020-12)
    url: https://json-schema.org/draft/2020-12/json-schema-validation
    read: 2026-12-22
  - title: Specification Links - JSON Schema
    url: https://json-schema.org/specification-links
    read: 2026-12-22
  - title: 2020-12 Release Notes - JSON Schema
    url: https://json-schema.org/draft/2020-12/release-notes
    read: 2026-12-22
  - title: Define tools - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools
    read: 2026-12-22
  - title: Structured outputs schema rules - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules
    read: 2026-12-22
  - title: Structured outputs on later models - Claude API Docs
    url: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/later-models
    read: 2026-12-22
  - title: Model Context Protocol specification 2026-07-28, Overview (JSON Schema usage)
    url: https://modelcontextprotocol.io/specification/2026-07-28/basic
    read: 2026-12-22
  - title: Model Context Protocol specification 2026-07-28, Tools
    url: https://modelcontextprotocol.io/specification/2026-07-28/server/tools
    read: 2026-12-22
  - title: JSON Schema Specification - JSON Schema
    url: https://json-schema.org/specification
    read: 2026-12-22
updated: 2026-12-27
publish: 2026-12-27
---

## Overview

The core specification introduces JSON Schema as a JSON media type for defining the structure of JSON data, intended for validation, documentation, hyperlink navigation and interaction control.[^1] A schema is itself a JSON object whose keywords make assertions about an instance: that it is an object, that certain properties exist, that a value is one of a fixed list. A validator applies the schema to an instance and reports whether it is valid and, if not, where.

The specification is published in two parts, Core and Validation. Core defines the basic foundation, such as references between schemas and how a schema declares its dialect; Validation defines the validation keywords.[^10] Meta-schemas, schemas that validate other schemas, describe each dialect and validate themselves.[^10]

In applications built on language models, JSON Schema is the usual way to tell a model, and the code around it, what shape data must have. A Claude tool definition carries an `input_schema`, a JSON Schema object for the tool's parameters,[^5] and the API turns tool definitions into a system prompt that lists them "in JSONSchema format".[^5] The [[model-context-protocol|Model Context Protocol]] describes each tool's `inputSchema`, and an optional `outputSchema`, as JSON Schema.[^9] [[structured-outputs|Structured outputs]] constrain a model's response, or its tool input, to a schema.[^6]

![A schema at the top lists the properties title, priority and assignee, all required, and allows no other keys. Three documents below are checked against it: one passes, one fails because assignee is missing, one fails because of an extra key, due](figure:json-schema-validate.svg "The same schema accepts one document and rejects two, each for a named reason.")

## Drafts

JSON Schema has been published as a series of IETF Internet-Drafts. Up to Draft 7 the meta-schemas were numbered; starting with the draft that was called Draft 8 while it was written, they are identified by year and month of publication.[^3]

| Common name | Published | Notes |
|---|---|---|
| Draft 4 | 31 January 2013 | |
| Draft 6 | 21 April 2017 | |
| Draft 7 | 19 March 2018 | |
| Draft 2019-09 | 17 September 2019 | formerly called Draft 8[^3] |
| Draft 2020-12 | 16 June 2022 (current documents) | the latest meta-schema[^3][^10] |

The dates are those of the specification-links page.[^3] Draft 2020-12 replaced the tuple form of `items` with `prefixItems`, so that `items` now always describes the remaining array elements, and replaced `$recursiveRef` and `$recursiveAnchor` with `$dynamicRef` and `$dynamicAnchor`.[^4]

A schema names its dialect with `$schema`, whose value is a URI; the keyword identifies both the dialect and the meta-schema that describes valid schemas of that dialect.[^1] Protocols that carry schemas need a default: the Model Context Protocol treats a schema without `$schema` as JSON Schema 2020-12, allows another dialect to be named explicitly, and requires implementations to support at least 2020-12.[^8]

![Timeline: Draft 4 in January 2013, Draft 6 in April 2017, Draft 7 in March 2018, 2019-09 in September 2019 when names became dates, and 2020-12, whose current documents date from June 2022](figure:json-schema-drafts.svg "Draft numbers gave way to dates with 2019-09.")

## Keywords that matter for contracts

| Keyword | Meaning | Default when omitted |
|---|---|---|
| `type` | one of `null`, `boolean`, `object`, `array`, `number`, `string`, or `integer`; an array allows several[^2] | any type |
| `properties` | a schema for each named property[^1] | no constraints on named properties |
| `required` | property names that must be present[^2] | an empty array: every property optional |
| `additionalProperties` | a schema for properties not matched by `properties` or `patternProperties`[^1] | an empty schema: anything allowed |
| `enum`, `const` | the value must equal one of the listed values, or the one value[^2] | |
| `items` | a schema for array elements[^4] | |
| `anyOf`, `allOf`, `oneOf` | combine subschemas[^1] | |
| `$ref`, `$defs` | reuse a schema by reference[^1] | |
| `description` | explanation of the instance's purpose[^2] | |

Two defaults surprise authors of tool contracts. First, without `required`, every property is optional: the Validation specification says omitting the keyword behaves like an empty array.[^2] Second, without `additionalProperties`, an object may carry any extra keys: omitting it behaves like an empty schema, which accepts everything.[^1] A schema that is meant to reject unexpected keys has to say `additionalProperties: false`.

`additionalProperties` looks only at `properties` and `patternProperties` in the *same schema object*.[^1] An object assembled with `allOf` from two subschemas, each listing some properties, therefore rejects, if one subschema sets `additionalProperties: false`, every property that this subschema does not list itself. The 2019-09 draft introduced `unevaluatedProperties` for that case;[^4] it also takes into account properties evaluated by adjacent in-place applicators such as `allOf`.[^1]

`format` (for example `date-time` or `email`) is, by default, only an annotation in 2020-12. A validator may also check it, but such checking must be an option that is disabled by default.[^2] An application that needs a valid date has to enable format checking or test the value itself.

`description` asserts nothing,[^2] but for a model it is part of the prompt: the Claude documentation calls detailed descriptions by far the most important factor in tool performance.[^5]

## Subsets in model APIs

A model API that enforces a schema during generation cannot support every keyword. Claude's structured outputs, and strict tool use, which shares their limitations, accept a documented subset; as of 22 December 2026:[^6]

| Supported | Rejected with a 400 error |
|---|---|
| all basic types; `enum` and `const` with scalar values | recursive schemas through `$defs` or `definitions` |
| `anyOf` and `allOf`, with exceptions | `oneOf` (use `anyOf`), `not` |
| `$ref`, `$defs`, `definitions` | external `$ref` |
| `required`; `additionalProperties`, which must be `false` | `additionalProperties` set to anything else |
| string formats such as `date-time`, `email`, `uri`, `uuid` | `minimum`, `maximum`, `multipleOf` |
| `pattern`, without backreferences, lookaround or `\b` | array constraints beyond `minItems` of 0 or 1 |

`minLength` and `maxLength` are accepted but not enforced, so string lengths have to be checked in code.[^6] On models later than Claude 5.5, most keywords that are not part of JSON Schema, such as OpenAPI's `nullable`, return an error naming the keyword; the documentation recommends a type list with `null`, such as `"type": ["string", "null"]`, instead.[^7] Because `additionalProperties` must be `false`, an object can only return the keys the schema lists; for maps with unknown keys the documentation suggests an array of key–value items.[^6]

![Nested regions: JSON Schema 2020-12 as a whole; inside it, the subset accepted by structured outputs, holding types, enum, anyOf, $ref, required and additionalProperties false. Outside the subset but inside JSON Schema: oneOf, not, minimum and maximum, recursive $ref](figure:json-schema-subset.svg "A schema valid under the specification can still be rejected by a model API.")

Protocols add rules of their own. The MCP specification says clients should validate a tool's structured results against its `outputSchema`, and that implementations must not automatically dereference a `$ref` that resolves to a network URI.[^9][^8]

## Example

The following script validates four tool calls against a tool's `input_schema` with Ajv, a JSON Schema validator for JavaScript, using its 2020-12 build. It was run with Node.js 22 and Ajv 8.20.0, installed with `npm install ajv`.

```js
import Ajv2020 from "ajv/dist/2020.js";

// The input_schema of a tool: the contract between the model's tool call and the code that runs it.
const createTicket = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {
    title: { type: "string", description: "One line summary" },
    priority: { enum: ["low", "normal", "urgent"] },
    assignee: { type: ["string", "null"], description: "User name, or null if unassigned" },
    labels: { type: "array", items: { type: "string" } },
  },
  required: ["title", "priority", "assignee"],
  additionalProperties: false,
};

const ajv = new Ajv2020({ allErrors: true });
const validate = ajv.compile(createTicket);

const calls = {
  valid: { title: "Checkout fails on Safari", priority: "urgent", assignee: null },
  missing: { title: "Checkout fails on Safari", priority: "urgent" },
  extra: { title: "Checkout fails on Safari", priority: "urgent", assignee: null, due: "2026-12-24" },
  wrongEnum: { title: "Checkout fails on Safari", priority: "Urgent", assignee: "ana", labels: ["web", 3] },
};

for (const [name, input] of Object.entries(calls)) {
  const ok = validate(input);
  const errors = ok ? "" : validate.errors.map((e) => `${e.instancePath || "/"} ${e.message}`).join("; ");
  console.log(`${name.padEnd(9)} ${ok ? "valid" : "invalid"}  ${errors}`.trimEnd());
}

// Without additionalProperties: false, the same extra key passes.
const { additionalProperties, ...looser } = createTicket;
const open = ajv.compile(looser);
console.log("open schema accepts the extra key:", open(calls.extra));
```

Saved as an `.mjs` file and run, it prints:

```text
valid     valid
missing   invalid  / must have required property 'assignee'
extra     invalid  / must NOT have additional properties
wrongEnum invalid  /priority must be equal to one of the allowed values; /labels/1 must be string
open schema accepts the extra key: true
```

`assignee` is required but may be `null`, the pattern the Claude documentation recommends for values the input might lack.[^7] `enum` comparison is exact, so "Urgent" fails. The last line shows the second default above: the same document with an unexpected `due` key passes once `additionalProperties: false` is removed. Running such a check on every tool call before executing it catches malformed or unexpected arguments, including ones produced after [[prompt-injection|prompt injection]], although a valid shape says nothing about whether the values are safe to act on.

## Common mistakes

- **Leaving out `additionalProperties: false`.** Extra keys are allowed by default.[^1]
- **Forgetting `required`.** Listed properties are optional by default.[^2]
- **Relying on `format`.** It is an annotation unless the validator is told to assert it.[^2]
- **Combining `allOf` with `additionalProperties: false`.** The keyword cannot see properties declared in sibling subschemas.[^1]
- **Using OpenAPI's `nullable`.** It is not a JSON Schema keyword; use a type list with `null`.[^7]
- **Assuming a model API supports the whole specification.** Unsupported keywords are rejected or silently not enforced.[^6]
- **Mixing drafts.** Tuple `items` from Draft 7 means something else in 2020-12.[^4]
