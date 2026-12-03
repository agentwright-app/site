---
title: "Redact personal data before it reaches Claude: placeholders that survive every turn"
description: "A practical redaction step for a Claude-based product: which values to mask, stable placeholders that keep the prompt cache working, redacting tool results as well as user messages, restoring real values in tool inputs and in a streamed answer, and the limits of pattern matching."
date: 2026-12-29
slug: redact-personal-data-before-claude
tags: [ai, security, privacy, typescript]
---

<p class="lede">Users paste everything into a chat box: email addresses, phone numbers, card numbers, API keys, a customer's home address. Most of it the model does not need to do its job. This post adds a small redaction step in front of the model: obvious personal data becomes a placeholder on the way in, the real value comes back on the way out, and the prompt cache keeps working.</p>

## Why bother

Three reasons, in order of how often they matter:

1. **Your own logs and traces.** If you log prompts or [trace agent runs](/blog/trace-claude-agent-runs-postgres/), every value the user typed ends up in your logging system, your error tracker and your backups. Redacting before the model call usually means redacting before the log line too.
2. **Data minimisation.** Privacy laws and customers' security questionnaires ask what personal data you send to sub-processors. "Only what the task needs" is a much better answer than "whatever users type".
3. **Secrets.** A user who pastes a `.env` file to ask why their app fails has just sent a live key. You do not want it in a model request, a trace or a support screenshot.

What redaction is not: a guarantee. Pattern matching misses things (more on that below). Treat it as one layer that removes the obvious cases, not as a reason to relax everything else.

## Decide what to mask

Start with values that are easy to detect and rarely needed by the model:

| Kind | Example | Detect with |
|---|---|---|
| Email address | `jane@acme.com` | regex |
| Phone number | `+82 10-1234-5678` | regex, then digit count |
| Card number | `4242 4242 4242 4242` | regex, then a Luhn check |
| API keys and tokens | `sk-...`, `AKIA...`, `ghp_...` | known prefixes |
| IBAN | `DE89 3704 ...` | regex, then the checksum |

Leave out what the task needs. An agent that drafts an email to a customer needs that customer's name. An agent that answers questions about a contract needs the parties. Redaction is a per-product decision, not a library default.

Names and street addresses are the hard cases: no regex finds them reliably. If you need them masked, that is a job for a named-entity model, which is a bigger step than this post.

## Placeholders that stay the same on every turn

The naive version numbers values by order: `[EMAIL_1]`, `[EMAIL_2]`. That breaks in two ways. The same address can get a different number in a tool result than in the user's message, and the model then treats them as two people. And if the numbering of earlier messages ever shifts, the request prefix changes and the [prompt cache](/blog/prompt-caching-claude-agent-loop/) misses on every turn.

Derive the placeholder from the value instead, with a keyed hash per conversation:

```ts
import { createHmac } from "node:crypto";

type Rule = { kind: string; re: RegExp; valid?: (m: string) => boolean };

const RULES: Rule[] = [
  { kind: "KEY", re: /\b(?:sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36,})\b/g },
  { kind: "EMAIL", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { kind: "CARD", re: /\b(?:\d[ -]?){13,19}\b/g, valid: luhn },
  { kind: "PHONE", re: /\+?\d[\d ().-]{7,}\d/g, valid: (m) => m.replace(/\D/g, "").length >= 9 },
];

export function redactor(conversationKey: string) {
  const values = new Map<string, string>();   // placeholder -> real value

  const placeholder = (kind: string, value: string) => {
    const h = createHmac("sha256", conversationKey).update(value).digest("hex").slice(0, 6);
    const p = `[${kind}_${h}]`;
    values.set(p, value);
    return p;
  };

  return {
    redact(text: string): string {
      let out = text;
      for (const r of RULES) {
        out = out.replace(r.re, (m) => (r.valid && !r.valid(m) ? m : placeholder(r.kind, m)));
      }
      return out;
    },
    restore(text: string): string {
      return text.replace(/\[[A-Z]+_[0-9a-f]{6}\]/g, (p) => values.get(p) ?? p);
    },
  };
}

function luhn(m: string): boolean {
  const d = m.replace(/\D/g, "");
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return d.length >= 13 && sum % 10 === 0;
}
```

The same value always gives the same placeholder within a conversation, in any message and any tool result, and on every turn. Order matters in `RULES`: keys first, so a token that happens to contain digits is not caught as a phone number.

