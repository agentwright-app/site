---
title: Usage-based billing
slug: usage-based-billing
summary: "Usage-based billing charges customers for what they use, measured in units such as requests, tokens or gigabytes, instead of a flat fee alone. A meter counts the usage, a price turns the count into money, and an invoice collects it."
kind: term
ring: 1
category: Billing and metering
aliases: [usage-based pricing, usage based billing, metered billing, metered pricing, metered price, metered prices, consumption-based pricing, pay-as-you-go]
related: [usage-metering, plan-caps, merchant-of-record, idempotency, tokens]
figure: usage-based-billing-pipeline.svg
figure_caption: "From single events to one amount on an invoice."
sources:
  - title: "How usage-based billing works - Stripe Documentation"
    url: https://docs.stripe.com/billing/subscriptions/usage-based/how-it-works
    read: 2026-12-23
  - title: "Recurring pricing models - Stripe Documentation"
    url: https://docs.stripe.com/products-prices/pricing-models
    read: 2026-12-23
  - title: "Set up tiered pricing - Stripe Documentation"
    url: https://docs.stripe.com/subscriptions/pricing-models/tiered-pricing
    read: 2026-12-23
  - title: "Create and configure a meter - Stripe Documentation"
    url: https://docs.stripe.com/billing/subscriptions/usage-based/meters/configure
    read: 2026-12-23
  - title: "Record usage for billing with the API - Stripe Documentation"
    url: https://docs.stripe.com/billing/subscriptions/usage-based/recording-usage-api
    read: 2026-12-23
  - title: "Billing credits - Stripe Documentation"
    url: https://docs.stripe.com/billing/subscriptions/usage-based/billing-credits
    read: 2026-12-23
  - title: "Create a billing meter event - Stripe API Reference"
    url: https://docs.stripe.com/api/billing/meter-event/create
    read: 2026-12-23
  - title: "Usage - Polar documentation"
    url: https://polar.sh/docs/features/usage-based-billing/introduction
    read: 2026-12-23
  - title: "Send events - Polar documentation"
    url: https://polar.sh/docs/features/usage-based-billing/event-ingestion
    read: 2026-12-23
  - title: "Meters - Polar documentation"
    url: https://polar.sh/docs/features/usage-based-billing/meters
    read: 2026-12-23
  - title: "Usage-based pricing - Polar documentation"
    url: https://polar.sh/docs/features/usage-based-billing/billing
    read: 2026-12-23
  - title: "Credits - Polar documentation"
    url: https://polar.sh/docs/features/usage-based-billing/credits
    read: 2026-12-23
  - title: "Pricing - Claude API Docs"
    url: https://platform.claude.com/docs/en/about-claude/pricing
    read: 2026-12-23
  - title: "Basic usage-based billing - Stripe Documentation"
    url: https://docs.stripe.com/billing/subscriptions/usage-based
    read: 2026-12-23
updated: 2026-12-27
publish: 2026-12-27
---

## Overview

A flat subscription charges every customer the same amount. A usage-based price follows consumption: Stripe's documentation describes it as charging customers based on their usage of a product or service, and lists it beside flat-rate, per-seat and tiered pricing.[^2] The unit is whatever the seller can count and the buyer can understand, for example API requests, processing time or data storage.[^1]

Products built on language models often use it because their own costs behave this way. Model providers charge per [[tokens|token]], with separate prices for input and output. On 23 December 2026, Claude Opus 5.6 cost $4 per million input tokens and $20 per million output tokens.[^13] One customer's long agent run can therefore cost many times as much as another's short question, and a flat fee has to be set for some average of the two. A price that rises with usage passes the difference on; a flat fee combined with [[plan-caps|plan caps]] limits it instead.

## How it works

Billing by usage is a pipeline with four stages: record, meter, rate, invoice.

### Recording events

The application reports each piece of usage as an event. A Stripe meter event carries an event name, a customer identifier, a numerical value, and optionally a timestamp and a unique identifier.[^1] A Polar event has a name, a customer and a `metadata` object with the numbers and labels to be measured; the documentation asks for one event per thing that happened, not running totals.[^9]

