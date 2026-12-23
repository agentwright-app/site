# Changelog

All notable changes to Agentwright Starter. Format: [Keep a Changelog](https://keepachangelog.com), versions follow SemVer.

## [Unreleased]

## [0.6.3] — 2026-12-22

Price rows for Claude Opus 5.6 (`claude-opus-5-6`) and Claude Sonnet 5.6
(`claude-sonnet-5-6`), released on 2026-12-21. Without a row the agent loop refuses these
models with `MISSING_PRICE` before calling the API. Also: the Polar subscription status
`trial_ended` now moves the user to `free`. No migration, no new dependency or environment
variable.

### Added
- `BUILTIN_PRICES` rows `claude-opus-5-6@2026-12-21` ($4 input / $20 output / $0.20 cache
  read / $5 cache write per million tokens) and `claude-sonnet-5-6@2026-12-21` ($2 / $10 /
  $0.10 / $2.50), from the official pricing page, checked 2026-12-22. Both cost the same
  as the 5.5 model they follow and have no long-context tier.

### Fixed
- Polar: a subscription in status `trial_ended` (a trial without a card ended and the
  customer has not added billing details; Polar takes the benefits away) moved nobody to
  `free`, because the kit ignored the status and the user kept the paid plan. It is now
  recorded like `past_due` and `paused`: the user is on `free` until the customer adds the
  details in the customer portal and the subscription is `active` again. Only an app that
  sets a trial on its own Polar product sees this status.

**Existing installs:** run `npm run db:seed` to add the two rows to `model_prices`, then
set `AGENT_MODEL=claude-opus-5-6` or `claude-sonnet-5-6` if you want to switch. Nothing
else changes: the default model stays `claude-sonnet-5-5`, and the 5.5 rows are kept.

## [0.6.2] — 2026-12-10

Fixes the two defects that 0.6.1 documented for an app that moves from Lemon Squeezy to
Polar with Polar's migration tool: a paying customer could be moved to `free`, and a plan
nobody paid for could come back. One new table, no new dependency, no new environment
variable. A subscription that started at the kit's own Polar checkout gets the same plan
changes and the same outcomes in `webhook_events` as before; each `subscription.*` event
now does one more indexed read, on the new table.

**Existing installs:** run `npm run db:migrate`. It adds the table
`lemonsqueezy_subscriptions` (migration `0004_lemonsqueezy_subscriptions`), with a foreign
key to `users` (adding it locks `users` against writes for a moment). No existing column
or row is changed. If the new code runs before the migration, every event of both webhooks
is applied as 0.6.1 applied it, and the server log says `The table
lemonsqueezy_subscriptions does not exist yet`. The outcome of a `subscription.migrated`
then ends with `Lemon Squeezy subscription … was not used`; redeliver those events after
the migration. An app that never used Lemon Squeezy has nothing else to do: its events are
handled as before, and a failure of the added read is logged and cannot fail an event. An
app with Lemon Squeezy subscribers gets the changes below. If Polar already switched
subscriptions while the app ran 0.6.1 or older, redeliver their `subscription.migrated`
events from Polar after the upgrade (`docs/lemonsqueezy.md`, "When a switch does not reach
the user").

**Not tested against a real switch.** The kit has still not been run through a switch from
Lemon Squeezy to Polar, in the sandbox or live. The tests use payloads built from Polar's
documented format. The exact form of `provider_subscription_id` for a Lemon Squeezy
subscription has not been seen in a real delivery: the kit expects the id that Lemon
Squeezy's webhooks sent, compares it as it is and guesses nothing. If Polar sends another
form, the kit matches nobody by it, falls back to the customer's email as in 0.6.1, and
says so in `webhook_events.outcome`. Switch a few subscriptions first and read the outcomes.

### Fixed
- **A customer who pays at Polar is no longer moved to `free` when their Lemon Squeezy subscription expires.** `subscription.migrated` carries `provider` and `provider_subscription_id`; the kit ignored them, found the user only by `metadata.user_id`, `customer.external_id` or the customer's email, and so did not find a customer who had paid Lemon Squeezy with another email than the one of their account. Now the Lemon Squeezy subscription id finds the user who holds that subscription. The order is: `metadata.user_id`, the replaced Lemon Squeezy subscription, `customer.external_id`, another subscription of the same Polar customer, the email. An id that is missing, empty, of another provider, or that is not the id of exactly one user's subscription matches nobody, and the later steps decide as before.
- **A late Lemon Squeezy event no longer gives back a plan that Polar took away.** After a switched subscription's first renewal failed at Polar (`past_due`, user on `free`), a late or repeated Lemon Squeezy `subscription_updated` that still said `cancelled` set the plan again, and nothing took it away. Now the take-over is recorded, and every Lemon Squeezy event of the replaced subscription is ignored for the user of the Polar subscription (`ignored: Polar subscription … took over Lemon Squeezy subscription …`): it neither takes the plan away nor gives it back, in any order, however late, and whatever the Polar subscription's status is. A new Lemon Squeezy subscription of the same user has another id and works as before.
- **An imported product that is not in `POLAR_PRODUCT_*` no longer ends in a silent downgrade at Lemon Squeezy's expiry.** The kit still cannot set that product's plan, and still says which variable to set. But the switched subscription is now connected to the user and takes over the plan the user has when `subscription.migrated` is applied: that plan stays through Lemon Squeezy's expiry and ends when the Polar subscription ends. Mapping the product and redelivering an event (or the subscription's next event) sets the product's plan. Limits: a user who is already on `free` when `subscription.migrated` is applied (for example because Lemon Squeezy's expiry was applied first) stays on `free` until the product is mapped, and so does a user whose payment failed and recovered meanwhile.
- **The switched subscription ends with the same user in both orders of Polar's two switch events, and when a Lemon Squeezy event commits at the same moment.** `subscription.updated` does not carry the Lemon Squeezy id. If it was applied first and matched another account (by the Polar customer or the email), `subscription.migrated` moves the subscription to the user who held the Lemon Squeezy subscription and logs `moved from <user id>`. That user is decided inside the transaction, with the Lemon Squeezy subscription's row locked, on every delivery; so a redelivered `subscription.migrated` also repairs a wrong link. If the moved subscription had become the one that gives the other account its plan, that account goes back to a switched subscription of its own that is `active` or `trialing`, else to the events of its own Lemon Squeezy subscription (one that was not itself taken over), else to `free`. A plan it had by hand before is not restored, and an account whose own switched subscription is active with an unmapped product keeps the plan value the moved subscription had set until that subscription ends or the product is mapped; so that account's plan can depend on the order.
- **Lemon Squeezy events are applied in order.** The handler had no protection against late deliveries. Now an event whose `updated_at` is older than the last one applied to the same subscription changes nothing (`ignored: … is older than the last event applied to Lemon Squeezy subscription …`), so a `subscription_updated` that arrives after `subscription_expired` no longer gives the plan back. This also applies to an app that stays on Lemon Squeezy. Not ordered: events with the same `updated_at` (applied again, same result), events without a readable `updated_at`, and order and invoice events.

