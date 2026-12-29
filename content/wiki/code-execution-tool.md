---
title: Code execution tool
slug: code-execution-tool
summary: The code execution tool is a Claude API server tool that lets the model run Bash commands and edit files in a sandboxed container on Anthropic's side. Output and generated files come back inside the same response.
kind: term
ring: 1
category: Claude API
aliases: [code-execution tool, sandboxed code execution, programmatic tool calling, bash_code_execution]
related: [tool-use, web-search-tool, stop-reason, token-counting, context-engineering, agent-loop]
figure: code-execution-tool-box.svg
figure_caption: The model works in a container without internet access; files go in and out by ID.
sources:
  - title: Code execution tool - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/code-execution-tool
    read: 2026-12-29
  - title: Server tools - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/tool-use/server-tools
    read: 2026-12-29
  - title: Pricing - Claude API Docs
    url: https://platform.claude.com/docs/en/about-claude/pricing
    read: 2026-12-29
  - title: Claude Developer Platform release notes - Claude API Docs
    url: https://platform.claude.com/docs/en/release-notes/overview
    read: 2026-12-29
updated: 2027-01-05
publish: 2027-01-05
---

## Overview

A language model predicts text, which makes it unreliable for long arithmetic, statistics over a large file or drawing a chart. With this tool it writes a program instead, runs it and reads the result. The documentation names non-trivial mathematics, data analysis, file parsing and simulation as cases where Claude runs code, and says that simple arithmetic is answered directly.[^1]

It is a *server tool*: the API runs the commands and returns call and result within one response, so the application does not execute anything.[^2] That separates it from the client-side Bash tool, whose commands run on the application's own machine.

## How it works

### Versions

The tool is enabled by an entry in `tools` with two fixed fields and no other parameters: `{"type": "code_execution_20250825", "name": "code_execution"}`. As documented on 29 December 2026:[^1]

| `type` | What it offers |
|---|---|
| `code_execution_20250522` | legacy, Python only |
| `code_execution_20250825` | Bash commands and file operations |
| `code_execution_20260120` | adds programmatic tool calling and a Python state that persists (neither works on Claude Haiku 4.5) |
| `code_execution_20260521` | same runtime; the description tells Claude about a limit of 90 seconds per Python cell in programmatic tool calling |

None of the last three needs a beta header. The dynamic filtering of the web search tool, from version `web_search_20260209`, needs `code_execution_20260120` or later where both are declared.[^1]

In *programmatic tool calling* the model's code calls the application's own tools. The API then returns a `tool_use` block whose `caller` field points to the code, and the code waits for the result.[^2]

### The container

| Property | Documented value[^1] |
|---|---|
| System | Linux (x86_64), Python 3.11 |
| Resources | 1 CPU, 5 GiB of memory, 5 GiB of workspace storage |
| Network | no internet access, so packages cannot be installed |
| Libraries | preinstalled, including pandas, NumPy, SciPy, scikit-learn, Matplotlib and openpyxl |
| Lifetime | expires 30 days after creation |

Each request gets a new container unless the `container` ID of an earlier response is sent along. A reused container still has its files.[^1] Test requests on the same date agreed: a file in `/tmp` was present in the next request with the ID and missing without it, and both a download and `pip install` failed.

### Files

![A file is uploaded through the Files API and named in a container_upload block; Claude works on it in the container; files written to the top level of OUTPUT_DIR come back as file IDs, which the application downloads; files elsewhere stay in the container](figure:code-execution-tool-files.svg "Only files at the top level of $OUTPUT_DIR leave the container.")

Input files are uploaded through the Files API and named in a `container_upload` block of the user message. For output, each Bash call has its own empty directory, `$OUTPUT_DIR`; files at its top level are captured, and their IDs are listed in the result. Anything written elsewhere stays in the container.[^1]

### Response

A response alternates between `server_tool_use` blocks and result blocks, followed by text. The two sub-tools have their own shapes:[^1]

| Sub-tool | Result block | Main fields |
|---|---|---|
| `bash_code_execution` | `bash_code_execution_tool_result` | `stdout`, `stderr`, `return_code`, `content` (files) |
| `text_editor_code_execution` | `text_editor_code_execution_tool_result` | depends on `view`, `create` or `str_replace` |

A program that fails is an ordinary result with a non-zero `return_code`. When the tool itself fails, the `content` of the result block is an error object with an `error_code`, such as `unavailable`, `execution_time_exceeded` or `output_file_too_large`.[^1] In the tests such responses still had the HTTP status 200. In a test on 29 December 2026 with Claude Haiku 5.5, a command that slept for 400 seconds ended in `execution_time_exceeded` after about 300 seconds. Another differed from the documentation: viewing a missing file is documented to give `file_not_found` and gave `unavailable`.

Two [[stop-reason|stop reasons]] need handling:[^2]

- **`pause_turn`.** The API can pause a long turn. The response is sent back unchanged, with the same tools and the `container` ID, and the model continues. Without the ID the turn goes on in a new container and its earlier files are lost. In one test, a request for 60 separate commands paused after 50 results; the last block was a call that had not run yet.
- **`tool_use`.** If the model calls a client tool and code execution together, the code execution call comes back without a result. It runs after the application has returned its own `tool_result`.

### Pricing and limits

Input and output tokens are billed as usual. The container time is free if the request also includes the web search or web fetch tool in version `20260209` or later. Otherwise it is billed by execution time, with a minimum of 5 minutes: 1,550 hours per organisation and month are free, and more cost 0.05 USD per hour and container. If files are attached to the request, time is billed even when the tool is not used.[^3]

