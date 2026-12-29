---
title: OAuth
slug: oauth
summary: OAuth is an authorization framework that lets an application access a protected service on a user's behalf without the user's password. The application receives an access token with limited rights; remote MCP servers use it to control access.
kind: term
ring: 3
category: Protocols
aliases: [OAuth 2.0, OAuth 2.1, PKCE, Proof Key for Code Exchange, authorization code flow, MCP authorization, access token, access tokens, refresh token, refresh tokens]
related: [model-context-protocol, api-keys, webhook-signature-verification, prompt-injection, http-status-codes]
figure: oauth-roles.svg
figure_caption: The client never sees the password; it presents a token instead.
sources:
  - title: "RFC 6749: The OAuth 2.0 Authorization Framework"
    url: https://www.rfc-editor.org/rfc/rfc6749
    read: 2026-12-29
  - title: "The OAuth 2.1 Authorization Framework (Internet-Draft, draft-ietf-oauth-v2-1)"
    url: https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/
    read: 2026-12-29
  - title: "Authorization - Model Context Protocol specification, revision 2026-07-28"
    url: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
    read: 2026-12-29
  - title: "Authorization server discovery - Model Context Protocol specification, revision 2026-07-28"
    url: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/authorization-server-discovery
    read: 2026-12-29
  - title: "Client registration - Model Context Protocol specification, revision 2026-07-28"
    url: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration
    read: 2026-12-29
  - title: "Security considerations - Model Context Protocol specification, revision 2026-07-28"
    url: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/security-considerations
    read: 2026-12-29
  - title: "RFC 7636: Proof Key for Code Exchange by OAuth Public Clients"
    url: https://www.rfc-editor.org/rfc/rfc7636
    read: 2026-12-29
  - title: "RFC 9728: OAuth 2.0 Protected Resource Metadata"
    url: https://www.rfc-editor.org/rfc/rfc9728
    read: 2026-12-29
  - title: "RFC 8414: OAuth 2.0 Authorization Server Metadata"
    url: https://www.rfc-editor.org/rfc/rfc8414
    read: 2026-12-29
  - title: "RFC 8707: Resource Indicators for OAuth 2.0"
    url: https://www.rfc-editor.org/rfc/rfc8707
    read: 2026-12-29
  - title: "RFC 7591: OAuth 2.0 Dynamic Client Registration Protocol"
    url: https://www.rfc-editor.org/rfc/rfc7591
    read: 2026-12-29
  - title: "Authorization - Model Context Protocol specification, revision 2025-03-26"
    url: https://modelcontextprotocol.io/specification/2025-03-26/basic/authorization
    read: 2026-12-29
  - title: "Authorization - Model Context Protocol specification, revision 2025-06-18"
    url: https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization
    read: 2026-12-29
  - title: "Authorization - Model Context Protocol specification, revision 2025-11-25"
    url: https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization
    read: 2026-12-29
updated: 2027-01-04
publish: 2027-01-04
---

## Overview

Without a delegation protocol, a user who wants one program to read data held by another service would have to hand over a password, which gives full and lasting access. OAuth separates the two: the user signs in at the service's own authorization server and approves a request, and the program receives a token that stands for that approval, with a limited scope and lifetime.[^1]

OAuth is about authorization, meaning what a client may do. Version 2.0 was published as RFC 6749 in October 2012.[^1] OAuth 2.1 is a draft, not yet an RFC (version 18, dated 11 December 2026), that merges later security practice into the core text.[^2] This article uses the [[model-context-protocol|Model Context Protocol]] (MCP) as its worked case, because the protocol builds its authorization on OAuth 2.1.[^3]

## How it works

### Roles

| Role[^1] | Task | In MCP[^3] |
|---|---|---|
| Resource owner | grants access | usually the user |
| Client | makes requests on the owner's behalf | the MCP client, such as an agent application |
| Resource server | holds the protected data and checks access tokens | the remote MCP server |
| Authorization server | authenticates the owner and issues access tokens | a separate service, or one hosted with the MCP server |

### Authorization code with PKCE

