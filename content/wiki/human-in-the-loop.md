---
title: Human-in-the-loop
slug: human-in-the-loop
summary: Human-in-the-loop (HITL) is a design in which an AI agent or other automated system pauses for a person to approve, reject or correct its next step. In agents it usually means approving tool calls that have consequences before they run.
kind: term
ring: 2
category: Agent architecture
aliases: [human in the loop, HITL, human approval, approval gate, approval gates, tool approval]
related: [tool-use, agent-loop, prompt-injection, model-context-protocol, idempotency]
figure: human-in-the-loop-gate.svg
figure_caption: Each tool call is allowed, denied, or held for a person.
sources:
  - title: Tools (2026-07-28) - Model Context Protocol
    url: https://modelcontextprotocol.io/specification/2026-07-28/server/tools
    read: 2026-12-11
  - title: LLM06:2025 Excessive Agency - OWASP Gen AI Security Project
    url: https://genai.owasp.org/llmrisk/llm062025-excessive-agency/
    read: 2026-12-11
  - title: Building effective agents - Anthropic
    url: https://www.anthropic.com/engineering/building-effective-agents
    read: 2026-12-11
  - title: Handle approvals and user input - Claude Agent SDK Docs
    url: https://code.claude.com/docs/en/agent-sdk/user-input
    read: 2026-12-11
  - title: Configure permissions - Claude Agent SDK Docs
    url: https://code.claude.com/docs/en/agent-sdk/permissions
    read: 2026-12-11
  - title: Handle tool calls - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls
    read: 2026-12-11
updated: 2026-12-15
publish: 2026-12-15
---

## Overview

An agent decides its next step from model output, and model output can be wrong or manipulated. Anthropic's article on building agents notes that their autonomy brings higher costs and the potential for compounding errors, and describes agents that pause for human feedback at checkpoints or when they meet a blocker.[^3] Human-in-the-loop is the general name for such pauses. The person may confirm an action, reject it, edit its arguments, or answer a question the agent cannot resolve alone.

Two widely used references make it a recommendation for tools. The Model Context Protocol specification says that, for trust, safety and security, there should always be a human in the loop with the ability to deny tool invocations, and that applications should show which tools are exposed, indicate when they are invoked, and present confirmation prompts.[^1] OWASP's 2025 list of risks for applications built on [[large-language-model|large language models]] names *excessive autonomy*, an application that fails to independently verify and approve high-impact actions, as one root cause of excessive agency, and lists requiring human approval of high-impact actions before they are taken among the mitigations.[^2]

## How it works

### Where the pause fits

With client tools, the model only asks for a call; the application runs it.[^6] That gap between the `tool_use` block and its execution is where an approval gate sits. The gate classifies each call, and only calls that need a person are held. Every `tool_use` block still needs a `tool_result` in the next request, even when the tool did not run,[^6] so a rejection is reported to the model as an error result rather than silently dropped. The model then sees the refusal and can choose another approach.

![Sequence between the model, the application and a person: the model requests send_email; the application holds the call, saves the conversation and asks the person; later the person approves; the application runs the tool and sends the tool_result; the model continues](figure:human-in-the-loop-sequence.svg "Approval splits one loop turn in two; the history waits in storage.")

### Approval policies

| Policy | What a person sees | Cost | Typical use |
|---|---|---|---|
| Approve every call | each tool call | slow; a prompt for every step | early testing, small tool sets |
| Approve by rule | calls matched as risky (writes, payments, messages) | needs a maintained list of tools and patterns | most production agents |
| Deny by rule | nothing; the call is refused | none | tools or arguments never wanted |
| Review afterwards | logs or a summary | mistakes happen before review | reversible, low-risk actions |

OWASP's own example is an email assistant that could be tricked by an indirect [[prompt-injection|prompt injection]] into forwarding sensitive mail; requiring the user to review and send every drafted message removes the excessive autonomy.[^2] It also notes that approval can live in a downstream system, outside the language model application itself.[^2]