The tool's description adds input tokens to every request. By the [[token-counting|token counting]] endpoint, declaring one of the three current versions raised a one-word request to Claude Opus 5.6 from 10 to 2,866 input tokens on 29 December 2026. The documentation also shows a `code_execution_requests` counter in `usage.server_tool_use`; the responses in the tests of that day did not contain it.

The tool is not eligible for zero data retention.[^1]

## Example

The script reads a response in the documented shapes and collects output, files and failures. The response is written by hand and its IDs are placeholders. It was run with Node.js 22; no API was called.

```js
function readRun(response) {
  const calls = new Map(), runs = [];
  for (const b of response.content) {
    if (b.type === "server_tool_use") calls.set(b.id, b);
    if (!b.type.endsWith("code_execution_tool_result")) continue;
    const call = calls.get(b.tool_use_id), r = b.content;
    calls.delete(b.tool_use_id);
    const did = call.input.command + (call.input.path ? ` ${call.input.path}` : "");
    if (r.error_code) runs.push({ did, outcome: `tool error: ${r.error_code}` });
    else if (r.type === "bash_code_execution_result")
      runs.push({ did, outcome: r.return_code === 0 ? "ok" : `exit ${r.return_code}`,
                  out: (r.stdout || r.stderr).trim(), files: r.content.map((f) => f.file_id) });
    else runs.push({ did, outcome: "ok" });
  }
  return { runs, unfinished: [...calls.keys()], next: nextStep(response) };
}

function nextStep({ stop_reason, container }) {
  if (stop_reason === "pause_turn") return `send content back unchanged, container ${container.id}`;
  if (stop_reason === "tool_use") return "run the client tools, return tool_result blocks";
  return "done";
}

const bash = (id, command) => ({ type: "server_tool_use", id, name: "bash_code_execution", input: { command } });
const result = (tool_use_id, stdout, stderr, return_code, files = []) => ({
  type: "bash_code_execution_tool_result", tool_use_id,
  content: { type: "bash_code_execution_result", stdout, stderr, return_code,
             content: files.map((file_id) => ({ type: "bash_code_execution_output", file_id })) },
});

const { runs, unfinished, next } = readRun({
  stop_reason: "pause_turn",
  container: { id: "container_example", expires_at: "2027-01-05T13:00:00Z" },
  content: [
    { type: "server_tool_use", id: "s1", name: "text_editor_code_execution",
      input: { command: "create", path: "plot.py", file_text: "..." } },
    { type: "text_editor_code_execution_tool_result", tool_use_id: "s1",
      content: { type: "text_editor_code_execution_create_result", is_file_update: false } },
    bash("s2", "python plot.py"), result("s2", "", "KeyError: 'date'\n", 1),
    bash("s3", "python plot.py --col day"), result("s3", "saved chart.png\n", "", 0, ["file_example"]),
    bash("s4", "sleep 400"),
    { type: "bash_code_execution_tool_result", tool_use_id: "s4",
      content: { type: "bash_code_execution_tool_result_error", error_code: "execution_time_exceeded" } },
    bash("s5", "ls"),
  ],
});
for (const r of runs) console.log(r);
console.log("without result:", unfinished);
console.log("next:", next);
```

Saved as an `.mjs` file and run, it prints:

```text
{ did: 'create plot.py', outcome: 'ok' }
{
  did: 'python plot.py',
  outcome: 'exit 1',
  out: "KeyError: 'date'",
  files: []
}
{
  did: 'python plot.py --col day',
  outcome: 'ok',
  out: 'saved chart.png',
  files: [ 'file_example' ]
}
{ did: 'sleep 400', outcome: 'tool error: execution_time_exceeded' }
without result: [ 's5' ]
next: send content back unchanged, container container_example
```

The failed first run is normal: the model sees the error message and corrects its command. The call `s5` has no result because the turn paused before it ran. A real request needs an API key:

```bash
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "content-type: application/json" \
  -d '{"model": "claude-opus-5-6", "max_tokens": 4096,
       "tools": [{"type": "code_execution_20250825", "name": "code_execution"}],
       "messages": [{"role": "user", "content": "Run code to compute the standard deviation of 3, 7, 8, 12 and 20."}]}'
```

## Common mistakes

- **Expecting a package or a download from the internet.** Only the preinstalled libraries are there.[^1]
- **Writing results outside `$OUTPUT_DIR`, or in a subfolder of it.** They are not returned.[^1]
- **Checking only the HTTP status.** A failed command or an exceeded time limit is inside a successful response.
- **Treating `pause_turn` as the end.** The answer is then incomplete.[^2]
- **Confusing the sandbox with the application's machine.** When a client-side shell tool is offered as well, the model has two environments that do not share files or state, and it can mix them up.[^1]
- **Leaving it out of cost estimates.** The description, the commands and the output all count as tokens.[^3]

## History

| Date | Event |
|---|---|
| 22 May 2025 | The tool launches in beta and runs Python code.[^4] |
| 2 September 2025 | A second version replaces it, with Bash commands and direct file editing.[^4] |
| 24 November 2025 | Programmatic tool calling enters beta.[^4] |
| 17 February 2026 | The beta header is no longer needed, and use together with web search or web fetch becomes free of extra charge.[^4] |
| 11 June 2026 | Version `code_execution_20260521` is added.[^4] |
