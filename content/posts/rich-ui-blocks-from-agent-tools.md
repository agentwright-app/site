---
title: "Tables, charts and cards in agent answers: render tool results as UI, not markdown"
description: "How to show structured results from a Claude agent as real UI components: tools that return typed display blocks, streaming them to the browser as separate events, letting the model refer to a block instead of retyping its data, and keeping the numbers on screen exactly the ones the tool returned."
date: 2027-01-20
slug: rich-ui-blocks-from-agent-tools
tags: [ai, nextjs, react, typescript]
---

<p class="lede">The agent looks up last month's invoices and answers with a markdown table it typed out itself. It looks fine, until a user notices that one total on screen differs from the database. The model copied 14 numbers and got one wrong. When the data comes from a tool, show it from the tool, as a real table or chart, and let the model write the words around it.</p>

## Why the model should not retype data

Asking the model to reproduce tool output in its answer has three costs:

- **Accuracy.** Copying many numbers is where small mistakes happen, and a wrong number in a table looks authoritative.
- **Tokens.** Every number is output tokens, the expensive kind, and the same data already came in as input.
- **Format.** Markdown tables do not sort, filter, chart or link.

The model is good at choosing what to show and explaining it. Your UI is good at showing it exactly.

## Tools that return display blocks

Let a tool return, next to its data for the model, a typed block for the screen:

```ts
type DisplayBlock =
  | { kind: "table"; id: string; columns: { key: string; label: string; format?: "usd" | "date" | "int" }[]; rows: Record<string, unknown>[] }
  | { kind: "chart"; id: string; type: "line" | "bar"; x: string; series: { key: string; label: string }[]; rows: Record<string, unknown>[] }
  | { kind: "card"; id: string; title: string; fields: { label: string; value: string }[]; href?: string };

type ToolOutput = { forModel: unknown; display?: DisplayBlock[] };
```

The tool runner sends `forModel` back to Claude as the tool result, and sends `display` to the browser as its own event. They can differ: the model may only need totals and a row count, while the screen gets every row.

```ts
const out = await tool.run(input);
if (out.display) for (const block of out.display) send({ event: "display", data: block });
return { type: "tool_result", tool_use_id: id, content: JSON.stringify({ ...summarize(out.forModel), display_ids: out.display?.map((b) => b.id) }) };
```

Sending the model a summary instead of every row also keeps [large tool results](/blog/large-tool-results-agent-token-costs/) from filling the context.

## Let the model refer to blocks

Tell the model, in the system prompt or the tool description, that results with a `display_id` are already shown to the user:

```text
When a tool result includes display_ids, the user already sees that data as a table or chart under your
answer. Do not repeat the rows. Refer to it ("in the table below") and explain what matters: the trend,
the outlier, the answer to the question.
```

The answer gets shorter and better: "March is the outlier: two large refunds, shown in the table below" instead of fourteen copied rows.

## Rendering on the client

The client keeps text and blocks in the order they arrived and renders each block with a component:

```tsx
function Block({ block }: { block: DisplayBlock }) {
  switch (block.kind) {
    case "table": return <DataTable columns={block.columns} rows={block.rows} />;
    case "chart": return <Chart type={block.type} x={block.x} series={block.series} rows={block.rows} />;
    case "card":  return <InfoCard {...block} />;
  }
}
```

Format numbers in the component from the column's `format`, never from strings the model wrote. A `usd` column shows `$1,204.50` from the number `1204.5`, the same way on every page of your product.

If you [stream over SSE](/blog/stream-claude-agent-sse-nextjs/), `display` is one more event type next to text and tool events. Blocks often arrive before the model's explanation, which reads naturally: the data appears, then the commentary.

## Store blocks with the conversation

Save display blocks with the assistant message they belong to, so a reloaded conversation looks the same. Store the data the block showed at the time, not a query to run again: an answer about "last month's invoices" should keep showing the invoices it talked about.

Keep blocks private like the rest of the conversation. If you offer [shared links](/blog/share-agent-conversations-public-links/), decide whether blocks are included; they often contain exactly the account data a share should leave out.

## When the model should make the table

Not every table comes from a tool. Comparisons, pros and cons, a summary of options: there the model writes the content, and markdown is the right format. The rule of thumb: if the cells come from your data, render them from your data. If the cells are the model's own words, let it write them.

## Summary

- Do not let the model retype tool data; it costs accuracy and output tokens.
- Tools return a summary for the model and typed display blocks for the screen.
- Stream blocks as their own events; tell the model they are already shown.
- Render blocks with components and format numbers from the data.
- Store blocks with the message so reloads look the same.
- Markdown is fine for the model's own content.

<!-- site-only -->

*Agentwright Starter's agent route streams `text`, `tool_call` and `tool_result` events over SSE (`app/api/agent/route.ts`) to the chat component in `components/chat.tsx`. Display blocks are not included; they are one more event type on the same stream. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
