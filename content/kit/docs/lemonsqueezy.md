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
deliveries of a real switch. Switch a few subscriptions first and look at `webhook_events`
before you switch the rest: Polar says a switch cannot be undone.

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
   variable does not give the plan (see "When a switch does not reach the user").
4. **Switch the buttons** when new sales should go to Polar: change
   `BILLING_PROVIDER=lemonsqueezy` to `polar` (or remove the line) and deploy. **Upgrade**
   now opens a Polar checkout. A user who still pays through Lemon Squeezy sees "Current
   plan" on their plan as before.
5. **Compare the emails.** The kit finds the user of a switched subscription by the email
   of the Polar customer (see below). Lemon Squeezy found the user by the id that `/pricing`
   put into the checkout link, so a customer may have paid with another email than the one
   of their account. Compare Polar's imported customer list with this list before you
   switch, and note the users whose email is not in it:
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
   | `ignored: no matching user for …; subscription … recorded as active` | No user has the customer's email. See "When a switch does not reach the user". |
   | `ignored: product … is not mapped to a plan (set POLAR_PRODUCT_PRO or …); <user id> stays on pro` | Step 3 is missing for this product. |
   | no row | The event did not arrive. Check the endpoint's deliveries in Polar. |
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
    variables. There is no migration: the `ls_*` columns stay in the database and are
    simply no longer written.

### What the kit does at a switch

Polar's events page says that at a switch Polar sends `subscription.updated`,
`subscription.migrated` and `customer.state_changed` (and `benefit_grant.created` or
`customer.updated` in some cases), not necessarily in that order, and no
`subscription.created`, `subscription.active` or `subscription.resumed`. Polar's guide says
Lemon Squeezy sends `subscription_cancelled` and later `subscription_expired`.

- **`subscription.migrated` has no handling of its own.** The kit treats it like every
  `subscription.*` event: it stores the subscription's product and status and works out the
  plan from the status (`docs/polar.md`, "What each event does"). It does not read the
  `provider` and `provider_subscription_id` that the event carries. `subscription.updated`
  does the same, so whichever of the two arrives first sets the plan and the other one
  changes nothing. `customer.state_changed`, `benefit_grant.created` and `customer.updated`
  are answered with 200 and ignored.
- **The user is found by email.** The four steps in `docs/polar.md`, "How an event finds
  its user", apply. A subscription that did not start at the kit's checkout has no
  `metadata.user_id`, and Polar's pages do not say that an imported customer carries your
  user id as `external_id`, so expect step 4 to decide: the Polar customer's email must be
  the `users.email` of exactly one user, compared without regard to case.
- **The plan becomes Polar's.** When the event is matched, the status is `active` and the
  product is mapped, the kit sets the plan of that product and puts the subscription's id
  into `users.polar_subscription_id`. The user's plan does not change if the product maps
  to the plan they already had. Polar's pages do not state the status a switched
  subscription arrives with; the kit gives a plan only for `active` and `trialing`.
- **Lemon Squeezy's cancellation and expiry then change nothing.** `subscription_cancelled`
  never changes a plan. `subscription_expired` and `subscription_updated` find
  `users.polar_subscription_id` set, leave the plan alone and log `kept <user id> on the
  plan a Polar subscription pays for`. `subscription_expired` also empties
  `users.ls_subscription_id`, which takes the user off the list in step 9.
- **The order of the two providers' events does not matter for the result.** If
  `subscription_expired` is applied before the Polar event (the Polar event was not matched
  or not delivered in time), the user is on `free` from then until the Polar event is
  applied, and then gets the plan back.
- **A subscription that was already cancelled at Lemon Squeezy** gives the plan until its
  end date. Polar then sends `subscription.canceled` and `subscription.revoked`, and the
  kit moves the user to `free`, as for any Polar subscription.
- **A customer whose payment method could not move** keeps the plan until the first
  renewal at Polar. When that payment fails, the subscription becomes `past_due`, and the
  kit moves the user to `free` at once and empties `users.polar_subscription_id`
  (`docs/polar.md`, "Failed payments", also for how to keep the plan during Polar's
  retries). `/pricing` tells the user that the last payment did not go through. When the
  customer has entered a payment method and a payment succeeds, the plan comes back.
  While such a user is on `free`, the plan is no longer Polar's, so a Lemon Squeezy event
  counts again: a late or repeated `subscription_updated` that still says `cancelled`
  would set the Lemon Squeezy plan again, and no Polar event takes that plan away. If you
  see `upgraded <user id> to …` from Lemon Squeezy for a user in this state, set the plan
  back with the last statement under "When a switch does not reach the user".

### When a switch does not reach the user

In two cases Polar bills the customer but the kit does not connect the subscription to the
plan: no user has the customer's email (`ignored: no matching user`), or the product is not
in `POLAR_PRODUCT_*` (`ignored: product … is not mapped to a plan`). The user then keeps the
plan for now, because Lemon Squeezy gave it. But nothing protects it: when Lemon Squeezy
sends `subscription_expired` at the end of the period it was paid for, the kit moves the
user to `free` although they pay at Polar. The kit does not correct this by itself. Repair
it before that date:

- **Product not mapped:** add the product id to `POLAR_PRODUCT_<PLAN>`, deploy, and
  redeliver any event of that subscription from the endpoint's delivery list in Polar
  (Settings → Webhooks).
- **No matching user:** connect the subscription to the user by hand, then redeliver any
  event of that subscription. Linking alone does not set or protect the plan; the
  redelivered event does.
  ```sql
  update polar_subscriptions set user_id = '<users.id>'
  where id = '<Polar subscription id>' and user_id is null;
  ```
  For many at once, this statement links every unmatched subscription whose logged
  `subscription.migrated` event names a Lemon Squeezy subscription id that a user still
  has in `users.ls_subscription_id`. It relies on `provider_subscription_id` being the id
  that Lemon Squeezy's webhooks sent, which we have not seen in a real delivery, so look
  at the result before you redeliver:
  ```sql
  update polar_subscriptions s set user_id = u.id
  from webhook_events e join users u on u.ls_subscription_id = e.payload->>'provider_subscription_id'
  where e.provider = 'polar' and e.event_name = 'subscription.migrated'
    and e.payload->'data'->>'id' = s.id and s.user_id is null
  returning s.id, s.user_id;
  ```

Both repairs also work after the user was moved to `free`: the redelivered event sets the
plan again. (The second statement does not: `subscription_expired` has emptied
`users.ls_subscription_id` by then.)

The kit only acts on the events it receives. If a Lemon Squeezy subscription stops without a
`subscription_expired` event reaching your webhook, a user without a Polar subscription
keeps the plan until you change it yourself:

```sql
update users set plan = 'free', ls_subscription_id = null
where id = '<user id>' and polar_subscription_id is null;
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
