---
title: Subscription billing
slug: subscription-billing
summary: Subscription billing charges a customer a recurring price at a fixed interval until the subscription ends. It includes trials, plan changes with proration, renewals, retries after failed payments and cancellation.
kind: term
ring: 1
category: Billing and metering
aliases: [recurring billing, subscription lifecycle, dunning, proration, prorations, prorated, Smart Retries]
related: [usage-based-billing, merchant-of-record, plan-caps, webhook-signature-verification, idempotency]
figure: subscription-billing-cycle.svg
figure_caption: Each interval ends in a renewal; a failed payment opens a retry period.
sources:
  - title: How subscriptions work - Stripe Docs
    url: https://docs.stripe.com/billing/subscriptions/overview
    read: 2026-12-29
  - title: Using webhooks with subscriptions - Stripe Docs
    url: https://docs.stripe.com/billing/subscriptions/webhooks
    read: 2026-12-29
  - title: Prorations - Stripe Docs
    url: https://docs.stripe.com/billing/subscriptions/prorations
    read: 2026-12-29
  - title: Cancel subscriptions - Stripe Docs
    url: https://docs.stripe.com/billing/subscriptions/cancel
    read: 2026-12-29
  - title: Free trial periods - Stripe Docs
    url: https://docs.stripe.com/billing/subscriptions/trials/free-trials
    read: 2026-12-29
  - title: Set the subscription billing cycle - Stripe Docs
    url: https://docs.stripe.com/billing/subscriptions/billing-cycle
    read: 2026-12-29
  - title: Automate payment retries (Smart Retries) - Stripe Docs
    url: https://docs.stripe.com/billing/revenue-recovery/smart-retries
    read: 2026-12-29
  - title: Receive events in a webhook endpoint - Stripe Docs
    url: https://docs.stripe.com/webhooks
    read: 2026-12-29
  - title: Subscriptions (introduction) - Polar Docs
    url: https://polar.sh/docs/features/subscriptions/introduction
    read: 2026-12-29
  - title: Manage subscriptions - Polar Docs
    url: https://polar.sh/docs/features/subscriptions/manage
    read: 2026-12-29
  - title: Proration - Polar Docs
    url: https://polar.sh/docs/features/subscriptions/proration
    read: 2026-12-29
  - title: Trials - Polar Docs
    url: https://polar.sh/docs/features/subscriptions/trials
    read: 2026-12-29
  - title: Failed payments - Polar Docs
    url: https://polar.sh/docs/features/subscriptions/failed-payments
    read: 2026-12-29
  - title: Orders and subscriptions - Polar Docs
    url: https://polar.sh/docs/concepts/orders-and-subscriptions
    read: 2026-12-29
  - title: subscription.revoked (webhook reference, API version 2026-10) - Polar Docs
    url: https://polar.sh/docs/api-reference/2026-10/subscription_revoked
    read: 2026-12-29
  - title: subscription.cycled (webhook reference, API version 2026-10) - Polar Docs
    url: https://polar.sh/docs/api-reference/2026-10/subscription_cycled
    read: 2026-12-29
updated: 2027-01-04
publish: 2027-01-04
---

## Overview

A one-time sale ends with a payment. A subscription is a continuing agreement: the customer gets access, and the seller may charge again at the end of every interval. The payment provider keeps that agreement as an object with a price, a current period and a status, creates an invoice or order for each period, and tells the application about changes through webhooks.

The amount may be a flat fee, a fee per seat, a metered amount as in [[usage-based-billing|usage-based billing]], or a mix. This article describes the recurring part, with the documentation of Stripe and Polar as of 29 December 2026 as examples. Other providers use other names for the same steps.

## How it works

### Plans and intervals

A plan combines a price with an interval, commonly a month or a year. In Polar the interval belongs to the product, so that a monthly and a yearly plan are two products.[^9] In Stripe the renewal date follows a *billing cycle anchor*. If a month has no such day, the last day is used: a monthly subscription anchored on 31 January renews on 28 February (29 in a leap year), then 31 March, then 30 April.[^6]

### Status

The status says what stage the agreement is in. Applications usually derive access from it.

