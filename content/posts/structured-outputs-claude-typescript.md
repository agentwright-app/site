---
title: "Reliable JSON from Claude in TypeScript: structured outputs, Zod and strict tools"
description: "How to get schema-valid JSON from Claude with output_config.format and messages.parse(), when to use strict tools instead, which JSON Schema features are supported, and the three cases where you still need to check the result."
date: 2026-11-16
updated: 2026-12-26
slug: structured-outputs-claude-typescript
tags: [claude, typescript, json, llm]
---

<p class="lede">Half the AI features in a SaaS are not chat at all. They read a support email and fill in a ticket, turn an invoice into rows, or tag a document. All of them need JSON that your code can trust. The old way was a prompt that said "respond only with JSON" plus a regex to strip the markdown fence. The current way is structured outputs, which constrains the response to your schema. This post shows the TypeScript setup, the limits of the schema, and what can still go wrong.</p>

API details below were checked against Anthropic's structured outputs documentation and `@anthropic-ai/sdk` on 2026-11-05. Updated on 2026-12-26 for Claude Opus 5.6 and Sonnet 5.6 (released 21 December 2026), which differ from the 5.5 models in several schema rules and add a new stop reason, and for string-length limits, which the API accepts without enforcing them.

## Two features, two jobs

Structured outputs comes in two forms:

| | Constrains | Use it when |
|---|---|---|
| **JSON output** (`output_config.format`) | The model's whole response | You want data back: extraction, classification, a plan |
| **Strict tool use** (`strict: true` on a tool) | The input of a tool call | The model decides whether to call a tool, and you need valid arguments when it does |

Both are supported on the current models (Claude Haiku 5.5, Sonnet 5.5, Opus 5.5, Sonnet 5.6 and Opus 5.6) and several earlier ones. Some rules below differ between Claude 5.5 and earlier models and the models after them; where they do, the post says so.

## JSON output with Zod

Define the schema once, in Zod, and use it for both the request and the TypeScript type:

```ts
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

const Ticket = z.object({
  category: z.enum(["billing", "bug", "account", "feature_request", "other"]),
  priority: z.enum(["low", "normal", "urgent"]),
  summary: z.string(),
  customer_email: z.string().nullable(),
  order_id: z.string().nullable(),
});
export type Ticket = z.infer<typeof Ticket>;

const client = new Anthropic();

export async function triage(emailText: string): Promise<Ticket> {
  const res = await client.messages.parse({
    model: "claude-haiku-5-5",
    max_tokens: 2048,
    system: "You triage support emails for a SaaS product. Use null when a field is not in the email.",
    messages: [{ role: "user", content: emailText }],
    output_config: { format: zodOutputFormat(Ticket) },
  });
  if (res.stop_reason !== "end_turn" || !res.parsed_output) {
    throw new Error(`triage failed: stop_reason=${res.stop_reason}`);
  }
  return res.parsed_output;
}
```

`messages.parse()` sends the schema, then parses and validates the response. `parsed_output` is typed as `Ticket`, or `null` if parsing failed.

Two design notes that matter more than the code:

- **Use `nullable` for "not found", not optional fields with a guess.** If the schema requires `order_id` as a string, the model has to put *something* there. Giving it `null` as a legal answer is how you avoid invented order numbers. Zod's `.nullable()` is written into the JSON Schema as a union with `null`; do not write the OpenAPI-style keyword `nullable: true` into a hand-made schema, because models after Claude 5.5 reject most keywords that are not part of JSON Schema with a 400.
- **Enums are your best tool.** A closed list of categories is easy for the model, easy to store and easy to evaluate.

## What the schema can and cannot express

Structured outputs supports a practical subset of JSON Schema:

- **Supported:** object, array, string, integer, number, boolean, null; `enum`, `const`, `anyOf`, `allOf`, `$ref` and `$defs`; `minItems` of 0 or 1; string formats such as `date`, `date-time`, `email`, `uri` and `uuid`.
- **Not supported (400 error):** recursion through `$defs` or `definitions`, `oneOf`, `not`, numeric constraints (`minimum`, `maximum`, `multipleOf`), array constraints other than that `minItems`, external `$ref`, and `additionalProperties` set to anything except `false`.
- **Accepted but not enforced:** string length limits (`minLength`, `maxLength`). The documentation says so as of 26 December 2026, and a test in December on Claude Haiku 5.5, Sonnet 5.6 and Opus 5.6 matched it: the request returned 200, and the output broke the `minLength`. A schema with these limits is therefore no error, and no guarantee either.

