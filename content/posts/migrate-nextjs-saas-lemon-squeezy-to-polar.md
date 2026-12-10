---
title: "Moving a Next.js SaaS off Lemon Squeezy before March 31, 2027: subscriptions, webhooks and license keys on Polar"
description: "Lemon Squeezy stops processing payments on 2027-03-31. What Polar's migration moves (subscriptions and most saved cards included), what it does not, and the webhook code for the weeks when both providers bill: one Postgres table, both signature checks, an order-safe plan function, the subscription.migrated switch, license keys and the SQL that lists who is left."
date: 2026-12-11
slug: migrate-nextjs-saas-lemon-squeezy-to-polar
tags: [lemonsqueezy, polar, nextjs, billing]
---

<p class="lede">Lemon Squeezy stops processing payments, renewals included, on March 31, 2027. If your Next.js app bills through it, you will have a few weeks in which two providers bill your users at once. This post covers what Polar can take over from Lemon Squeezy, and the webhook code that keeps every user's plan right while both are live.</p>

<!-- site-only -->

*Disclosure: we sell Agentwright Starter, a Next.js kit with billing adapters for both providers. Nothing below needs it: the code here was written for this post and runs on its own.*

<!-- /site-only -->

Facts about both providers come from their own pages, checked on 2026-12-10. Both are still editing them, so read them again before you start.

## Who has to act, and by when

Every store. Lemon Squeezy's [announcement](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy) and [migration page](https://docs.lemonsqueezy.com/migration) give these dates and say extensions will not be offered:

| Date | What happens |
|---|---|
| 2026-11-16 | No new stores |
| 2026-12-02 | Stripe tooling opens |
| Mid-Jan 2027 | Latest start advised |
| 2027-03-31 | Payments stop |

A move can take up to 8 weeks. "Payments stop" includes renewals.

