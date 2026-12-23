---
title: "Upgrading an AI SaaS from Next.js 15 to 16: what changed for us and what to check"
description: "Notes from moving a Next.js agent SaaS with streaming routes, Auth.js and webhooks to Next.js 16: Turbopack builds, middleware renamed to proxy, async request APIs, next lint removed, generated files to keep out of git, the AGENTS.md block next dev writes, and the checks we ran before shipping."
date: 2027-01-08
slug: upgrade-ai-saas-nextjs-15-to-16
tags: [nextjs, typescript, webdev, ai]
---

<p class="lede">We moved a Next.js agent SaaS codebase from Next.js 15 to 16 in November. It has the usual parts of an AI SaaS: a streaming agent route, Auth.js sign-in, billing webhooks, a usage page. No file in the app itself had to change. Almost everything that did change was in project files and tooling. These are the notes, in the order we hit them.</p>

## Before you start: read the docs that ship with Next.js

Next.js 16 ships its documentation inside the package, matched to the installed version, under `node_modules/next/dist/docs/`. The upgrade guide is in `01-app/02-guides/upgrading/version-16.md`. If a coding agent helps you with the upgrade, point it there: its training data describes older versions, and the bundled docs describe the one you installed.

## Node.js 20.9 or later

Next.js 16 needs Node.js 20.9 or later. Check your local version, your CI image and your hosting platform's runtime setting. We added an `engines` field to `package.json` so a wrong version fails early:

```json
"engines": { "node": ">=20.9.0" }
```

## Turbopack builds by default

`next dev` and `next build` both use Turbopack now. For us that only mattered in two places:

- **A `webpack()` function in `next.config.ts`.** `next build` fails when it finds one. Move the configuration to Turbopack, or keep webpack explicitly with `next build --webpack` and `next dev --webpack`. We had none.
- **The project root.** In a folder with more than one lockfile above it, Turbopack can pick the wrong root. We set it explicitly:

```ts
// next.config.ts
const nextConfig: NextConfig = {
  turbopack: { root: __dirname },
};
```

## middleware.ts is now proxy.ts

The file is renamed to `proxy.ts` and its exported function to `proxy`. `middleware.ts` still works but is deprecated. If you protect pages with a session check there, the change is two names:

```ts
// proxy.ts
export function proxy(req: NextRequest) {
  if (SESSION_COOKIES.some((name) => req.cookies.has(name))) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", req.url));
}
export const config = { matcher: ["/chat/:path*", "/usage/:path*"] };
```

A cookie check in the proxy is a redirect for convenience, not security. The real check stays where it was, in the page or route handler that reads the session. For our agent route that is the function that loads the signed-in user before any model call; a request that slips past the proxy still gets a 401 there.

Keep webhook routes out of the matcher. A billing webhook has no session cookie, and redirecting it to `/login` makes the provider mark your endpoint as failing.

## Request APIs are async

`params`, `searchParams`, `cookies()` and `headers()` must be awaited. Next.js 15 already warned about synchronous access; 16 removes it. If your code still reads them synchronously, the codemod rewrites most cases:

```bash
npx @next/codemod@canary next-async-request-api .
```

Check the result by hand in route handlers that read headers for webhook signatures. Those handlers also read the raw body before parsing it; make sure the codemod did not move code around in a way that parses first. [Signature checks must use the raw body](/blog/verify-lemon-squeezy-webhooks-nextjs/).

## next lint is gone

The `next lint` command no longer exists. Run ESLint directly (`eslint .`) and update the `lint` script and your CI step. If you had no lint step, nothing changes.

## Generated files: keep them out of git

Two files are now written by Next.js itself:

- **`next-env.d.ts`.** Generated, and different between `next dev` and `next build`. Keeping it in git means a dirty working tree after every build. We added it to `.gitignore` and ran `git rm --cached next-env.d.ts`.
- **`tsconfig.json`.** `next dev`, `next build` and `next typegen` set `jsx` to `react-jsx` and add `.next/dev/types/**/*.ts` to `include` when they are missing. Commit those two changes once, and the file stays stable.

Because `next-env.d.ts` is no longer committed, a fresh clone has no route types until something generates them. Our `typecheck` script now runs `next typegen` first:

```json
"typecheck": "next typegen && tsc --noEmit"
```

If type checking fails inside `.next/types` after you delete or rename a route while the dev server was stopped, delete the `.next` folder and run it again.

## The block in AGENTS.md

When `next dev` is started by a coding agent, Next.js 16 writes a block into `AGENTS.md` between `<!-- BEGIN:nextjs-agent-rules -->` and `<!-- END:nextjs-agent-rules -->`. It tells agents to read the bundled docs before writing code. Removing it from a diff only brings it back on the next `next dev`. We committed it, so the working tree stays clean. To switch it off, set `agentRules: false` in `next.config.ts`.

## .next/dev and a second dev server

`next dev` now keeps its output in `.next/dev`, apart from build output. You can run `npm run build` while the dev server runs, which is useful for checking a production build without stopping development. A second `npm run dev` in the same folder does not start a second server; it prints the address of the one already running.

## Streaming routes did not change

The part we worried about most needed nothing. Our agent route returns a `ReadableStream` as server-sent events from a route handler with `runtime = "nodejs"`, and it works the same on 16. If you [stream an agent over SSE](/blog/stream-claude-agent-sse-nextjs/) the same way, test it, but expect it to work. The same was true for Auth.js with the Drizzle adapter on the versions we use.

## The checks we ran

Before calling the upgrade done:

```bash
npm run typecheck && npm test && npm run build
```

Then by hand, in a production build: sign in with a magic link, send a message that triggers a tool call, watch the stream, check the usage row, and send a test webhook from the billing provider's dashboard. Those five steps cover every part of the app that talks to something outside.

## Summary

- Read the upgrade guide in `node_modules/next/dist/docs/`, and point coding agents there.
- Node.js 20.9 or later; add an `engines` field.
- Turbopack is the bundler for dev and build; a `webpack()` config fails the build.
- Rename `middleware.ts` to `proxy.ts`; keep real auth checks in routes and webhook routes out of the matcher.
- Await `params`, `searchParams`, `cookies()` and `headers()`; the codemod helps.
- Run ESLint directly; ignore `next-env.d.ts` and run `next typegen` before `tsc`.
- Commit the AGENTS.md block or switch it off with `agentRules: false`.

<!-- site-only -->

*Agentwright Starter runs on Next.js 16 since version 0.5.0. Its `docs/next16.md` lists every change made in the kit and the steps to bring a project built on 0.4.x up to date; no file under `app/`, `components/` or `lib/` had to change. Details and launch status are in the [FAQ](/faq/).*

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude) and reviewed before publishing.*

<!-- /site-only -->
