# Billing with Lemon Squeezy (existing stores only)

> **Lemon Squeezy accepts no new stores and closes on 2027-03-31.** A new app uses Polar,
> the kit's default (`docs/polar.md`). The Lemon Squeezy adapter stays in the kit only so
> that an app that already sells through a Lemon Squeezy store keeps working while it moves
> to Polar. Polar can take over the existing subscriptions, so customers do not have to
> subscribe again: see "Moving a live app to Polar" below.

Since version 0.6.0 Lemon Squeezy is no longer the default. An app that uses it must say so:

```bash
BILLING_PROVIDER=lemonsqueezy
```

Without that line the buttons on `/pricing` are Polar's. The webhook
`POST /api/webhooks/lemonsqueezy` does not depend on the line: it works whenever
`LEMONSQUEEZY_WEBHOOK_SECRET` is set.

The code is `lib/billing/lemonsqueezy.ts` (signature check, what an event does to your
data), `app/api/webhooks/lemonsqueezy/route.ts` and the checkout links in
`lib/billing/checkout.ts`.

## Setup

1. Create a product + variant for each paid plan; copy the variant ids into `LEMONSQUEEZY_VARIANT_PRO`
   and `LEMONSQUEEZY_VARIANT_TEAM` and re-run `npm run db:seed`.
2. Settings → Webhooks → add `https://<your-domain>/api/webhooks/lemonsqueezy`, set a signing secret
   (`LEMONSQUEEZY_WEBHOOK_SECRET`) and enable `order_*` and `subscription_*` events.
3. Create hosted checkout links (Products → Share) and put them in `NEXT_PUBLIC_LS_CHECKOUT_PRO` /
   `NEXT_PUBLIC_LS_CHECKOUT_TEAM`. `/pricing` appends `checkout[custom][user_id]=<users.id>` so the webhook
   can match the buyer. (Falls back to matching `user_email` against `users.email`.)
4. Set `BILLING_PROVIDER=lemonsqueezy`.

Local testing: `npx lmsqueezy@latest` or any tunnel (e.g. `cloudflared tunnel --url http://localhost:3000`).
Webhooks work through a tunnel as they are. To open the app itself through the tunnel in development,
add the tunnel's hostname to `allowedDevOrigins` in `next.config.ts` (see `docs/next16.md`).

A one-time product that issues a license key: `docs/licensing.md`.

## Deploy

Environment variables, next to the ones in `docs/deploy.md`:

| Variable | Notes |
| --- | --- |
| `BILLING_PROVIDER` | `lemonsqueezy` |
| `LEMONSQUEEZY_WEBHOOK_SECRET` | from the webhook below |
| `LEMONSQUEEZY_VARIANT_PRO` | optional, links the Pro plan to a variant |
| `LEMONSQUEEZY_VARIANT_TEAM` | optional, links the Team plan to a variant |
| `NEXT_PUBLIC_LS_CHECKOUT_PRO` / `_TEAM` | hosted checkout URLs for /pricing. Read when the app is built, so deploy again after you change them |

The webhook, in Lemon Squeezy under Settings → Webhooks → `+`:
- URL: `https://<domain>/api/webhooks/lemonsqueezy`
- Signing secret: paste the same value into `LEMONSQUEEZY_WEBHOOK_SECRET`
- Events: `order_created`, `order_refunded`, `subscription_*`

Send a test event from the Lemon Squeezy dashboard; it appears in the `webhook_events` table.

## What each event does

| Event | What the kit does |
| --- | --- |
| `order_created`, `subscription_created`, `subscription_updated`, `subscription_resumed`, `subscription_unpaused`, `subscription_payment_success` | Sets the plan whose `plans.ls_variant_id` is the event's variant. A subscription whose status is not `active`, `on_trial`, `past_due`, `paused` or `cancelled` moves the user to `free` instead. |
| `subscription_cancelled` | Nothing: the plan stays until the paid period ends. |
| `subscription_expired`, `order_refunded` | `free`. |
| `order_created` / `order_refunded` for a variant in `LEMONSQUEEZY_VARIANT_LICENSE` | Issues / revokes a license key (`docs/licensing.md`). |