### Added
- Table `lemonsqueezy_subscriptions`: one row for each Lemon Squeezy subscription the kit has seen, with the user, the last status, the `updated_at` of the last event applied, the Polar subscription that took it over, and when the user's plan was handed to Polar. The kit fills it from the next event of each subscription; existing rows in `users` need no backfill, because `subscription.migrated` is also matched against `users.ls_subscription_id`.

### Docs
- `docs/lemonsqueezy.md`: "What each event does" describes the order of events and what is not ordered. "What the kit does at a switch" and "When a switch does not reach the user" say what the kit now does by itself and since which version, the new outcomes in `webhook_events`, and what is left to repair by hand; the manual repairs stay as the fallback.
- `docs/polar.md`: "How an event finds its user" has five steps, "Limits" and "What is tested" say what the handling of `subscription.migrated` rests on and that no real switch has been run, and "Troubleshooting" has the missing-table message.
- `AGENTS.md`, rule 7: both handlers lock a Lemon Squeezy subscription's row before a user's row.

### Tests
- `tests/polar.db.test.ts` (with `TEST_DATABASE_URL`): the 5 tests that recorded the behaviour of 0.6.1 at a switch now assert the fixed behaviour, each with a note on what changed, and go through both webhook routes with signed requests. 11 new tests. Six hold locks from a second connection, follow a moved subscription or check one thing: a Lemon Squeezy expiry that commits between the two reads of `subscription.migrated` (with an email of nobody and of another account), an account that a subscription is moved away from (with its own switched subscription, and with a new Lemon Squeezy subscription after an ended one), a moved subscription of an unmapped product ending with its new owner, the SQL for a move by hand in `docs/lemonsqueezy.md`, the lock order of both webhooks, and that only Postgres error 42P01 counts as a missing table. The other five: the order of the matching steps, a `provider_subscription_id` that is missing, of another provider or in another form, both orders and repeats of the two Polar events and deliveries at the same moment from both providers, the end of the Polar subscription followed by late Lemon Squeezy events and by a new Lemon Squeezy subscription, and the order of Lemon Squeezy's events for an app without Polar.
- `tests/migration.db.test.ts` (new, with `TEST_DATABASE_URL`): a database with the migrations and data of 0.6.1 handles events with the new code before the migration (also a `subscription.migrated`), is migrated with `drizzle-kit migrate` (what `npm run db:migrate` runs), keeps its data, and then matches a `subscription.migrated` to a 0.6.1 subscriber.
- 86 tests in all (74 before). The Polar payloads of a switch are still built from Polar's documented format, not taken from a real delivery.