The TypeScript and Python SDK helpers handle the gaps for you: they remove unsupported constraints from the schema sent to the API (copying them into the field's description) and check the response against your original schema. So `z.string().max(200)` still works, but a too-long string comes back as a validation failure rather than being prevented. Design for that: if a limit really matters, say it in the prompt as well, and check lengths in code even when you write the schema by hand.

The first request with a new schema has extra latency while the schema is compiled. On Claude 5.5 and earlier models the compiled grammar is cached for 24 hours from its last use, and editing only `description` fields keeps it; on later models any change to a JSON output schema, a description included, compiles it again. Keep schemas stable, and do not generate them per request.

## Strict tools: valid arguments inside an agent

In an agent, the model chooses which tool to call. Add `strict: true` and the input of every call is guaranteed to match the schema:

```ts
const tools: Anthropic.Tool[] = [
  {
    name: "create_refund",
    description: "Refund an order. Only call this after the customer confirmed the order id.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        reason: { type: "string", enum: ["duplicate", "not_as_described", "other"] },
      },
      required: ["order_id", "reason"],
      additionalProperties: false,
    },
  },
];
```

Strict schemas need `additionalProperties: false` on every object, and the fields you rely on belong in `required`. You still validate the *meaning* in your tool (does this order belong to this user?), but you no longer write code for missing fields or wrong types.

Limits and ordering depend on the model generation, as documented on 26 December 2026:

| | Claude 5.5 and earlier | Later models (Opus 5.6, Sonnet 5.6) |
|---|---|---|
| Complexity limits per request | 20 strict tools, 24 optional parameters, 16 parameters with union types, across all strict schemas | 256 strict tools |
| Property order | Schema order; an optional property that was skipped cannot come back after a later one | Optional properties in any position; strict tool input in any order |
| `enum` and `const` strings | Capitalization can differ (usually after a space) | Match the schema exactly |

Marking every property as `required` and allowing `null` avoids the ordering problem on the older models, and it is the same design as the `nullable` advice above. On the 5.5 models, also compare enum values without regard to case before you reject them.

## Do not force a tool just to get JSON

A common older pattern was to define a fake tool and force the model to call it with `tool_choice: { type: "tool", name: "output" }`, just to get structured data. On Claude Opus 5.5 and Sonnet 5.5, forced tool choice (`any` or a named `tool`) is rejected with a 400, and in tests in December 2026 Opus 5.6 and Sonnet 5.6 rejected it too (Claude Haiku 5.5 still accepted `any`). If the forced call only existed to extract JSON, switch to `output_config.format`. If you genuinely need a tool call, use `tool_choice: { type: "auto" }`, name the tool in the prompt, keep `strict: true`, and check that a call was made.

## Four cases where you still have to check

Structured outputs guarantees the format of a *completed* response. Four things are outside that guarantee:

1. **`stop_reason: "max_tokens"`.** The output was cut off, so it can be incomplete JSON. Set `max_tokens` with room to spare; for extraction of a long document, the output can be larger than you think.
2. **`stop_reason: "refusal"`.** If the model declines, the response may not follow your schema. Check `stop_reason` before reading the content.
3. **`stop_reason: "schema_enforcement_failed"`** (models after Claude 5.5, since 21 December 2026). The output could not be made to match the schema. It is rare, arrives as a 200 and is billed, and `content` can be empty or cut short. Discard it, run none of its tool calls, and retry once; if it fails again, the prompt and the schema probably ask for different things. The `triage()` function above already throws on it, because it accepts only `end_turn`. The [stop reasons post](/blog/handle-claude-stop-reasons-agent/) shows the branch in an agent loop.
4. **Wrong but valid values.** The schema guarantees `category` is one of five strings, not that it is the right one. That is what evals are for: a few dozen labelled emails and a script that compares categories (see [evals for Claude agents](/blog/evals-for-claude-agents-typescript/)).

Structured outputs also cannot be combined with citations (that returns a 400) or with an assistant prefill (which current models reject anyway).

## Store the result with its version

Extracted data outlives the prompt that produced it. Store the JSON next to what made it:

```sql
CREATE TABLE ticket_triage (
  email_id uuid PRIMARY KEY,
  result jsonb NOT NULL,
  schema_version int NOT NULL,   -- bump when the Zod schema changes
  model text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

When you add a category six months from now, `schema_version` tells you which rows were classified without it.

## Cost

Extraction is usually a short input and a short output, which is where Claude Haiku 5.5 shines: a 1,500-token email and a 150-token result is about $0.0002 per email at $0.10 input and $0.50 output per million tokens, plus any thinking tokens, which bill as output. For simple extraction, try `output_config: { effort: "low" }` and check your evals still pass. If the job is not interactive (nightly re-tagging, backfills), the Batch API runs the same requests at half price; structured outputs works with batches too.

## Summary

- Use `output_config.format` with `messages.parse()` and a Zod schema for data; use `strict: true` for tool inputs.
- Make "not found" a legal value with `nullable`, and prefer enums.
- Unsupported constraints are checked client-side by the SDK, so they can still fail.
- Replace forced tool calls with structured outputs; Opus 5.5, Sonnet 5.5 and the 5.6 models reject forced `tool_choice`.
- `minLength` and `maxLength` are accepted but not enforced; check them in code.
- Check `stop_reason` before parsing (`refusal`, `max_tokens`, `schema_enforcement_failed`), evaluate the values, and store the schema version with the result.

<!-- site-only -->

*Agentwright Starter defines tools with Zod schemas and validates every tool input against them before running the tool, and its eval runner is where we would check an extraction route like this one. Launch price $99; see the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and checked against Anthropic's structured outputs documentation before publishing.*

<!-- /site-only -->