Events travel over a network, so some are sent twice. Both services let the sender attach an identifier that makes a repeat harmless, a use of [[idempotency|idempotency]]:

| | Stripe meter events | Polar events |
|---|---|---|
| Identifier field | `identifier` | `external_id` |
| Effect of a repeat | uniqueness enforced within a rolling period of at least 24 hours[^7] | skipped and counted in `duplicates`[^9] |
| Oldest accepted timestamp | 35 calendar days[^7] | any point in the past[^9] |
| Correcting a wrong event | can be cancelled within 24 hours; a sum meter also accepts negative values[^4] | events are immutable; offset with credits[^9] |

### Metering

A *meter* selects events and aggregates them into one number per customer and period. Stripe's meters can sum the values, count the events or take the last value.[^4] Polar's meters combine a filter with a function such as count, sum, average, minimum or maximum.[^10] Tokens call for a sum, requests for a count. The meter at the billing provider is separate from the application's own [[usage-metering|usage metering]], which also serves cost control and limits, and the two totals should agree. Usage can also be metered without being charged, to see which features are used and what they cost.[^8]

### Rating

Rating applies the price to the metered quantity. The common models are:

| Model | The customer pays |
|---|---|
| Per unit | the same rate for every unit |
| Volume tiers | the rate of the tier that the total falls in, for all units[^11] |
| Graduated tiers | the rate of each tier for the units inside it, added up[^11] |
| Fixed fee and overage[^2] | a base fee, often with some usage included, then a rate for the excess |
| Prepaid credits | in advance; usage draws the balance down[^12] |

The two tier models are easily confused. Polar's example has a first tier of up to 1,000 units at $0.10 and a rate of $0.08 beyond it. For 1,400 units, volume pricing gives 1,400 × $0.08 = $112, and graduated pricing gives $100 + $32 = $132.[^11] With volume tiers the total can fall when usage rises past a boundary, as Stripe's documentation points out.[^3]

![Line chart of total price against tokens used, up to 3 million. The graduated line rises to $20 at 1 million and then to $50. The volume line rises to $20, drops to $15 just past 1 million, and reaches $45](figure:usage-based-billing-tiers.svg "With volume tiers, one unit more can make the whole bill smaller.")

A cap limits the result. Polar's `cap_amount` sets the most a customer pays for a meter in a period, whatever the usage.[^11] It limits the charge and not the consumption.

### Invoicing

Usage is normally charged *in arrears*, after the period in which it happened. On a monthly subscription Polar adds usage up over the month and invoices it at renewal with the rest of the subscription; a yearly plan can have a shorter meter cycle.[^11]

Late events are a difficult case, because the invoice may already be closed. Stripe may accept an event after the invoice is final without billing it on that invoice or the next.[^5] Polar puts late events on the next invoice for count and sum meters and does not bill them for the other functions.[^9] If a [[merchant-of-record|merchant of record]] sells the product, it issues the invoice, and the application still has to report the usage.

## Credits and overage

Credits turn the order around: the customer pays or is granted units first, and usage consumes them. In Polar, a customer's balance is credited units minus consumed units. Once it is used up, usage is billed as overage if the product has a metered price, and otherwise it is not charged at all.[^12] Unused credits expire at the end of the period unless rollover is on.[^12] Stripe applies credit grants to an invoice after discounts and before taxes, and they do not expire unless an expiry time is set.[^6]