`conversationKey` is a random secret stored with the conversation (or derived from a server secret plus the conversation id). Keying the hash means a placeholder cannot be reversed by hashing guesses, and the same email gets different placeholders in different conversations.

Keep the stored conversation as the user wrote it (it is their data, in your database) and redact at send time, every time. Because the output is deterministic, redacting the whole history again on each turn produces the same bytes as last time, and the cache still hits.

## Tool results are the bigger source

Redacting the user's message is the obvious half. In most agents, more personal data arrives through tools: a CRM lookup, a support ticket, a database row, a fetched web page. Run the same redactor on every tool result before it goes back into the conversation:

```ts
const r = redactor(conversation.key);

const messages = history.map((m) => redactMessage(m, r));   // text blocks and tool_result content

// inside the loop, after a tool runs:
const result = await runTool(block.name, restoreDeep(block.input, r));
toolResults.push({ type: "tool_result", tool_use_id: block.id, content: r.redact(JSON.stringify(result)) });
```

Note `restoreDeep` on the way into the tool. If the model decides to call `send_email` with `to: "[EMAIL_3f9a2c]"`, the tool must receive the real address. The model never sees it; your code swaps it back just before the tool runs, and only for that call.

## Tell the model what the placeholders are

One static line in the system prompt is enough:

> Some values in this conversation are replaced with placeholders such as [EMAIL_3f9a2c]. Each one stands for a real value you cannot see. Use the placeholder exactly as written when you refer to that value or pass it to a tool.

Without it, the model sometimes "fixes" a placeholder or asks the user what it means. The line is the same for every user and every request, so it does not cost a cache miss.

## Putting values back in a streamed answer

The user should see their own data, not `[PHONE_b71c04]`. Restoring a finished answer is one `replace`. A [streamed answer](/blog/stream-claude-agent-sse-nextjs/) is harder, because a placeholder can be split across two text deltas: `"call [PHO"` and `"NE_b71c04] tomorrow"`.

Buffer only from an opening bracket until the placeholder is complete or clearly is not one:

```ts
function restoringStream(r: ReturnType<typeof redactor>, emit: (s: string) => void) {
  let held = "";
  return {
    push(delta: string) {
      held += delta;
      const open = held.lastIndexOf("[");
      // Nothing that could still become a placeholder: flush everything.
      if (open === -1 || held.indexOf("]", open) !== -1 || held.length - open > 24) {
        emit(r.restore(held));
        held = "";
        return;
      }
      emit(r.restore(held.slice(0, open)));
      held = held.slice(open);
    },
    end() { if (held) emit(r.restore(held)); held = ""; },
  };
}
```

The longest placeholder here is well under 24 characters, so at most a few characters wait for the next delta. Store the assistant's message in the conversation in its redacted form, as the model wrote it, and restore it again when you render history; that keeps the stored history and the model's view identical.

## Logs and traces

Log the redacted request, never the raw one, and do not log `restore` output. If you keep the placeholder map anywhere, it is personal data: keep it with the conversation, scope it to the user, and delete it with the conversation when the user [exports or deletes their data](/blog/export-delete-user-data-ai-saas/).

## Limits to be honest about

- **Regexes miss things.** Phone formats vary by country; an email split across lines is not matched; names and addresses are not covered at all.
- **False positives happen.** An order number can look like a phone number. Check the placeholder rate on real traffic and tighten rules that fire on things that are not personal data.
- **Context leaks.** "My neighbour at number 12, the dentist" identifies someone without any value a regex can catch.
- **Images and PDFs are not text.** A redactor on message text does nothing for an uploaded screenshot of an invoice.

Write tests with the examples you care about, including the ones that should *not* be masked, and add a case each time a miss shows up.

## Summary

- Mask what is easy to detect and not needed: emails, phones, cards (with a Luhn check), keys, IBANs.
- Derive placeholders from a keyed hash per conversation, so the same value gets the same placeholder in every message and on every turn, and the prompt cache still hits.
- Redact tool results, not only user messages; restore real values just before a tool runs.
- Add one static system prompt line explaining placeholders.
- Restore placeholders in streamed text with a small buffer from `[` to `]`.
- Redact logs too, and treat the placeholder map as user data.

<!-- site-only -->

*Agentwright Starter sends the user's message to Claude as written and stores each conversation per user in Postgres; it has no redaction step. Every Claude call goes through `runAgent` in `lib/agent/loop.ts`, which is the one place a step like this would go. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