| Stage | Stripe[^1] | Polar[^14] |
|---|---|---|
| First payment not completed | `incomplete`, after 23 hours `incomplete_expired` | `incomplete` |
| Trial | `trialing` | `trialing` |
| Paid and running | `active` | `active` |
| Renewal payment failed | `past_due` | `past_due` |
| Retries exhausted | `canceled`, `unpaid` or still `past_due`, depending on settings | `canceled` or `unpaid` (see below) |
| Ended | `canceled` | `canceled` |

Polar's pages differ on the status after the last failed retry. The guide to failed payments and the overview of statuses say that the subscription moves to `canceled`;[^13][^14] the webhook reference for `subscription.revoked` says that the status becomes `unpaid`.[^15] The overview advises treating `unpaid` as ended,[^14] so code that handles both values the same way is correct in either case.

![State diagram: trialing leads to active; a failed renewal leads from active to past_due; a successful retry leads back to active; exhausted retries or a cancellation lead to canceled](figure:subscription-billing-states.svg "The common path of a subscription. Providers add further states, such as incomplete, unpaid or paused.")

### Trials

During a trial the subscription exists but nothing is charged for it yet. Stripe sends a `customer.subscription.trial_will_end` event three days before the end,[^2] and creates an invoice when the trial is over.[^5] Its documentation now calls these free trial periods a legacy method and recommends *trial offers* for new integrations.[^5] A trial may start with or without a payment method. Without one, the seller decides what happens at the end; Stripe can cancel the subscription, pause it or create an invoice.[^5] Polar puts a trial that ends without a payment method into the status `trial_ended`.[^12]

### Changing plans

When a customer switches in the middle of a period, part of the old price has been paid for time that will not be used. *Proration* settles the difference in proportion to time. Stripe's documentation gives the example of a move from a plan of 10 USD to one of 20 USD halfway through the month: a credit of 5 USD for the unused half of the old plan and a charge of 10 USD for the remaining half of the new one, so 5 USD in total.[^3]

![A month divided at its midpoint. The old plan costs 10 dollars, of which the unused half is credited as 5; the new plan costs 20 dollars, of which the remaining half is charged as 10; the difference is 5 dollars](figure:subscription-billing-proration.svg "Proration for an upgrade halfway through a period.")

Both providers calculate to the second.[^3][^11] They differ in when the difference is collected. In Stripe, prorations are by default added to the next invoice when the interval stays the same, and a credit is not refunded automatically.[^3] In Polar the behaviour is a setting, with options such as: invoice at once, add to the next invoice (the default for new organisations), or apply the change only from the next period.[^11] Usage-based prices are not prorated in Stripe.[^3]

### Renewals and failed payments

At the end of a period the provider creates an invoice (in Polar, an order) and charges the stored payment method. Cards expire, reach their limit or are declined, so some renewals fail. The subscription then becomes `past_due`, and a sequence of retries and messages begins, traditionally called *dunning*.

| | Stripe[^7] | Polar[^13] |
|---|---|---|
| Retry schedule | Smart Retries choose the times; new accounts start with up to 8 retries within 2 weeks. A custom schedule allows up to 3 retries | 2, 7, 14 and 21 days after the failure |
| Hard declines, such as a lost card | a retry goes through only after a new payment method is added | only the last attempt, on day 21, is made |
| Access meanwhile | decided by the application | benefits are revoked at once, unless a grace period of 2, 7, 14 or 21 days is set |
| After the last try | cancel, mark `unpaid` or leave `past_due` | the subscription is revoked and benefits end |

A failed first payment is a different case. In Stripe the subscription is then `incomplete`, and the customer has to complete it.[^1]

### Cancellation

- **At the end of the period.** The customer keeps what has been paid for. In Stripe, `cancel_at_period_end` is set to `true`; in Polar the subscription stays `active` until `current_period_end`. Both can be reversed until that moment.[^4][^10]
- **Immediately.** The subscription ends now. This is what Stripe's cancel call does by default.[^4] Polar calls it *revoking*.[^10]

Ending a subscription and returning money are separate actions. A canceled Stripe subscription cannot be reactivated; the customer needs a new one.[^4]

### Webhooks

Most changes happen without the customer being present, so an application learns of them from events:

| Moment | Stripe[^2] | Polar[^9][^16] |
|---|---|---|
| Created | `customer.subscription.created` | `subscription.created` |
| New period begins | `customer.subscription.updated` | `subscription.cycled` |
| Renewal paid | `invoice.paid` | `order.paid` |
| Payment failed | `invoice.payment_failed` | `subscription.past_due` |
| Changed | `customer.subscription.updated` | `subscription.updated` |
| Ended | `customer.subscription.deleted` | `subscription.revoked` |