The usual flow for a user in a browser is the *authorization code* grant. The client sends the browser to the authorization server; the user signs in and approves; the browser returns to the client with a short-lived code; the client exchanges the code for an access token in a direct request.[^1]

The code passes through the browser, where another program might intercept it. *Proof Key for Code Exchange* (PKCE, RFC 7636, September 2015) makes a stolen code useless. The client invents a random *verifier* of 43 to 128 characters and sends only its SHA-256 hash, the *challenge*, with the first request. In the exchange it sends the verifier itself, and the server checks that the hash matches.[^7]

![The client makes a random verifier and its hash, the challenge. The challenge goes with the authorization request; the verifier goes with the token request; the server hashes the verifier and compares. A thief with only the code lacks the verifier](figure:oauth-pkce.svg "PKCE ties the code to the client that asked for it.")

### Tokens and scopes

An *access token* is sent with each request in the header `Authorization: Bearer <token>`. A *refresh token*, if one is issued, obtains new access tokens without asking the user again. A *scope* is a string that names a permission, for example `files:read`.[^1]

A token should also be tied to its destination. With the `resource` parameter (RFC 8707) the client names the server for which it wants the token, so that a token for one service can be refused by another.[^10]

### OAuth 2.1 compared with 2.0

According to the draft, the main differences are:[^2]

- PKCE is part of the authorization code flow by default, and its `plain` method is removed.
- Redirect addresses are compared by exact string matching.
- The implicit grant and the password grant are omitted.
- Access tokens may not be sent in the query string of a URL.
- Refresh tokens of public clients must be bound to the sender or usable only once.

### OAuth in the Model Context Protocol

Authorization is optional in MCP. Servers reached over HTTP that support it should follow the specification, while local servers that run over standard input and output should take credentials from their environment.[^3] The requirements below are those of revision 2026-07-28, the latest on 29 December 2026.

![Sequence between MCP client, MCP server and authorization server: a request without token gets 401 and the address of the metadata; the client reads the resource metadata, then the authorization server metadata; the user approves in a browser; the client exchanges code and verifier for a token; the request is repeated with the token](figure:oauth-mcp-sequence.svg "Discovery and sign-in when an MCP client meets a protected server for the first time.")

**Discovery.** A client can begin with only the server's address. The MCP server must publish protected resource metadata (RFC 9728), which names its authorization server. The client finds it through the `resource_metadata` value in the `WWW-Authenticate` header of a 401 response, or at a well-known address such as `/.well-known/oauth-protected-resource`.[^4][^8] The authorization server in turn publishes its endpoints as authorization server metadata (RFC 8414) or through OpenID Connect discovery; clients must support both.[^4][^9]

**Client registration.** An authorization server has to know the client. The specification lists the methods in this order of preference:[^5]

| Method | How the client is known | Status in revision 2026-07-28 |
|---|---|---|
| Pre-registration | an identifier agreed in advance | first choice where available |
| Client ID Metadata Document | the client identifier is an HTTPS address of a JSON file that describes the client | recommended (SHOULD) |
| Dynamic Client Registration (RFC 7591)[^11] | the client registers itself through an endpoint and receives an identifier | deprecated; optional, kept for backwards compatibility |

Dynamic registration was recommended in the revisions of March and June 2025,[^12][^13] so older guides still present it as the normal way.

**Requests.** The client must use PKCE, with the `S256` method when it can, and must refuse to continue if the server's metadata does not show PKCE support.[^6] It must send the `resource` parameter in both the authorization and the token request.[^3]

**Token checks.** The MCP server must verify that a token was issued for it, and must not pass the client's token on to another service. A missing, invalid or expired token is answered with [[http-status-codes|status]] 401, a token with too few rights with 403 and the error `insufficient_scope`, after which the client may ask the user for more.[^3][^6]

## Example

The script implements both sides of PKCE and the audience check. The verifier and challenge are the published test vector of RFC 7636, Appendix B; the addresses are examples. It was run with Node.js 22 and uses no network.

