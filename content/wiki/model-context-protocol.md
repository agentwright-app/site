---
title: Model Context Protocol
slug: model-context-protocol
summary: The Model Context Protocol (MCP) is an open protocol, based on JSON-RPC 2.0, through which applications built on language models connect to external servers that offer tools, data and prompt templates.
kind: term
ring: 1
category: Protocols
aliases: [MCP, MCP server, MCP servers, MCP client, MCP clients]
related: [tool-use, agent-loop, json-rpc, json-schema, prompt-injection, oauth]
figure: mcp-roles.svg
figure_caption: A host holds clients; each client talks to one server over JSON-RPC.
sources:
  - title: Specification - Model Context Protocol
    url: https://modelcontextprotocol.io/specification/latest
    read: 2026-12-10
  - title: Base protocol overview (2026-07-28) - Model Context Protocol
    url: https://modelcontextprotocol.io/specification/2026-07-28/basic
    read: 2026-12-10
  - title: Versioning and compatibility (2026-07-28) - Model Context Protocol
    url: https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
    read: 2026-12-10
  - title: Transports (2026-07-28) - Model Context Protocol
    url: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports
    read: 2026-12-10
  - title: Tools (2026-07-28) - Model Context Protocol
    url: https://modelcontextprotocol.io/specification/2026-07-28/server/tools
    read: 2026-12-10
  - title: Introducing the Model Context Protocol - Anthropic
    url: https://www.anthropic.com/news/model-context-protocol
    read: 2026-12-10
  - title: MCP connector - Claude API Docs
    url: https://platform.claude.com/docs/en/agents-and-tools/mcp-connector
    read: 2026-12-10
updated: 2026-12-10
---

## Overview

Before MCP, an application that wanted a model to use a company's issue tracker, a database or a file system wrote its own integration for each one. MCP standardises that connection: a service is wrapped once as an MCP server, and any application that implements an MCP client can use it. The specification names the Language Server Protocol, which did the same for programming-language support in editors, as an inspiration.[^1]

The protocol defines three roles:[^1]

- **Host**: the application the user works in, such as an IDE, a chat application or an agent, which starts connections.
- **Client**: a connector inside the host; each client talks to one server.
- **Server**: a program or service that offers capabilities to clients.

Messages follow [[json-rpc|JSON-RPC 2.0]], as requests, responses and one-way notifications.[^2]

![A host with a model and two clients; one client talks to a local server over stdio, the other to a remote server over Streamable HTTP](figure:mcp-architecture.svg "One host can connect to several servers, local and remote, through one client each.")

## How it works

**Features.** Servers may offer three kinds of features, and clients may offer one in return:[^1][^2]

| Side | Feature | Described in the specification as |
|---|---|---|
| Server | Tools | functions for the model to execute |
| Server | Resources | context and data, for the user or the model to use |
| Server | Prompts | templated messages and workflows for users |
| Client | Elicitation | a server's request for more information from the user |

The specification revision of 28 July 2026 marks two older client features, sampling and root directory lists, as deprecated, along with logging.[^2]

**Tools.** A server lists its tools in answer to `tools/list`. Each tool has a `name`, an optional `description`, an `inputSchema` in [[json-schema|JSON Schema]] and, optionally, an `outputSchema`. The client runs a tool with `tools/call`. Failures the model could fix, such as a bad argument, come back as a normal result with `isError: true`; malformed requests and unknown tools come back as JSON-RPC errors.[^5] In a host, the client typically turns the listed tools into tool definitions for the model, and turns each tool call the model makes into a `tools/call` request, so MCP sits underneath ordinary tool use.

![Sequence: client lists tools, offers them to the model, the model picks one, the client sends tools/call and passes the result back](figure:mcp-sequence.svg "The model chooses; the client carries the call to the server and the result back.")

**Stateless requests.** In the 2026-07-28 revision, every request carries its protocol version, client capabilities and, optionally, client identity in a `_meta` field, and a server must not rely on earlier requests on the same connection for that context.[^2] There is no opening handshake. A server that does not support the requested version answers with an `UnsupportedProtocolVersionError` (code -32022) listing the versions it does support, and every server must implement `server/discover` so that a client can ask in advance.[^3] State that has to span several calls, such as a shopping cart, is referenced by an explicit identifier passed on each call.[^5]

| | Revisions up to 2025-11-25 | Revision 2026-07-28 |
|---|---|---|
| Session start | `initialize` handshake | none; each request is self-contained |
| Version and capabilities | negotiated once per session | sent in `_meta` on every request |
| Server-initiated requests | allowed | not part of the core message patterns |

The specification calls the older revisions "legacy" and describes how a client or server that supports both detects which kind it is talking to.[^3][^4]

**Transports.** Two standard transports are defined: *stdio*, in which the client launches the server as a subprocess and exchanges newline-delimited messages over its standard streams, and *Streamable HTTP*, in which each message is an HTTP POST to one endpoint and replies come back as JSON or as a server-sent-event stream. Custom transports are allowed if they keep the message format.[^4] For HTTP transports the specification defines an authorization framework; stdio servers take credentials from their environment instead.[^2]

**Security.** The specification states that tools amount to arbitrary code execution, that hosts must obtain the user's consent before invoking a tool, and that tool descriptions and annotations are untrusted unless the server is trusted.[^1] Its tools section recommends a human able to deny each tool call.[^5]

## Example

A `tools/call` request in the 2026-07-28 revision, with the required `_meta` fields, and the server's reply, adapted from the specification's examples:[^2][^5]

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "get_weather",
    "arguments": { "location": "New York" },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { "name": "ExampleClient", "version": "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
```

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "result": {
    "resultType": "complete",
    "content": [
      { "type": "text", "text": "Current weather in New York:\nTemperature: 72°F\nConditions: Partly cloudy" }
    ],
    "isError": false
  }
}
```

**Use from the Claude API.** The Messages API has an MCP connector, in beta on 10 December 2026, that lets a request name remote MCP servers by URL so that the API acts as the client. It supports only the tools part of the specification and only servers reachable over HTTP; local stdio servers, resources and prompts need a client run by the application itself.[^7]

## Common mistakes

- **Treating tool descriptions as trusted.** A server's descriptions and results reach the model and can carry injected instructions; see [[prompt-injection|prompt injection]].
- **Relying on connection state.** Under the 2026-07-28 revision, a server that remembers context per connection breaks clients that interleave unrelated requests on one connection.[^2]
- **Name collisions.** Tool names are unique only within one server; a host that merges several servers needs a disambiguation scheme, such as a server prefix.[^5]
- **Unstable tool order.** The specification asks servers to list tools in a deterministic order, which also keeps prompt caches valid when the list is sent to a model.[^5]
- **Marking secrets as headers.** Parameters mirrored into HTTP headers are visible to proxies and load balancers, so the specification advises against doing it for passwords, keys or personal data.[^5]

## History

| Date or revision | Event |
|---|---|
| 25 November 2024 | Anthropic announces MCP as an open standard, with the specification, SDKs, local server support in the Claude desktop apps and a repository of reference servers.[^6] |
| revisions up to 2025-11-25 | Sessions opened with an `initialize` handshake; the specification now calls these revisions legacy.[^3] |
| revision 2026-07-28 | Revision with stateless, self-describing requests and `server/discover`.[^3] |