### An implementation: the Claude Agent SDK

As documented on 11 December 2026, the Claude Agent SDK evaluates each tool request in a fixed order: hooks, deny rules, ask rules, the permission mode, allow rules, and finally a `canUseTool` callback supplied by the application. A deny rule wins even in the mode that otherwise bypasses permissions.[^5] The callback receives the tool name and its input and returns either allow, optionally with changed input, or deny with a message that the model sees.[^4] The documentation notes that the callback can stay pending indefinitely, and recommends deferring the call through a hook, so that the process can exit and resume later from the saved session, when a person may take longer to answer than a process can wait.[^4]

## Example

The following Node.js script implements a gate with three outcomes and an approval that is bound to the exact arguments, so that what runs is what the person saw. It was run with Node.js 22; no model was called, and the calls are written in the documented `tool_use` shape.

```js
import { createHash } from "node:crypto";

const POLICY = { get_invoice: "allow", send_email: "ask", delete_customer: "deny" };
const pending = new Map();                       // approval id -> { call, digest }; a database table in practice
const digest = (call) => createHash("sha256").update(JSON.stringify([call.name, call.input])).digest("hex");

function gate(call) {                            // called for each tool_use block before anything runs
  const rule = POLICY[call.name] ?? "deny";      // unknown tools are denied
  if (rule === "allow") return { run: true };
  if (rule === "deny") return { result: refusal(call, "This tool is not available to the agent.") };
  pending.set(call.id, { call, digest: digest(call) });
  return { waitFor: call.id };                   // the loop stops here and saves its history
}

function decide(approvalId, approved, callToRun) {   // called later, when a person has decided
  const p = pending.get(approvalId);
  pending.delete(approvalId);
  if (!p) return { error: "no such approval (already used or expired)" };
  if (!approved) return { result: refusal(p.call, "The user declined this action.") };
  if (digest(callToRun) !== p.digest) return { error: "arguments changed after approval" };
  return { run: true };
}

const refusal = (call, text) => ({ type: "tool_result", tool_use_id: call.id, content: text, is_error: true });

const email = { id: "toolu_1", name: "send_email", input: { to: "client@example.com", subject: "Invoice 1042" } };
console.log(gate({ id: "toolu_0", name: "get_invoice", input: { id: 1042 } }));
console.log(gate({ id: "toolu_9", name: "delete_customer", input: { id: 7 } }).result.content);
console.log(gate(email));
console.log(decide("toolu_1", true, email));
console.log(decide("toolu_1", true, email));
gate(email);
console.log(decide("toolu_1", true, { ...email, input: { ...email.input, to: "attacker@example.net" } }));
gate(email);
console.log(decide("toolu_1", false, email).result.content);
```

It printed, line by line: `{ run: true }` for the read-only tool; `This tool is not available to the agent.` for the denied one; `{ waitFor: 'toolu_1' }` when the email was held; `{ run: true }` once approved; `{ error: 'no such approval (already used or expired)' }` when the same approval was used a second time; `{ error: 'arguments changed after approval' }` when the recipient was swapped after the person had approved; and `The user declined this action.` for a rejection, which goes back to the model as an `is_error` result.

## Common mistakes

- **Approving a summary instead of the call.** A person who approves "send the invoice" has not seen the recipient; the prompt shows the actual arguments, and the approval is bound to them.
- **Asking about everything.** When every call needs a click, approvals become reflexes; rules let routine reads through and keep prompts for actions with consequences.
- **Holding a process open.** A person may answer hours later. Saving the conversation and the pending call, and resuming from storage, survives restarts.[^4]
- **Dropping a rejected call.** The next request still needs a `tool_result` for every `tool_use`, failed or refused.[^6]
- **Trusting tool metadata.** The MCP specification says clients must treat tool annotations as untrusted unless they come from a trusted server,[^1] so a server's claim that a tool is harmless is not a reason to skip approval.
- **Running an approved action twice.** A retry after a timeout can repeat an approved side effect unless the execution is idempotent.