```js
import { createHash, randomBytes } from "node:crypto";

const challengeOf = (verifier) => createHash("sha256").update(verifier, "ascii").digest("base64url");

// Test vector from RFC 7636, Appendix B
const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
console.log(challengeOf(verifier));
console.log("matches the RFC:", challengeOf(verifier) === "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
console.log("fresh verifier length:", randomBytes(32).toString("base64url").length);

// 1. Client: the address opened in the browser. Only the challenge leaves the client.
const resource = "https://mcp.example.com/mcp";
const url = new URL("https://auth.example.com/authorize");
url.search = new URLSearchParams({
  response_type: "code", client_id: "https://app.example.com/client.json",
  redirect_uri: "http://localhost:3000/callback", scope: "files:read", state: "af0ifjsldkj",
  code_challenge: challengeOf(verifier), code_challenge_method: "S256", resource,
});
console.log([...url.searchParams.keys()].join(" "));

// 2. Authorization server: remembers the challenge with the code; the code works once.
const codes = new Map([["code-1", { challenge: url.searchParams.get("code_challenge"), resource }]]);
function exchange(code, codeVerifier) {
  const saved = codes.get(code);
  if (!saved) return { error: "invalid_grant" };
  codes.delete(code);
  if (challengeOf(codeVerifier) !== saved.challenge) return { error: "invalid_grant" };
  return { token_type: "Bearer", claims: { aud: saved.resource, scope: "files:read" } };
}

// 3. MCP server: is the token for this server, and does it carry the scope?
function check(token, self, scope) {
  if (!token || token.aud !== self) return 401;
  return token.scope.split(" ").includes(scope) ? 200 : 403;
}

const good = exchange("code-1", verifier);
console.log("right verifier:", good.claims);
console.log("code used again:", exchange("code-1", verifier));
codes.set("code-2", { challenge: challengeOf(verifier), resource });
console.log("stolen code, wrong verifier:", exchange("code-2", "x".repeat(43)));
console.log("this server, files:read:", check(good.claims, resource, "files:read"));
console.log("this server, files:write:", check(good.claims, resource, "files:write"));
console.log("another server:", check(good.claims, "https://other.example.com/mcp", "files:read"));
```

Saved as an `.mjs` file and run, it prints:

```text
E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
matches the RFC: true
fresh verifier length: 43
response_type client_id redirect_uri scope state code_challenge code_challenge_method resource
right verifier: { aud: 'https://mcp.example.com/mcp', scope: 'files:read' }
code used again: { error: 'invalid_grant' }
stolen code, wrong verifier: { error: 'invalid_grant' }
this server, files:read: 200
this server, files:write: 403
another server: 401
```

The token is shown here as plain claims. A real one is signed or looked up at the authorization server, and that check comes before the others.

## Common mistakes

- **Accepting any valid token.** A token issued for another service must be rejected, or one compromised service opens the rest.[^6]
- **Passing the client's token to an upstream API.** MCP forbids it; the server needs a separate token of its own for that API.[^6]
- **Leaving out `state` or loose matching of redirect addresses.** Both open the way to redirected or forged responses.[^6]
- **Building only on dynamic registration.** In the current MCP revision it is the deprecated fallback.[^5]
- **Taking OAuth for a login protocol.** An access token says what a client may do; authenticating users is the subject of OpenID Connect, which builds on OAuth.[^2]
- **Assuming that authorization stops misuse by the model.** A client with a valid token can still be steered by a [[prompt-injection|prompt injection]] within the granted scopes, which is a reason to keep scopes narrow.

## History

| Date | Event |
|---|---|
| October 2012 | OAuth 2.0 is published as RFC 6749.[^1] |
| September 2015 | PKCE is published as RFC 7636.[^7] |
| 26 March 2025 | MCP revision 2025-03-26 describes authorization based on OAuth 2.1, with dynamic registration recommended.[^12] |
| April 2025 | Protected resource metadata is published as RFC 9728.[^8] |
| 18 June 2025 | MCP revision 2025-06-18 requires protected resource metadata from servers.[^13] |
| 25 November 2025 | MCP revision 2025-11-25 recommends Client ID Metadata Documents and makes dynamic registration optional.[^14] |
| 28 July 2026 | MCP revision 2026-07-28 deprecates dynamic registration.[^5] |