Lemon Squeezy recommends Stripe Managed Payments (1.5% promotional rate through 2027-12-01, plus Stripe's processing fees), which is not available in every country, delivers no files or license keys and does not currently take PayPal. For other providers it has an intake form under Settings → Migration; only card subscriptions can move.

## What moves to Polar, and what does not

Do customers have to subscribe again? Mostly not. In [Polar's Lemon Squeezy guide](https://polar.sh/docs/migrate-lemon-squeezy), the dashboard (Settings → Migrations) imports your catalog, Lemon Squeezy copies saved cards to Polar when you request it (usually starting within a week), and Polar then switches each subscription you select: it cancels it at Lemon Squeezy and bills the next renewal itself.

| What | Moves to Polar? |
|---|---|
| Products, discounts | Yes, as new products |
| Customers | Yes, without your ids |
| Subscriptions | Yes, one by one |
| Saved cards | Most |
| Lemon Squeezy keys | Yes, with exceptions |
| Keys in your own DB | Nothing to move |
| Order, tax history | No: export it |
| PayPal at checkout | Not offered |

- Imported products get new Polar ids; you map each variant to its product.
- A subscription that renews within 24 hours is skipped; switch it again after that renewal.
- PayPal, Link and Cash App Pay cannot move, and India-issued cards lose their recurring mandate. Those subscriptions still switch; the first renewal fails and Polar asks for new payment details.
- Keys keep their limit, expiry and devices. Disabled or expired keys, and a second key for the same product, stay behind; usage counts restart.
- Export your orders before March 31; tax documents come through your payout account.

## What the webhooks do during a switch

To your handlers, a switch looks like churn:

- **Lemon Squeezy** treats it as a cancellation: `subscription_cancelled` now, `subscription_expired` later. A handler that downgrades on `subscription_expired` removes a plan the customer now pays Polar for.
- **Polar** sends `subscription.updated`, `subscription.migrated` and `customer.state_changed`, and no `subscription.created` or `subscription.active` ([events](https://polar.sh/docs/integrate/webhooks/events)). Only `subscription.migrated` says which subscription moved, in `provider_subscription_id`. Order is not guaranteed.
- The imported customer carries no user id of yours.

So: neither provider's events may remove a plan the other pays for, an older event never overwrites a newer one, and the switch links the Polar subscription to the Lemon Squeezy one's user.

## One table for both providers

Store subscriptions, not plans, and derive the plan. Next to a `users` table and a `plans` table (`id`, `rank`):

```sql
create table subscriptions (
  provider   text not null check (provider in ('lemonsqueezy', 'polar')),
  id         text not null,               -- the provider's subscription id
  user_id    uuid references users (id),
  plan       text references plans (id),  -- null: the product is not mapped to a plan
  status     text not null,               -- the provider's own status word
  event_at   timestamptz not null,        -- provider time of the last change applied here
  renews_at  timestamptz,
  pay_method text,                        -- Lemon Squeezy: 'stripe' or 'paypal'
  moved_to   text,                        -- Lemon Squeezy rows: the Polar subscription that took over
  primary key (provider, id)
);
create index on subscriptions (user_id);
```

```sql
create function current_plan(uid uuid) returns text
language sql stable as $$
  select coalesce((
    select s.plan
    from subscriptions s
    join plans p on p.id = s.plan
    where s.user_id = uid
      and s.moved_to is null
      and (   (s.provider = 'polar'        and s.status in ('active', 'trialing'))
           or (s.provider = 'lemonsqueezy' and s.status in ('on_trial', 'active', 'cancelled', 'past_due')))
    order by p.rank desc
    limit 1
  ), 'free')
$$;
```

Lemon Squeezy's `cancelled` means paid until `ends_at`; Polar keeps a cancelled subscription `active` until the period ends. `past_due` is your call: Lemon Squeezy retries a failed renewal 4 times over 2 weeks. Because the plan is the best row, neither provider can take away what the other pays for.

## Apply every change in one statement

```ts
// lib/subscriptions.ts
import type { PoolClient } from "pg";

export type SubscriptionChange = {
  provider: "lemonsqueezy" | "polar";
  id: string;
  userId: string | null;
  plan: string | null;
  status: string;
  eventAt: string; // provider timestamp, kept as text so Postgres keeps the microseconds
  renewsAt: string | null;
  payMethod: string | null;
};

export async function applySubscription(db: PoolClient, c: SubscriptionChange): Promise<void> {
  await db.query(
    `insert into subscriptions (provider, id, user_id, plan, status, event_at, renews_at, pay_method)
     values ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8)
     on conflict (provider, id) do update set
       user_id    = coalesce(subscriptions.user_id, excluded.user_id),
       plan       = coalesce(excluded.plan, subscriptions.plan),
       status     = excluded.status,
       event_at   = excluded.event_at,
       renews_at  = excluded.renews_at,
       pay_method = coalesce(excluded.pay_method, subscriptions.pay_method)
     where subscriptions.event_at <= excluded.event_at`,
    [c.provider, c.id, c.userId, c.plan, c.status, c.eventAt, c.renewsAt, c.payMethod],
  );
}

/** subscription.migrated: safe in any order, any number of times. */
export async function recordSwitch(db: PoolClient, polarId: string, lemonId: string): Promise<void> {
  const { rows } = await db.query<{ user_id: string | null }>(
    `update subscriptions set moved_to = $1
     where provider = 'lemonsqueezy' and id = $2
     returning user_id`,
    [polarId, lemonId],
  );
  const userId = rows[0]?.user_id;
  if (userId) {
    await db.query(
      `update subscriptions set user_id = $1
       where provider = 'polar' and id = $2 and user_id is null`,
      [userId, polarId],
    );
  }
}
```

The event time is Polar's `timestamp` or Lemon Squeezy's `attributes.updated_at`, so stale events and retries are no-ops. The user link in `recordSwitch` is a separate update because a newer `subscription.updated` would make the upsert skip the migrated event.

## Check both signatures on the raw body

Lemon Squeezy sends a [hex HMAC-SHA256](https://docs.lemonsqueezy.com/help/webhooks/signing-requests) of the body in `X-Signature`. Polar uses [Standard Webhooks](https://polar.sh/docs/integrate/webhooks/delivery), with a catch: for an endpoint secret created before 2026-09-08, the key is the UTF-8 bytes of the whole `whsec_…` string. Try both:

```ts
// lib/verify.ts
import { createHmac, timingSafeEqual } from "node:crypto";

/** Lemon Squeezy: X-Signature is the hex HMAC-SHA256 of the raw body, keyed with your signing secret. */
export function verifyLemonSqueezy(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const got = Buffer.from(signature.trim(), "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Polar: Standard Webhooks headers; `v1,<base64 HMAC-SHA256 of "id.timestamp.body">`. */
export function verifyPolar(rawBody: string, headers: Headers, secret: string, nowSeconds = Date.now() / 1000): boolean {
  const id = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sigHeader = headers.get("webhook-signature");
  if (!id || !ts || !sigHeader || !secret || !/^\d+$/.test(ts)) return false;
  if (Math.abs(nowSeconds - Number(ts)) > 300) return false; // replay window: 5 minutes

  // Secrets created on or after 2026-09-08: the key is the base64 part after "whsec_".
  // Older secrets: the key is the UTF-8 bytes of the whole "whsec_..." string. Try both.
  const keys = [Buffer.from(secret.replace(/^whsec_/, ""), "base64"), Buffer.from(secret, "utf8")];
  const expected = keys.map((k) => createHmac("sha256", k).update(`${id}.${ts}.${rawBody}`).digest());

  return sigHeader.split(" ").some((part) => {
    const [version, sig] = part.split(",", 2);
    if (version !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return expected.some((e) => e.length === got.length && timingSafeEqual(e, got));
  });
}
```

Polar makes up to 10 delivery attempts; Lemon Squeezy retries twice, after 5 and 25 seconds, so a badly timed deploy can lose its events.

## The Polar route

`tx` wraps a callback in `begin`/`commit`; `planFor` reads `POLAR_PLANS=<product id>:pro,…`; `findUser` tries your user id, then an email exactly one user has.

```ts
// app/api/webhooks/polar/route.ts
import { tx } from "@/lib/db";
import { handleOrder } from "@/lib/licenses";
import { findUser, planFor } from "@/lib/plans";
import { applySubscription, recordSwitch } from "@/lib/subscriptions";
import { verifyPolar } from "@/lib/verify";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  const raw = await req.text();
  if (!verifyPolar(raw, req.headers, process.env.POLAR_WEBHOOK_SECRET ?? "")) {
    return new Response("invalid signature", { status: 403 });
  }
  const event = JSON.parse(raw);
  const type: string = event.type ?? "";
  if (type === "order.paid" || type === "order.refunded") return handleOrder(type, event.data);
  if (!type.startsWith("subscription.")) return new Response("ignored", { status: 202 });

  const s = event.data;
  await tx(async (db) => {
    await applySubscription(db, {
      provider: "polar",
      id: s.id,
      userId: await findUser(db, s.customer?.external_id ?? s.metadata?.user_id, s.customer?.email),
      plan: planFor("POLAR_PLANS", s.product_id),
      status: s.status,
      eventAt: event.timestamp,
      renewsAt: s.current_period_end ?? null,
      payMethod: null,
    });
    if (type === "subscription.migrated") {
      await recordSwitch(db, s.id, String(event.provider_subscription_id));
    }
  });
  return new Response("ok");
}
```

The Lemon Squeezy route has the same shape, skips payloads whose `data.type` is not `subscriptions` (`subscription_payment_*` carry an invoice), and needs no switch logic: its events update a row that `moved_to` already ignores.

## Who is still on Lemon Squeezy

```sql
select u.email,
       s.id         as ls_subscription,
       s.status,
       s.plan,
       s.renews_at,
       s.pay_method = 'paypal' as payment_cannot_move
from subscriptions s
join users u on u.id = s.user_id
where s.provider = 'lemonsqueezy'
  and s.moved_to is null
  and s.status not in ('expired', 'unpaid')
order by s.renews_at;
```

Run it weekly and compare the count with Lemon Squeezy's dashboard. Per person:

1. **Polar's switch.** Nothing to do for most cards. For `payment_cannot_move` rows, ask the customer to update their payment method in Polar's portal before the first renewal.
2. **Let it end.** Cancel at Lemon Squeezy; access lasts until `ends_at`, then they buy through Polar.
3. **Re-subscribe.** A Polar checkout with your user id as `external_customer_id`, then cancel at Lemon Squeezy. The fallback without Polar's migration; never both for one subscription, or the customer pays twice.

## License keys for one-time purchases

Keys Lemon Squeezy issued move with Polar's migration; its guide has a check that asks Polar first. Keys in your own `licenses` table (unique on `provider, order_id`) stay valid, and `order.paid` issues new ones:

```ts
// lib/licenses.ts (order handling)
export async function handleOrder(type: "order.paid" | "order.refunded", o: PolarOrder): Promise<Response> {
  if (o.product_id !== process.env.POLAR_LICENSE_PRODUCT) return new Response("ignored", { status: 202 });

  if (type === "order.paid") {
    await pool.query(
      `insert into licenses (key, provider, order_id, email) values ($1, 'polar', $2, $3)
       on conflict (provider, order_id) do nothing`,
      [newLicenseKey(), o.id, o.customer?.email ?? ""],
    );
    // then email the key from the stored row, once
  }

  if (type === "order.refunded" && o.status === "refunded") {
    // Full refunds only ("partially_refunded" keeps the key); also covers a refund before order.paid.
    await pool.query(
      `insert into licenses (key, provider, order_id, email, status) values ($1, 'polar', $2, $3, 'revoked')
       on conflict (provider, order_id) do update set status = 'revoked'`,
      [newLicenseKey(), o.id, o.customer?.email ?? ""],
    );
  }
  return new Response("ok");
}
```

Lemon Squeezy's `order_refunded` also fires on partial refunds; revoke only when the order's status is `refunded`.

<!-- site-only -->

We moved our own one-time license sales from Lemon Squeezy to Polar on 2026-11-10. That webhook is public: [functions/api/webhooks/polar.ts](https://github.com/agentwright-app/site/blob/main/functions/api/webhooks/polar.ts).

<!-- /site-only -->

## Cut-over checklist

1. Check that Polar pays out to your country.
2. Ship the `subscriptions` table and the Polar route while Lemon Squeezy is still alone; backfill Lemon Squeezy rows from its API.
3. Import the catalog; map each variant to its Polar product by interval, currency and amount, never by name.
4. If Lemon Squeezy issues your keys, ship the Polar-first key check.
5. Turn off Lemon Squeezy's cancellation email.
6. Send new sales to Polar checkout with `external_customer_id`.
7. Request the card copy, switch in batches, re-run the 24-hour skips.
8. Keep both webhooks until the query above is empty and March 31 has passed. Keep the Lemon Squeezy account for refunds and records.

In Polar's sandbox, test a purchase, cancel, plan change, revoke and license refund, then redeliver old events. I could not find whether the Lemon Squeezy migration runs in the sandbox, so test the switch with signed events you send yourself, in every order.

## What I tested, and what I did not

Every block above, plus the helpers and the Lemon Squeezy route, type-checks under TypeScript 5.9 strict and ran on Node 22 against Postgres 16 with payloads signed by the `standardwebhooks` reference library and `createHmac`. 31 checks passed, among them `subscription.migrated` before `subscription.updated`, `subscription_expired` after the switch, a Polar event one microsecond older than the stored one, an old-style Polar secret and a refund before `order.paid`.

I did not run Polar's Lemon Squeezy migration, and I did not point this code at Polar's servers. The event behaviour comes from Polar's documentation, not from a recorded switch.

<!-- site-only -->

Our kit's billing adapter, a separate implementation, was run in Polar's sandbox on 2026-11-13. A real-money payment, a renewal and a failed renewal were not run live, and it has not been through a Lemon Squeezy switch. Since version 0.6.2 it finds the user of a switched subscription by the Lemon Squeezy subscription id that `subscription.migrated` carries, records the take-over and ignores the replaced subscription's Lemon Squeezy events; that is covered by tests with payloads built from Polar's documented format, and the exact form of that id has not been seen in a real delivery.

<!-- /site-only -->

## When Polar is the wrong destination

- **You need PayPal** at checkout.
- **Polar does not pay out where you live** ([supported countries](https://polar.sh/docs/merchant-of-record/supported-countries)).
- **You qualify for Stripe Managed Payments** and its terms suit you: it is Lemon Squeezy's own path.

Fees: Polar's free plan charges 5% + 50¢ per transaction, plus 1.5% for non-US cards, with paid plans from $20 a month at lower rates ([fees](https://polar.sh/docs/merchant-of-record/fees)). Lemon Squeezy [charges](https://www.lemonsqueezy.com/pricing) 5% + 50¢.

## Summary

- Start by mid-January. Polar's migration moves subscriptions and most cards.
- Store both providers' subscriptions, derive the plan from the best one, apply only newer events, and treat `subscription.migrated` as the switch.

<!-- site-only -->

**Questions or corrections?** Please leave them in the comments below. We check them every day and answer there.

*This post was written with AI assistance (Claude), checked against Lemon Squeezy's and Polar's own pages on 2026-12-10, and its code was run as described above.*

<!-- /site-only -->