Polar sends `subscription.cycled` when the new period begins, whether or not the renewal payment succeeds, so it does not prove a payment.[^16] Stripe does not guarantee that events arrive in order, and may deliver the same event more than once.[^8] A handler therefore needs a [[webhook-signature-verification|signature check]], [[idempotency|idempotent]] processing, and a way to tell old news from new, for example by fetching the current object from the API.

## Example

The script calculates a proration and applies a stream of webhook events in which one is repeated and one arrives late. The events are simplified; `version` stands for whatever orders the states, such as a fresh read from the provider. It was run with Node.js 22; no payment API was called.

```js
// Amounts in cents. fraction = share of the period that is still ahead.
function prorate(oldPrice, newPrice, { start, end, now }) {
  const fraction = (end - now) / (end - start);
  const credit = -Math.round(oldPrice * fraction), charge = Math.round(newPrice * fraction);
  return { credit, charge, due: credit + charge };
}
const day = 86_400_000, start = Date.UTC(2027, 3, 1), end = Date.UTC(2027, 4, 1);   // April: 30 days
console.log("upgrade, half used:    ", prorate(1000, 2000, { start, end, now: start + 15 * day }));
console.log("downgrade, 2/3 used:   ", prorate(2000, 1000, { start, end, now: start + 20 * day }));

const seen = new Set();
let sub = { status: "none", version: 0 };
function handle(event) {
  if (seen.has(event.id)) return "duplicate, ignored";
  seen.add(event.id);
  if (event.version <= sub.version) return "older than stored, ignored";
  sub = { status: event.status, periodEnd: event.periodEnd, version: event.version };
  return "applied";
}

// Access rule of this example: past_due keeps access for a 7-day grace period.
function hasAccess(now) {
  if (sub.status === "trialing" || sub.status === "active") return true;
  if (sub.status === "past_due") return now < sub.periodEnd + 7 * day;
  return false;
}

const events = [
  { id: "e1", version: 1, status: "trialing", periodEnd: start },
  { id: "e3", version: 3, status: "past_due", periodEnd: end },
  { id: "e2", version: 2, status: "active", periodEnd: end },            // late
  { id: "e3", version: 3, status: "past_due", periodEnd: end },          // repeated
  { id: "e4", version: 4, status: "active", periodEnd: end + 31 * day },
  { id: "e5", version: 5, status: "canceled", periodEnd: end + 31 * day },
];
for (const e of events) {
  const result = handle(e);
  console.log(`${e.id} ${e.status.padEnd(8)} ${result.padEnd(26)} -> ${sub.status}, access on 3 May: ${hasAccess(end + 2 * day)}`);
}
```

Saved as an `.mjs` file and run, it prints:

```text
upgrade, half used:     { credit: -500, charge: 1000, due: 500 }
downgrade, 2/3 used:    { credit: -667, charge: 333, due: -334 }
e1 trialing applied                    -> trialing, access on 3 May: true
e3 past_due applied                    -> past_due, access on 3 May: true
e2 active   older than stored, ignored -> past_due, access on 3 May: true
e3 past_due duplicate, ignored         -> past_due, access on 3 May: true
e4 active   applied                    -> active, access on 3 May: true
e5 canceled applied                    -> canceled, access on 3 May: false
```

The late `e2` would have set a customer with a failed payment back to `active` if events were applied in order of arrival. The negative amount in the downgrade is a credit; whether it is refunded or held against the next invoice depends on the provider and its settings.

## Common mistakes

- **Granting access on the redirect after checkout.** The customer may close the page; the webhook or an API read is the reliable signal.
- **Ending access as soon as a cancellation is requested.** With cancellation at period end, the paid time remains.[^10]
- **Treating `past_due` as the end.** A retry may still succeed.[^7]
- **Assuming the event order.** Stripe states that it does not guarantee it.[^8]
- **Adding a month by hand.** Month lengths differ; the period dates of the provider are authoritative.[^6]
- **Forgetting that a trial can end without a payment method.** The outcome depends on a setting.[^5][^12]
- **Confusing a plan with a limit.** A flat price does not bound the seller's costs; that is the task of [[plan-caps|plan caps]].