![One customer's 3 million tokens: 0.5 million covered by credits, then 1 million at $20 and 1.5 million at $15 per million, $42.50 in all, capped at $40. With the $10 base fee the invoice is $50](figure:usage-based-billing-credits.svg "Credits, overage and cap applied to one customer's usage, with the numbers of the example below.")

A credit balance at the billing provider does not stop anyone. Polar states that events are always accepted and that the application must check the balance and refuse requests itself.[^12] Stripe says that customers can exceed their balance during the cycle with its basic billing credits, because these are reconciled at invoice time; it names Metronome, which it calls its primary platform for usage-based billing, for credits that are drawn down in real time.[^1] Stripe recommends Metronome for all new usage-based integrations and keeps the meters described here for existing ones.[^14]

## Example

The script runs the pipeline for two customers: it removes a duplicate event, sums tokens, compares volume with graduated tiers, and applies included credits and a cap. Prices are invented. It was run with Node.js 22.

```js
// Money is in integer micro-dollars (1 USD = 1,000,000) so that small unit prices stay exact.
const usd = (micro) => `$${(micro / 1e6).toFixed(2)}`;

const events = [
  { id: "req-1", customer: "ana", tokens: 700_000 },
  { id: "req-2", customer: "ana", tokens: 900_000 },
  { id: "req-2", customer: "ana", tokens: 900_000 },     // the same event, sent again by a retry
  { id: "req-3", customer: "ben", tokens: 200_000 },
  { id: "req-4", customer: "ana", tokens: 1_400_000 },
];

// 1. Meter: drop duplicates by event id, then sum per customer.
function meter(list) {
  const seen = new Set(), totals = {};
  for (const e of list) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    totals[e.customer] = (totals[e.customer] ?? 0) + e.tokens;
  }
  return totals;
}

// 2. Rate: tiers are { upTo, perToken } with an inclusive upper bound; the last one is open-ended.
const tiers = [{ upTo: 1_000_000, perToken: 20 }, { upTo: Infinity, perToken: 15 }];
const volume = (units) => units * tiers.find((t) => units <= t.upTo).perToken;
function graduated(units) {
  let total = 0, from = 0;
  for (const t of tiers) {
    total += Math.max(0, Math.min(units, t.upTo) - from) * t.perToken;
    from = t.upTo;
  }
  return total;
}

// 3. Invoice: included credits first, then the overage at the graduated rate, up to a cap.
function invoice(units, { base, credits, cap }) {
  const overage = Math.max(0, units - credits);
  const usage = Math.min(graduated(overage), cap);
  return { units, overage, usage: usd(usage), total: usd(base + usage) };
}

const plan = { base: 10_000_000, credits: 500_000, cap: 40_000_000 };
const usage = meter(events);
console.log(usage);
for (const units of [1_000_000, 1_000_001, 3_000_000]) {
  console.log(`${units.toLocaleString("en").padStart(9)} tokens: volume ${usd(volume(units))}, graduated ${usd(graduated(units))}`);
}
for (const [customer, units] of Object.entries(usage)) console.log(customer, invoice(units, plan));
```

Saved as an `.mjs` file and run, it prints:

```text
{ ana: 3000000, ben: 200000 }
1,000,000 tokens: volume $20.00, graduated $20.00
1,000,001 tokens: volume $15.00, graduated $20.00
3,000,000 tokens: volume $45.00, graduated $50.00
ana { units: 3000000, overage: 2500000, usage: '$40.00', total: '$50.00' }
ben { units: 200000, overage: 0, usage: '$0.00', total: '$10.00' }
```

The repeated event `req-2` is counted once, so Ana has 3,000,000 tokens and not 3,900,000. One token past the first tier, the volume price falls from $20.00 to $15.00, while the graduated price barely moves. Ana's overage of 2,500,000 tokens would cost $42.50 and is capped at $40.00; Ben stays within the credits and pays only the base fee. Amounts are integers in millionths of a dollar, because a price per token is far below one cent.

## Common mistakes

- **Events without a stable identifier.** A retry can then become a second charge.[^9]
- **Rounding each event to cents.** Many small amounts round to zero; rounding belongs at the end, on the invoice line.
- **Taking a credit balance or a price cap for a usage limit.** Neither blocks requests.[^11][^12]
- **Mixing up volume and graduated tiers.** The same table of rates gives different totals.[^11]
- **Reporting usage late.** Depending on the provider and the meter, it may never be billed.[^5][^9]
- **Giving no view of the running total.** A customer who sees usage only on the invoice cannot react to it. Stripe's documentation says that its basic meters do not show live totals in the middle of a cycle; it does offer usage summaries, which are updated asynchronously.[^1]