No Lemon Squeezy event changes the plan of a user whose plan a Polar subscription pays for
(`users.polar_subscription_id` is set).

Since version 0.6.2 the kit keeps one row for each Lemon Squeezy subscription in the table
`lemonsqueezy_subscriptions`: the user, the last status, and the `updated_at` of the last
event applied. Two rules follow from it:

- **An older event never overrides a newer one of the same subscription.** Lemon Squeezy's
  subscription object carries `updated_at`. An event whose `updated_at` is older than the
  last one applied to that subscription is logged as `ignored: … is older than the last
  event applied to Lemon Squeezy subscription …` and changes nothing. So a
  `subscription_updated` that still says `cancelled` and arrives after `subscription_expired`
  no longer gives the plan back. An event with the same `updated_at` (the same change under
  another event name, or the same event sent again) is applied again and ends in the same
  state. If you send an event again from Lemon Squeezy's dashboard to repair something, send
  the newest one of that subscription.
- **What is not ordered.** Two different changes that Lemon Squeezy stamps with the same
  `updated_at` are applied in the order they arrive. An event without a readable
  `updated_at` is applied as it arrives, as before 0.6.2. Events that carry an order or an
  invoice (`order_created`, `order_refunded`, `subscription_payment_*`) are not ordered
  either. And the order is kept for each subscription by itself: if one user has two Lemon
  Squeezy subscriptions, the end of one still moves the user to `free`, as before.

The same row records when Polar took the subscription over (next section).

## Moving a live app to Polar

Your customers do not have to subscribe again. Polar has a migration tool for Lemon Squeezy
stores (in Polar: Settings → Migrations). It imports your products, discounts and customers,
Lemon Squeezy copies the saved cards to Polar, and Polar then takes over the billing of each
subscription you select. Version 0.6.0 of this page said that every customer has to
subscribe again at Polar. That was out of date.

What this page says about Polar and Lemon Squeezy comes from four of their pages, read on
2026-12-10. They can change, so read them again before you start:

- Polar, "Migrate from Lemon Squeezy": https://polar.sh/docs/migrate-lemon-squeezy
- Polar, "Webhook events" ("Migration sequences"): https://polar.sh/docs/integrate/webhooks/events
- Lemon Squeezy, "Lemon Squeezy is winding down": https://docs.lemonsqueezy.com/migration
- Lemon Squeezy, "Saying goodbye to Lemon Squeezy": https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy

**Dates (Lemon Squeezy).** No new stores since 2026-11-16. On 2027-03-31 Lemon Squeezy stops
processing payments, subscription renewals included, and says the date will not be extended.
It recommends starting a move in mid-January 2027 at the latest. Its estimate of up to 8
weeks for a whole move is written for its own path to Stripe Managed Payments; it gives no
figure for a move to another provider. Only subscriptions paid by card can be moved to
another provider.

**Not tested.** The kit has not been run through a real switch from Lemon Squeezy to Polar,
in the sandbox or live. "What the kit does at a switch" below comes from the code and from
automated tests that use event payloads built from Polar's documented format, not from
deliveries of a real switch. One thing in particular has not been seen in a real delivery:
the exact form of `provider_subscription_id` for a Lemon Squeezy subscription. The kit
expects the id that Lemon Squeezy's own webhooks sent (`data.id`, what
`users.ls_subscription_id` holds), compares it as it is, and guesses nothing. If Polar
sends another form, nobody is matched by it and the kit falls back to the customer's email
and to the manual repair below. Switch a few subscriptions first and look at
`webhook_events` before you switch the rest: Polar says a switch cannot be undone.

### What Polar's migration moves