## [0.6.1] — 2026-12-10

Documentation only. No code changed, and an install on 0.6.0 needs no action.

`docs/lemonsqueezy.md` said that a customer has to subscribe again at Polar when an app
moves from Lemon Squeezy. That is out of date: Polar has a migration tool that imports a
Lemon Squeezy store and takes over the billing of its subscriptions
(https://polar.sh/docs/migrate-lemon-squeezy, read on 2026-12-10).

### Docs
- `docs/lemonsqueezy.md`, "Moving a live app to Polar", is rewritten: what Polar's migration tool moves and what it does not, the order of steps for an app built on this kit, what to watch in `webhook_events.outcome`, and what the kit does with the events of a switch. The notice at the top of the page says that customers do not have to subscribe again.
- The same section says what the kit does not do. `subscription.migrated` has no handling of its own: it is treated like every other `subscription.*` event, and the user of a switched subscription is found by the customer's email. If no user has that email, or the imported product is not in `POLAR_PRODUCT_*`, the subscription is not connected to the user, and the user is moved to `free` when Lemon Squeezy sends `subscription_expired` although they pay at Polar. The page has the SQL and the steps to find and repair this by hand. No code changed for it in this release.
- Not tested: the kit has not been run through a real switch from Lemon Squeezy to Polar, in the sandbox or live. `docs/polar.md`, "What is tested", says so in one added sentence and is otherwise unchanged: the sandbox run of 2026-11-13 was done with version 0.5.0, and a real-money payment, a renewal and a failed renewal have still not been run live.
- `docs/polar.md`: "How an event finds its user" and "Two providers at once" name the switch and point to the section above.

### Tests
- `tests/polar.db.test.ts`: 5 tests (with `TEST_DATABASE_URL`) record what the unchanged code does at a switch: the match by email and the plan kept through `subscription_cancelled` and `subscription_expired`, the two providers' events in the other order, a customer whose email matches no user, an imported product that is not mapped, and a first renewal that fails. The Polar payloads are built from Polar's documented format for `subscription.migrated`, not taken from a real delivery; `tests/fixtures/polar/README.md` says so.

## [0.6.0] — 2026-11-20

Polar is now the default billing provider. Lemon Squeezy accepts no new stores and closes on
2027-03-31, so a kit that starts on Lemon Squeezy is a dead end for a new app. The Lemon
Squeezy adapter stays, for apps that already have a store there. Nothing else changed: no
new feature, no dependency update, no migration.

**Existing installs:** an app that stays on Lemon Squeezy must set
`BILLING_PROVIDER=lemonsqueezy` before it upgrades. Until 0.5.1 an empty `BILLING_PROVIDER`
meant Lemon Squeezy; from 0.6.0 it means Polar, and the Pro and Team buttons on `/pricing`
would say "Coming soon" instead of opening your Lemon Squeezy checkout. The Lemon Squeezy
webhook is not affected either way, so plans of paying customers keep following their
subscriptions. An app that already sets `BILLING_PROVIDER=polar` needs no action. There is
no migration.

### Changed
- **`BILLING_PROVIDER` defaults to `polar`** (`billingProvider()` in `lib/billing/checkout.ts`). Empty or not set: Polar (was Lemon Squeezy). `polar`: Polar, as before. `lemonsqueezy`: Lemon Squeezy, with the same behaviour as before. Upper case and spaces around the value are accepted, as before.
- **Any other value of `BILLING_PROVIDER` is now an error.** Before, every value other than `polar` (a typing mistake such as `lemon-squeezy`, or `stripe`) silently meant Lemon Squeezy. Now `/pricing` fails with `BILLING_PROVIDER must be "polar" or "lemonsqueezy", not "…"`, shown in the browser during `npm run dev` and written to the server log in production. The rest of the app and both webhooks keep working.
- An app with no billing account set up runs as before: `/pricing` shows the three plans, "Sign in to upgrade" to a visitor and "Coming soon" on the paid plans to a signed-in user. The line under the plans now names Polar.
- When `BILLING_PROVIDER` is empty, Lemon Squeezy checkout links are set and `POLAR_ACCESS_TOKEN` is not, the server log says once that `/pricing` uses Polar and that `BILLING_PROVIDER=lemonsqueezy` keeps the Lemon Squeezy buttons.
- `.env.example`: the Polar block comes first, and the Lemon Squeezy block says that it is for an existing store and needs `BILLING_PROVIDER=lemonsqueezy`. No variable was added, removed or renamed.
- `/admin/licenses`: the two hints that name both providers name Polar first.

### Docs
- `README.md`, `docs/setup.md` and `docs/deploy.md` describe Polar as the billing provider. `README.md` has a new "Billing" section, and `docs/setup.md` has the short path through the Polar setup and a table of what each value of `BILLING_PROVIDER` does.
- `docs/lemonsqueezy.md` is new. It starts with the notice that Lemon Squeezy accepts no new stores and closes on 2027-03-31, holds the Lemon Squeezy setup and deploy steps that were in `docs/setup.md` and `docs/deploy.md`, and has "Moving a live app to Polar": both webhooks work side by side (since 0.5.0), so new sales go to Polar while existing Lemon Squeezy subscriptions keep setting plans until they end. The kit does not move a subscription from one provider to the other.
- `docs/polar.md`: Polar is described as the default, and `BILLING_PROVIDER=polar` is no longer a setup step. "What is tested" is unchanged: the sandbox run of 2026-11-13 was done with version 0.5.0, and a real-money payment, a renewal and a failed renewal have still not been run live.
- `docs/licensing.md`, `docs/customizing.md` and `AGENTS.md` name Polar first.

### Tests
- `tests/checkout.test.ts` (5 tests, no database): an empty, missing or blank `BILLING_PROVIDER` means Polar; `polar` and `lemonsqueezy` in any case; seven other values are refused with the error above; the warning for an app that looks set up for Lemon Squeezy; the Lemon Squeezy checkout link still carries the user's id and email.

## [0.5.1] — 2026-11-13

Documentation only. No code changed, and an install on 0.5.0 needs no action.

### Docs
- `docs/polar.md`, "What is tested": the Polar adapter was run against Polar's sandbox on 2026-11-13 (real Polar servers, test card, no real money) from checkout through plan change, cancellation and revocation, with Polar's own signed deliveries. No code changed. Not run live: a real-money payment, a renewal and a failed renewal.

## [0.5.0] — 2026-11-12

Two things: a billing adapter for Polar next to Lemon Squeezy, and Next.js 16.
Existing installs: run `npm run db:migrate` (migration `0003_polar`), and see
`docs/next16.md` for the Next.js steps. An app that stays on Lemon Squeezy needs no other
change.

### Added
- **Polar billing adapter.** `BILLING_PROVIDER=polar` switches `/pricing` to Polar: **Upgrade** creates a checkout for the signed-in user, and **Change plan** and **Manage billing** open Polar's customer portal. `POST /api/webhooks/polar` checks the signature against the raw body and keeps `users.plan` in step with the customer's subscription. `active` and `trialing` give the plan. A failed renewal (`past_due`), a pause and the end of the subscription move the user to `free`. A cancellation keeps the plan until the paid period ends. Lemon Squeezy stays the default, and both webhooks work side by side, so an app can move from one provider to the other. Setup, what each event does, limits, and what is and is not tested: `docs/polar.md`.
- **Late, repeated and simultaneous webhook deliveries are handled.** Polar delivers every event at least once and in no fixed order, so each subscription keeps the time of the last event applied to it, to the microsecond, and an older event never changes its status or product; a repeated event changes nothing; two events at the same moment are applied in turn. Every delivery works the plan out again, so redelivering any event of a subscription from Polar's dashboard links a buyer who signed up after paying and applies a product id you have added to `POLAR_PRODUCT_*` since. No Polar event moves a user to `free` whose plan did not come from Polar, and a product that is not mapped to a plan never takes a plan away.
- License keys with Polar: `order.paid` for a product in `POLAR_PRODUCT_LICENSE` issues and delivers a key, and a full refund (`order.refunded`) revokes it. If the delivery email fails, the webhook answers 500 so that Polar sends the event again, and the buyer still gets one key and one email, also when Polar delivers one event twice at the same moment. A partial refund keeps the key: Polar's own order status decides what a full refund is. `/admin/licenses` shows Polar orders and which provider sold each license.
- No new dependency: the adapter is `lib/billing/polar.ts` (configuration, signature check, payload schemas, the two API calls), `lib/billing/polar-events.ts` (what an event does to your data), `app/api/webhooks/polar/route.ts` and `app/pricing/actions.ts` (Server Actions for the buttons), and it calls Polar's API with `fetch`.
- Migration `0003_polar`: table `polar_subscriptions`; columns `users.polar_subscription_id`, `licenses.polar_order_id` (unique), `licenses.polar_order_number`, `licenses.polar_customer_id` and `webhook_events.outcome`.
- `webhook_events.outcome`: both webhook routes now store what the handler did with each delivery (for example "set … to pro" or "ignored: no matching user"), so "the customer paid but the plan did not change" is one query.
- `.env.example`: `BILLING_PROVIDER`, `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, `POLAR_SERVER`, `POLAR_PRODUCT_PRO`, `POLAR_PRODUCT_TEAM`, `POLAR_PRODUCT_LICENSE`, `POLAR_CHECKOUT_LICENSE`, `POLAR_PORTAL_URL`, `POLAR_API_VERSION`.
- The Server Actions behind the Polar buttons allow one user ten calls a minute, because each call uses Polar's API with your token.
- Tests: 49 for the Polar adapter. 26 need no database (signature check, payload schemas, the API client against a stand-in for Polar's API). 23 run against Postgres (purchase, cancel, revoke, failed payment, plan change, late, repeated, redelivered and simultaneous deliveries, user matching, licenses, refunds, and the route from signature to log row). The payloads in `tests/fixtures/polar/` are two real deliveries with the personal data replaced, and sample events generated by Polar's server.
- Docs: `docs/polar.md` is new. `docs/setup.md`, `docs/deploy.md`, `docs/licensing.md` and `docs/customizing.md` cover both providers. `docs/deploy.md` also says what a reverse proxy has to pass on for Server Actions.

### Changed
- `issueLicense` is safe when two deliveries of one order arrive at the same moment: the second one gets the license the first one stored, instead of an error.
- The GitHub invitation and the Resend request for a license email stop after 4 seconds. Before this they could wait without limit and hold a webhook open past the provider's timeout.
- A Lemon Squeezy event no longer changes a user's plan while a Polar subscription pays for it (`users.polar_subscription_id` is set): it neither moves the user to `free` nor sets the Lemon Squeezy plan.
- The database tests run the migrations under a Postgres advisory lock (`tests/helpers/migrate.ts`). Test files start in parallel, and two of them migrating an empty database at the same moment made one fail. The helper uses a connection of its own, which also keeps Postgres's "already exists, skipping" notices out of the test output.
- `AGENTS.md`: rule 7 covers both adapters and says that a webhook handler must give the same result for a repeated or late event.
- `docs/ROADMAP.md`: the second billing adapter and the Next.js 16 upgrade are done and no longer listed.
- **Next.js 16.** The kit runs on Next.js 16.4 and React 19.3 (was Next.js 15.5). Turbopack is the bundler for `npm run dev` and `npm run build`. No file under `app/` or `lib/` had to change for it. Node.js 20.9 or later is required (`engines` in `package.json`). `docs/next16.md` is rewritten: what changed, how to bring a project built on 0.4.x up to date, what Next.js 16 writes into the project on its own, and troubleshooting.
- `npm run typecheck` is now `next typegen && tsc --noEmit`, so it works on a fresh clone before any build.
- `tsconfig.json`: `jsx` is `react-jsx` and `.next/dev/types/**/*.ts` is in `include`. Next.js 16 writes both on its first run when they are missing; the kit ships with them so the file stays unchanged. `next-env.d.ts` is generated and differs between `next dev` and `next build`, so it is in `.gitignore` and no longer tracked.
- `next.config.ts` sets `turbopack.root` to the project folder, so a lockfile in a parent folder does not move the project root.
- `AGENTS.md`: notes for Next.js 16 (a second dev server does not start, stale generated types after a route is deleted, upgrade reminders), and the block that `next dev` adds for coding agents is committed so the working tree stays clean.
- `docs/deploy.md`: other hosts need Node.js 20.9 and the dev dependencies for the build; the Docker line now covers the static files of the standalone output and `DATABASE_URL` at build time. `README.md` names the Node.js version.
- `components/chat.tsx` uses `React.SubmitEvent` instead of the deprecated `React.FormEvent` type; `@types/react` and `@types/react-dom` are `^19.3.0`.

## [0.4.2] — 2026-11-11

### Added
- **Claude Fable 5.2 prices** (`claude-fable-5-2@2026-11-11`: $8 / $40 per MTok, cache read $0.20, cache write $10), checked on the official pricing page on 2026-11-11. Before this, `AGENT_MODEL=claude-fable-5-2` failed with `MISSING_PRICE`. Existing installs: run `npm run db:seed`, which inserts missing price rows and leaves existing ones unchanged. The Fable 5.1 row stays.
- `docs/customizing.md`: adding a tool, changing the system prompt (and what that does to the prompt cache), MCP servers, eval cases, plans, caps and rate limits, switching the model. Linked from the README and `docs/setup.md`.
- `docs/ROADMAP.md`: what is planned and what is not in this kit.
- `AGENTS.md` (and a `CLAUDE.md` that imports it): commands and the rules a coding agent should follow in this codebase.
- Tests: Fable 5.2 price row; `assertWithinCap` with a missing plan row or user; parallel requests against the rate limiter (DB test).

### Changed
- **The license text now matches the terms published on the site** (LICENSE version 1.1): one license covers one person or one team (the same company, or the same client), every future version is included at no extra cost, and there is a 14-day refund with no reason needed. It also adds that the license key and download link must not be shared outside your team, that a client can receive the source of the app built for them, and that a refund or termination ends updates and support. The restriction on building a competing product is gone; the license only restricts passing on the Starter's source. This applies to existing licenses too. The README was updated to match.
- The default system prompt starts with "You are the assistant inside this app." and ends with a new line that asks for plain text without Markdown, because the chat UI shows text as written. The other lines are unchanged.
- `.env.example`: removed `LEMONSQUEEZY_API_KEY` and `LEMONSQUEEZY_STORE_ID`, which no code reads, and an example checkout link.
- `docs/next16.md`: decision line reworded; the upgrade is listed in the roadmap.
- `/pricing`: the one-time license card is generic: it shows `LICENSE_PRODUCT_NAME` (default "License") instead of selling this kit. The Pro and Team cards list their requests per minute instead of "Priority models" and "Shared workspace", which the kit does not have.
- License delivery email: the product name defaults to "your license", the link is labelled "Download", and the getting-started line is replaced by the optional `LICENSE_EMAIL_FOOTER`. `.env.example` sets `LICENSE_PRODUCT_NAME="My Product"`.
- Migration `0001_week3_ratelimit_licenses` is renamed `0001_ratelimit_licenses`. Its SQL and journal timestamp are unchanged, and Drizzle tracks applied migrations by hash and timestamp, not by name, so existing databases are not affected.
- `.env.example`: added `AUTH_TRUST_HOST` (needed in production behind a proxy).

### Fixed
- `assertWithinCap` threw a `TypeError` when the user or the user's plan row was missing. It now throws an error with code `NO_USER` or `NO_PLAN`; the `NO_PLAN` message says to run `npm run db:seed`. The agent route logs these errors on the server and sends the browser a generic message with the code. The cap itself works as before; its comment now says what it counts: input + output tokens of the current UTC month, no cache tokens, checked before each model turn, so one turn can go past the cap.
- **Rate limit could be exceeded by parallel requests.** `checkRateLimit` counted and inserted without a lock, so parallel requests from one user could all read the same count and all pass (12 of 12 with a limit of 5 in the new test). The count and insert now run in one transaction under a Postgres advisory lock per user and bucket. No migration needed.
- A comment in `lib/billing/lemonsqueezy.ts` pointed to `docs/billing.md`, which does not exist; it now points to `docs/setup.md`, section 4.
- Removed `docs/TODO.md` (internal build notes).
- `db:migrate`, `db:seed` and `eval` now read `.env.local` like the app does (and `.env` as a fallback). Before this, the quick start's `.env.local` was not read by these scripts.
- **Empty values in the env file switched off the defaults.** `.env.example` ships `AGENT_MODEL=`, `LICENSE_TOKEN_SECRET=`, `APP_URL=` and `RESEND_API_KEY=` empty, and the code fell back to its default only when a variable was missing, not when it was empty. With the example file copied as is, every chat request failed with `MISSING_PRICE`, license delivery failed with "Set LICENSE_TOKEN_SECRET (or AUTH_SECRET)", delivery emails had links without a host, and an empty `RESEND_API_KEY=` hid a configured `AUTH_RESEND_KEY`. An empty value now falls back like a missing one.
- **A Team purchase did not change the user's plan.** Only the Pro plan could be linked to a Lemon Squeezy variant, so the webhook ignored Team orders. `npm run db:seed` now links the Team plan to `LEMONSQUEEZY_VARIANT_TEAM` (new in `.env.example`, `docs/setup.md` and `docs/deploy.md`). An empty variant value is now stored as `NULL`.

## [0.4.1] — 2026-11-05

### Fixed
- **Agent requests failed with a 400 once MCP servers added three or more tools.** Every tool definition carried its own `cache_control` marker, and the API allows at most 4 cache breakpoints per request ("A maximum of 4 blocks with cache_control may be provided"). Tools no longer carry markers; the system-prompt breakpoint already caches tools + system, because tools render first. Regression test in `tests/tools.test.ts`.

## [0.4.0] — 2026-11-04

### Added
- **Price snapshots on every usage row.** New `model_prices` table (versioned rates in integer micro-USD per MTok, `effective_from`, `source`, long-context tier via `min_prompt_tokens`) and `usage_events.price_id`. `recordUsage` picks the price in effect at request time, stores the cost and the price id, so historical totals never change when prices do and every charge can be explained. Price changes are new rows; rows dated in the future take effect on their date. See `docs/pricing.md`.
- `/usage` shows "Prices used this month" (price version, rates, calls, cost) and the price id on each recent call.
- Claude Fable 5.1 prices ($10 / $50 per MTok, cache read $0.25, cache write $12.50) and the Haiku 5.5 long-context price for prompts over 100,000 tokens ($0.50 / $2.50).
- `npm test`: unit tests for price selection and cost math, plus a Postgres integration test (`TEST_DATABASE_URL`). GitHub Actions runs typecheck, tests (with a Postgres service) and `next build` on pull requests.
- `runAgent` checks that the model has a price before calling the API (`MISSING_PRICE`), so no request is made that could not be metered.
- `npm run db:seed` inserts missing price rows from `lib/billing/pricing.ts` and warns when an existing row differs.
- Migration `0002_price_snapshots` (creates and seeds `model_prices`, adds nullable `usage_events.price_id`; rows recorded before 0.4.0 keep `NULL`).
- `lib/billing/checkout.ts`: `license` checkout (`NEXT_PUBLIC_LS_CHECKOUT_LICENSE`) for the one-time Starter kit purchase; `/pricing` shows a "Buy the Starter kit" card when it is set.

### Changed
- `lib/billing/pricing.ts` is now a versioned catalog (`BUILTIN_PRICES`, `selectPrice`, `costFromPrice`). `costMicroUsd(model, usage)` and `PRICE_PER_MTOK` still work for existing code.
- The eval runner's `--json` report lists the price ids its costs were computed with.

### Fixed
- `docs/setup.md` pointed to the wrong file for the price table.
- `lib/billing/pricing.ts`: Claude Sonnet 5.5 cache-read price corrected to $0.10/MTok (0.05x base input, per the official pricing page on 2026-11-01); it was $0.20.

## [0.3.0] — 2026-11-01

### Added
- **Rate limiting** (`lib/ratelimit/index.ts`): database-backed sliding window per user, limit from `plans.requests_per_minute` (seeded 10 / 60 / 200 for free / pro / team). `/api/agent` answers `429` with `Retry-After` and `X-RateLimit-*` headers; the chat UI shows the wait time. Old hits are pruned on each check, no cron needed.
- **License key delivery** (`lib/licensing/index.ts`, `docs/licensing.md`): Lemon Squeezy `order_created` for `LEMONSQUEEZY_VARIANT_LICENSE` issues an `AW-XXXX-…` key (idempotent per order), invites the buyer's GitHub login to `LICENSE_GITHUB_REPO` when configured, and emails key + signed download link. `order_refunded` revokes the key. Emails go through Resend (`RESEND_API_KEY`) or are logged.
- **`/api/download?token=…`**: HMAC-signed, revocation-aware redirect to `LICENSE_DOWNLOAD_URL`, counts downloads.
- **`/admin/licenses`** (+ `/api/admin/licenses`): list/search licenses with delivery status, resend, revoke/reactivate, issue a key by hand. Access via `ADMIN_EMAILS` (`lib/auth/admin.ts`).
- `lib/email/index.ts`: minimal Resend sender with a logging fallback.
- Migration `0001_ratelimit_licenses` (tables `rate_limit_hits`, `licenses`; column `plans.requests_per_minute`).

### Changed
- Webhook schema accepts `user_name`, `order_number` and `custom_data.github`.
- `scripts/seed.ts` upserts `requests_per_minute` as well.

## [0.2.0] — 2026-11-01

### Added
- **MCP tool sources** (`lib/agent/mcp.ts`): connect stdio or Streamable HTTP MCP servers via `MCP_SERVERS`; their tools are registered as `<server>__<tool>` and callable by the agent like local tools. Per-server `allowTools` filter, graceful failure per server.
- **Eval runner** (`evals/run.ts`, `evals/cases.ts`): runs golden cases through the real agent loop without a database, checks tool calls / text / turn count, prints cost per case, exits non-zero on failure. `npm run eval -- --model … --only … --json …`.
- **Usage dashboard** (`/usage`, `lib/billing/usage.ts`): monthly tokens and cost against the plan cap, per-model split, 30-day chart, last 20 calls. Link from the chat header.
- **Magic-link sign-in** via Resend: enabled automatically when `AUTH_RESEND_KEY` is set; `/login` shows the email form only then.
- **Pricing page** (`/pricing`, `lib/billing/checkout.ts`): Free / Pro / Team cards; Pro and Team buttons become Lemon Squeezy checkout links (with `checkout[custom][user_id]` for webhook matching) once `NEXT_PUBLIC_LS_CHECKOUT_*` are set.
- `lib/billing/pricing.ts`: pure pricing table and `costMicroUsd` / `formatUsd`, usable without a database.
- `docs/deploy.md` (Vercel + Neon, other hosts) and `docs/next16.md` (upgrade evaluation — deferred).
- `defineRawTool`, `listTools`, `removeToolsFromSource` in the tool registry.

### Changed
- Pricing table corrected to current list prices (Haiku 5.5 $0.10/$0.50, Sonnet 5.5 $2/$10, Opus 5.5 $4/$20 per MTok).
- `runAgent` no longer requires `userId`; without it, metering is skipped (used by evals and smoke tests). Metering is imported lazily so the loop works without `DATABASE_URL`.
- `.env.example` documents the new optional variables.

## [0.1.0] — 2026-11-01

Initial release: Next.js 15 app, Drizzle + Postgres schema and migrations, Auth.js v5 GitHub OAuth,
streaming agent loop with parallel tool calls and prompt caching, SSE agent route + chat UI,
per-user token metering with plan caps, Lemon Squeezy webhook with signature verification, commercial LICENSE.
