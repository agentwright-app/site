---
title: "Tool input validation errors the model can fix: zod messages written for Claude"
description: "How to validate a Claude agent's tool inputs with zod and return errors the model corrects on the next turn: strict schemas, error messages that name the field and the allowed values, validating meaning as well as shape, limiting retries, and using strict tool use where the API can enforce the schema for you."
date: 2027-01-29
slug: tool-input-validation-errors-model-can-fix
tags: [ai, typescript, llm, zod]
---

<p class="lede">The model calls your tool with a date in the wrong format, a status that does not exist, or a missing field. If the tool throws a raw validation error, the model sees a wall of JSON paths and often guesses again. If the tool answers with one clear sentence about what was wrong and what is allowed, the model fixes it on the next turn almost every time. This post turns validation errors into instructions.</p>

## Validate every tool input

The model fills tool inputs from your JSON Schema, and it follows the schema well. It is still generated input, and some calls will not match: a value outside an enum, a string where a number belongs, a field from a different tool. Validate before `run`, every time, with the same schema you sent:

```ts
const schema = z.object({
  status: z.enum(["open", "pending", "closed"]),
  since: z.iso.date().describe("YYYY-MM-DD"),
  limit: z.number().int().min(1).max(50).default(20),
}).strict();
```

`.strict()` rejects fields that are not in the schema, which catches the model mixing up two similar tools.

## Rewrite errors for the model

The default zod error is written for developers. Turn it into short sentences:

```ts
function explain(error: z.ZodError, tool: string) {
  const lines = error.issues.map((i) => {
    const field = i.path.join(".") || "input";
    switch (i.code) {
      case "invalid_value":    return `${field}: must be one of ${i.values.map((v) => JSON.stringify(v)).join(", ")}.`;
      case "invalid_type":     return `${field}: expected ${i.expected}.`;
      case "unrecognized_keys": return `Unknown field(s) ${i.keys.join(", ")}; ${tool} does not accept them.`;
      case "too_big":          return `${field}: at most ${i.maximum}.`;
      case "too_small":        return `${field}: at least ${i.minimum}.`;
      default:                 return `${field}: ${i.message}`;
    }
  });
  return `Invalid input for ${tool}. ${lines.join(" ")} Call ${tool} again with corrected input.`;
}
```

Return it as a tool result with `is_error: true`:

```text
Invalid input for search_tickets. status: must be one of "open", "pending", "closed". since: expected a date as YYYY-MM-DD. Call search_tickets again with corrected input.
```

Name the field, give the allowed values, say what to do. Issue codes differ between zod versions; check the codes your version produces and keep a `default` branch.

## Validate meaning, not only shape

A schema checks types. Your tool also knows rules a schema cannot express, and those deserve the same clear messages:

- A date range where `from` is after `to`.
- An id that does not belong to this user (return "not found", never "belongs to someone else").
- A combination your API does not support.

```ts
if (input.from > input.to) return toolError(`from (${input.from}) is after to (${input.to}). Swap them or use a single date.`);
```

Put the hint for the common mistake right in the message. If the model often sends dates in another format, the error can say "use 2027-01-29, not 29/01/2027".

## Fix the description, not only the error

Errors that repeat point to a description problem. If one tool gets the same invalid field again and again, the description or the field's `describe()` text is unclear. Count validation errors per tool and field from your traces, and fix the top ones in the schema descriptions; see [writing tool descriptions](/blog/write-tool-descriptions-claude-uses-well/). Changing a description changes the cached prefix once; that is fine.

## Limit retries

A model that keeps failing the same validation is stuck. Count failed calls per tool in a run:

- After two failures with the same tool, add to the error: "If you cannot provide valid input, answer the user without this tool or ask them for the missing information."
- Your loop's turn limit is the final guard; a validation loop should never be what reaches it.

## Let the API enforce the schema where it can

Claude's API supports strict tool use: mark a tool with `strict: true`, and the model's input for that tool is constrained to match the schema. That removes most shape errors before they happen. It does not cover everything a schema can say (some JSON Schema features are not supported in strict mode), and it never covers your business rules, so keep your validation in place either way. See [structured outputs](/blog/structured-outputs-claude-typescript/) for which features are supported.

## Test the messages

Add unit tests that call the tool runner with typical wrong inputs and check the message, the way a model would read it:

```ts
test("enum errors list the allowed values", async () => {
  const r = await runTool("search_tickets", { status: "done", since: "2027-01-01" });
  assert.equal(r.isError, true);
  assert.match(r.content, /status: must be one of "open", "pending", "closed"/);
});
```

These tests need no model and run in milliseconds; see [testing tools without calling Claude](/blog/test-agent-tools-without-calling-claude/).

## Summary

- Validate every tool input with the schema you sent, and reject unknown fields.
- Rewrite zod issues into short sentences: field, allowed values, what to do.
- Return them as `is_error` tool results.
- Check business rules too, with the same kind of message.
- Repeated errors mean the description needs fixing.
- Stop retry loops after two failures with a way out.
- Use strict tool use where it helps, and keep your own validation.

<!-- site-only -->

*Agentwright Starter's `defineTool` in `lib/agent/tools.ts` converts each zod schema to JSON Schema for Claude and parses the model's input with the same schema before `run`; `lib/agent/loop.ts` returns any thrown error to the model as an `is_error` tool result. Messages rewritten for the model are what this post would add. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