| | What happens (Polar's guide) |
| --- | --- |
| Products, discounts, customers | Imported into Polar after you connect the store with a Lemon Squeezy API key. Billing stays at Lemon Squeezy. |
| Saved cards | You request the copy in Lemon Squeezy with Polar as the destination. Lemon Squeezy copies them and "usually starts within a week". |
| Subscriptions | For each one you select, Polar cancels it at Lemon Squeezy and bills the next renewal itself. Polar sends the customer no separate email; its first renewal reminder and receipt say that billing moved. |
| A subscription that renews within 24 hours | Skipped, so that it is not charged twice. It stays at Lemon Squeezy and Polar does not retry it: start the switch again after that renewal. |
| A subscription already cancelled at Lemon Squeezy | Switches too. Polar ends it on the same date instead of renewing it. |
| PayPal, Cash App Pay, Link | The subscription switches, the payment method does not. Unless Polar has another copied card for the customer, the first renewal at Polar fails and Polar asks the customer for payment details. |
| Cards issued in India | The card moves, but the approval India requires for recurring charges does not, with the same result. |
| License keys, files and links that Lemon Squeezy delivers | Become Polar benefits. This is Lemon Squeezy's own license key feature. The kit's license keys are not part of it: see the end of this page. |
| Orders, invoices, tax documents | Not in the list of what Polar imports. Lemon Squeezy says to export the data you need before 2027-03-31, and that tax documents come through your payout account. |

### Steps for an app built on this kit

Both webhook routes work whenever their secret is set, whatever `BILLING_PROVIDER` says.
`BILLING_PROVIDER` only decides which buttons `/pricing` shows. That is what lets the two
providers run side by side during the move.

1. **Set up Polar, and keep Lemon Squeezy as it is.** Follow `docs/polar.md`, "Setup":
   access token, webhook with every `subscription.*` event (`subscription.migrated` is one
   of them), `POLAR_WEBHOOK_SECRET`. Set `POLAR_PORTAL_URL` as well: step 7 says why. Leave
   every `LEMONSQUEEZY_*` variable and the Lemon Squeezy webhook in place. The kit needs
   both webhooks until the last Lemon Squeezy subscription has ended.
2. **Import the catalog** in Polar (Settings → Migrations): connect the store, let Polar
   import products, discounts and customers. The Lemon Squeezy API key goes into Polar's
   dashboard, never into this app. Nothing changes in your database: the kit ignores the
   `product.*`, `discount.*` and `customer.*` events that Polar sends for such objects.
3. **Map the products to plans.** An imported product is a Polar product with a Polar id.
   Put the id of each imported subscription product into the `POLAR_PRODUCT_*` variable of
   its plan (`docs/polar.md`, "Setup", step 1) and deploy. If you created Polar products
   by hand before, keep them in the list too, comma-separated. The first id of a list is
   the one **Upgrade** sells, so put the imported product first if new customers should
   get the same product as the ones you move:
   ```bash
   POLAR_PRODUCT_PRO=<imported Pro product id>,<Pro product id you created earlier>
   ```
   Do this before step 6. A switched subscription whose product is in no `POLAR_PRODUCT_*`
   variable cannot set the plan of its product. Since 0.6.2 the user then keeps the plan
   they have until you map the product (see "When a switch does not reach the user").
4. **Switch the buttons** when new sales should go to Polar: change
   `BILLING_PROVIDER=lemonsqueezy` to `polar` (or remove the line) and deploy. **Upgrade**
   now opens a Polar checkout. A user who still pays through Lemon Squeezy sees "Current
   plan" on their plan as before.
5. **Compare the emails.** Since 0.6.2 the kit finds the user of a switched subscription
   first by the Lemon Squeezy subscription id that `subscription.migrated` carries, and
   only then by the email of the Polar customer (see below). The match by id has not been
   tried against a real delivery, so the email is still your safety net. Lemon Squeezy found
   the user by the id that `/pricing` put into the checkout link, so a customer may have
   paid with another email than the one of their account. Compare Polar's imported customer
   list with this list before you switch, and note the users whose email is not in it.
   Switch one of those early, and look at its outcome in step 8:
   ```sql
   select id, email, plan, ls_customer_id, ls_subscription_id
   from users where ls_subscription_id is not null order by email;
   ```
6. **Request the card copy, then switch the subscriptions** in Polar's migration screen.
   Before you switch, Polar's guide asks you to turn off the cancellation email in your
   Lemon Squeezy store, because Lemon Squeezy treats the switch as a cancellation. Its
   warning about license keys concerns Lemon Squeezy's own keys, not the kit's.
7. **Tell the customers whose payment method cannot move** (PayPal, Cash App Pay, Link,
   cards issued in India) that they will have to enter a payment method at Polar. In the
   app, **Manage billing** on `/pricing` takes them to Polar's customer portal. The kit
   opens a one-click portal session only for a Polar customer that carries the user's id
   as external id, which Polar sets on a customer created by the kit's own checkout
   (`docs/polar.md`, "Customer portal"). Polar's pages do not say that an imported
   customer has it. Without it the button sends the user to `POLAR_PORTAL_URL`, where
   Polar emails them a code, and without that variable it shows "The billing portal could
   not be opened".
8. **Watch the log** after each batch. Every switched subscription should have a row whose
   outcome starts with `set` or `kept`:
   ```sql
   select created_at, event_name, outcome, error from webhook_events
   where provider = 'polar' and event_name in ('subscription.updated', 'subscription.migrated')
   order by created_at desc limit 50;
   ```
   | Outcome | Meaning |
   | --- | --- |
   | `set <user id> to pro (…)` | The Polar subscription now gives the plan. |
   | `kept <user id> on pro (…)` | The same, from the second event of the switch. |
   | `… (subscription.migrated, …; took over Lemon Squeezy subscription <id>)` | The take-over is recorded: Lemon Squeezy's events for that subscription no longer change this user's plan. |
   | `…; took over Lemon Squeezy subscription <id>, an id that is not in users.ls_subscription_id of exactly one user` | The id Polar sent is not one the kit stored. If this is on every switched subscription, Polar sends the id in another form than Lemon Squeezy's webhooks did, and the kit then relies on the email alone: compare `provider_subscription_id` in the logged event with `users.ls_subscription_id`. |
   | a `subscription.migrated` row without `took over Lemon Squeezy subscription` | The kit did not read a Lemon Squeezy id from the event. Look at `payload->>'provider'` and `payload->>'provider_subscription_id'` of that row: the kit expects `lemon_squeezy` and a non-empty id. The user was then looked for as in 0.6.1. |
   | `…; moved from <user id>, who was matched by weaker evidence` | `subscription.updated` arrived first and its email belonged to another account. The subscription now belongs to the user who held the Lemon Squeezy subscription. |
   | `ignored: no matching user for …; subscription … recorded as active…` | Neither the Lemon Squeezy subscription id nor the customer's email found a user. See "When a switch does not reach the user". |
   | `ignored: product … is not mapped to a plan (set POLAR_PRODUCT_PRO or …); <user id> stays on pro until this subscription ends: map the product, then redeliver this event` | Step 3 is missing for this product. The user keeps the plan they have. |
   | no row | The event did not arrive. Check the endpoint's deliveries in Polar. |

   The take-overs the kit has recorded, with the user each Polar subscription belongs to:
   ```sql
   select l.id as ls_subscription_id, l.polar_subscription_id, s.user_id, s.status, l.plan_handed_over_at
   from lemonsqueezy_subscriptions l left join polar_subscriptions s on s.id = l.polar_subscription_id
   where l.polar_subscription_id is not null order by l.created_at desc;
   ```
9. **Check who is left.** These users have a Lemon Squeezy subscription that the kit has
   not seen end. `on_polar` says whether a Polar subscription already gives them the plan:
   ```sql
   select id, email, plan, polar_subscription_id is not null as on_polar
   from users where ls_subscription_id is not null;
   ```
   A switched user stays in this list with `on_polar` true until Lemon Squeezy sends
   `subscription_expired` at the end of the period it was paid for. Users with `on_polar`
   false are still billed by Lemon Squeezy (not selected yet, or skipped because of the
   24 hours), or their switch did not reach them. Polar subscriptions that belong to no
   user:
   ```sql
   select id, customer_id, product_id, status, created_at
   from polar_subscriptions where user_id is null;
   ```
   (A plan bought as a one-time Lemon Squeezy order has no subscription to switch: those
   users have `ls_customer_id` set and `ls_subscription_id` empty, and keep the plan until
   you change it. A one-time Polar product cannot give a plan.)
10. **Clean up** when the first list is empty and Lemon Squeezy has stopped: delete the
    webhook in Lemon Squeezy and remove the `LEMONSQUEEZY_*` and `NEXT_PUBLIC_LS_CHECKOUT_*`
    variables. Nothing is removed from the database: the `ls_*` columns and the table
    `lemonsqueezy_subscriptions` stay and are simply no longer written.

### What the kit does at a switch

Polar's events page says that at a switch Polar sends `subscription.updated`,
`subscription.migrated` and `customer.state_changed` (and `benefit_grant.created` or
`customer.updated` in some cases), not necessarily in that order, and no
`subscription.created`, `subscription.active` or `subscription.resumed`. Polar's guide says
Lemon Squeezy sends `subscription_cancelled` and later `subscription_expired`.

Version 0.6.1 had no handling of its own for `subscription.migrated`. Everything in this
section that names the Lemon Squeezy subscription id is new in **0.6.2** and needs the
migration `0004_lemonsqueezy_subscriptions` (`npm run db:migrate`).

- **`subscription.migrated` connects the two subscriptions.** Polar's schema puts `provider`
  and `provider_subscription_id` next to `data` in this event. When `provider` is Lemon
  Squeezy (`lemon_squeezy`, compared without regard to case and punctuation), the kit
  takes `provider_subscription_id` as the id of the replaced Lemon Squeezy subscription. It
  removes spaces around it and changes nothing else (a number is read as its digits). A
  missing or empty id, an id of
  another provider, or one longer than 200 characters is left aside, and the event is then
  handled like every other `subscription.*` event. (Polar's schema gives only `stripe` as
  an example of `provider`. The value `lemon_squeezy` is the one Polar's migration skill
  for coding assistants names; it has not been seen in a real delivery either.)
  `subscription.updated` does not carry the id; `customer.state_changed`, `benefit_grant.created` and `customer.updated` are
  answered with 200 and ignored.
- **The user is found by the Lemon Squeezy subscription first.** The order is in
  `docs/polar.md`, "How an event finds its user": `metadata.user_id`, then the user who
  holds the replaced Lemon Squeezy subscription (the one user who has the id in
  `users.ls_subscription_id`, or the user its Lemon Squeezy events were applied to), then
  `customer.external_id`, another subscription of the same Polar customer, and the
  customer's email. So a customer who paid Lemon Squeezy with another email than the one of
  their account is found. If the id matches no user, or more than one, the later steps
  decide as in 0.6.1.
- **In both orders of the two Polar events the subscription ends with the same user.** If
  `subscription.updated` arrives first, it can only use the customer and the email, and
  those may belong to another account. When `subscription.migrated` names the Lemon
  Squeezy subscription of a different user, the kit moves the Polar subscription to that
  user and logs `moved from <user id>`. It decides this inside its transaction, with the
  Lemon Squeezy subscription's row locked, and on every delivery of the event, so
  redelivering `subscription.migrated` also repairs a subscription that is with the wrong
  account. Only an event that itself carries a valid `metadata.user_id` is not moved.
  What can differ between the two orders is the account the subscription was moved away
  from. If the moved subscription had become the one that gives that account its plan, the
  plan goes to what is left for the account: a switched Polar subscription of its own that
  is `active` or `trialing`; else the events of its own Lemon Squeezy subscription, if it
  has one that was not itself taken over (the plan value it has now stays until that
  subscription's next event); else `free`. A plan that account had by hand before is not
  restored. One case is left with a wrong value for a while: an account whose own switched
  subscription is active but has an unmapped product keeps the plan the moved subscription
  had set, until its own subscription ends or you map the product.
- **The take-over is recorded, and the plan becomes Polar's.** The row of the Lemon Squeezy
  subscription in `lemonsqueezy_subscriptions` gets the Polar subscription's id. If the
  product is mapped and the status is `active` or `trialing`, the kit sets the plan of that
  product. In every case `users.polar_subscription_id` is set, the first time the Polar
  subscription has a user (and again if it is moved to another user), so the plan ends
  when the Polar subscription stops paying. (Not for a user whose plan another Polar
  subscription already pays for, or whose `users.ls_subscription_id` names a different
  Lemon Squeezy subscription.) Polar's pages
  do not state the status a switched subscription arrives with; if it arrives as
  `past_due` or `canceled`, the user is moved to `free`.
- **Lemon Squeezy's events for the replaced subscription then change nothing, ever.** Once
  the take-over is recorded and the Polar subscription belongs to the same user, every
  Lemon Squeezy event of that subscription is logged as `ignored: Polar subscription …
  took over Lemon Squeezy subscription …; the plan of <user id> is Polar's`. That holds for
  `subscription_cancelled`, `subscription_expired` and `subscription_updated`, in any order
  and however late, and also after the Polar subscription became `past_due`, was canceled
  or was revoked: no Lemon Squeezy event takes the plan away, and none gives it back.
  `subscription_expired` still empties `users.ls_subscription_id`, which takes the user off
  the list in step 9.
- **If Lemon Squeezy's expiry is applied before `subscription.migrated`** (the Polar event
  was not delivered in time), the expiry is a normal expiry to the kit: the user is moved
  to `free`. This is so even when `subscription.updated` was applied earlier, unless that
  event already set the plan (it found the user by email and the product is mapped). When
  `subscription.migrated` is applied, it finds the user through the expired subscription's
  row (written by 0.6.2; an expiry applied by 0.6.1 left no row) and sets the plan of a
  mapped product. With an unmapped product the user stays on `free` until you map it: the
  plan they had is gone by then.
- **A new Lemon Squeezy subscription of the same user** has another id and works as before:
  it sets the plan when no Polar subscription pays for it.
- **A subscription that was already cancelled at Lemon Squeezy** gives the plan until its
  end date. Polar then sends `subscription.canceled` and `subscription.revoked`, and the
  kit moves the user to `free`, as for any Polar subscription.
- **A customer whose payment method could not move** keeps the plan until the first
  renewal at Polar. When that payment fails, the subscription becomes `past_due`, and the
  kit moves the user to `free` at once and empties `users.polar_subscription_id`
  (`docs/polar.md`, "Failed payments", also for how to keep the plan during Polar's
  retries). `/pricing` tells the user that the last payment did not go through. When the
  customer has entered a payment method and a payment succeeds, the plan comes back.
  Until 0.6.1 a late or repeated Lemon Squeezy `subscription_updated` that still said
  `cancelled` could set the plan again for such a user. Since 0.6.2 it is ignored.

### When a switch does not reach the user

Until 0.6.1 two cases ended with a paying customer on `free`: no user had the customer's
email, or the product was not in `POLAR_PRODUCT_*`. What 0.6.2 does by itself, and what is
still yours to repair:

- **Product not mapped** (`ignored: product … is not mapped to a plan`). The kit cannot
  know which plan the imported product sells, so it does not set one. Since 0.6.2 the
  subscription is still connected to the user and takes over the plan the user has: the
  plan stays through Lemon Squeezy's `subscription_expired` and ends when the Polar
  subscription ends. Every event of that subscription repeats the outcome with the variable
  to set. To apply the product's own plan, add the product id to `POLAR_PRODUCT_<PLAN>`,
  deploy, and redeliver any event of that subscription from the endpoint's delivery list in
  Polar (Settings → Webhooks), or wait for its next event. Three limits. A user who is on
  `free` when `subscription.migrated` is applied stays on `free` until the product is
  mapped; that includes a user whose Lemon Squeezy expiry was applied before
  `subscription.migrated`, also if `subscription.updated` had arrived earlier. So does a
  user whose payment failed and recovered while the product was unmapped. And if a user
  has two Polar subscriptions and the mapped one ends, the unmapped one does not keep the
  plan.
- **No matching user** (`ignored: no matching user`). Since 0.6.2 this is left only when
  both ways fail: the Lemon Squeezy subscription id in the event is not the
  `users.ls_subscription_id` of exactly one user, and no user has the customer's email. It
  can happen when Polar sends the id in another form than Lemon Squeezy's webhooks did
  (not seen in a real delivery), or when the user's `ls_subscription_id` was already
  emptied by 0.6.1. The plan is then not protected: when Lemon Squeezy sends
  `subscription_expired`, the user is moved to `free` although they pay at Polar. Connect
  the subscription to the user by hand, then redeliver any event of that subscription:
  ```sql
  update polar_subscriptions set user_id = '<users.id>'
  where id = '<Polar subscription id>' and user_id is null;
  ```
  For a mapped product the redelivered event sets the plan and
  `users.polar_subscription_id`, and from then on Lemon Squeezy's expiry does not change
  it. Map the product first if it is not: without a recorded take-over of the user's own
  Lemon Squeezy subscription, an unmapped product protects nothing.
- **A switch that happened while the app ran 0.6.1 or older.** Its `subscription.migrated`
  was logged but not used. After the upgrade, redeliver that event from Polar: the kit now
  finds the user by the id in it. If the event can no longer be redelivered, this statement
  links every unmatched subscription whose logged `subscription.migrated` names a Lemon
  Squeezy subscription id that a user still has in `users.ls_subscription_id`; the
  subscription's next event then sets the plan. Look at the result first:
  ```sql
  update polar_subscriptions s set user_id = u.id
  from webhook_events e join users u on u.ls_subscription_id = e.payload->>'provider_subscription_id'
  where e.provider = 'polar' and e.event_name = 'subscription.migrated'
    and e.payload->'data'->>'id' = s.id and s.user_id is null
  returning s.id, s.user_id;
  ```

The repairs also work after the user was moved to `free`: the redelivered event sets the
plan again. (The last statement does not: `subscription_expired` has emptied
`users.ls_subscription_id` by then.)

The kit only acts on the events it receives. If a Lemon Squeezy subscription stops without a
`subscription_expired` event reaching your webhook, a user without a Polar subscription
keeps the plan until you change it yourself:

```sql
update users set plan = 'free', ls_subscription_id = null
where id = '<user id>' and polar_subscription_id is null;
```

If you ever have to move a switched Polar subscription to another user by hand, change the
user on the subscription and on the Lemon Squeezy subscription it replaced, and set the
plans of both users yourself. Every delivery of `subscription.migrated` gives the Polar
subscription to the user on the Lemon Squeezy subscription's row, so changing only
`polar_subscriptions` would be undone by a redelivery. In one transaction:

```sql
begin;
update polar_subscriptions set user_id = '<new users.id>' where id = '<Polar subscription id>';
update lemonsqueezy_subscriptions set user_id = '<new users.id>' where polar_subscription_id = '<Polar subscription id>';
update users set plan = 'free', polar_subscription_id = null where polar_subscription_id = '<Polar subscription id>';
update users set plan = '<plan>', polar_subscription_id = '<Polar subscription id>' where id = '<new users.id>';
commit;
```

### Subscriptions you do not switch

A Lemon Squeezy subscription that you leave alone keeps setting the plan as before, until
Lemon Squeezy stops renewing it (2027-03-31 at the latest). When `subscription_expired`
arrives, the kit moves the user to `free`, and `/pricing` offers **Upgrade** through Polar.
A customer can also subscribe at Polar earlier: send them a Polar Checkout Link for the
product of their plan and ask them to pay with the email of their account. From that
moment the Polar subscription gives the plan and no Lemon Squeezy event changes it. Cancel
that customer's Lemon Squeezy subscription so that they do not pay twice. A user should
not hold a subscription at both for longer than the move takes: see "Two providers at
once" in `docs/polar.md`, "Limits".

### License keys

License keys that the kit issued for Lemon Squeezy orders stay valid: a key lives in your
`licenses` table, not at the provider, and Polar's migration does not touch it. What Polar
moves are the keys of Lemon Squeezy's own license key feature, which the kit does not use.
To sell new keys through Polar, set `POLAR_PRODUCT_LICENSE` and `POLAR_CHECKOUT_LICENSE`
(`docs/licensing.md`). Polar's pages do not say whether importing past orders sends
`order.paid` events. The kit issues a key for every `order.paid` of a product in
`POLAR_PRODUCT_LICENSE`, so if you add an imported product to that variable, look at
`/admin/licenses` afterwards.
