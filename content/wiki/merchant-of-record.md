---
title: Merchant of record
slug: merchant-of-record
summary: A merchant of record (MoR) is the business that legally sells a product to the customer and answers for sales tax or VAT, refunds and chargebacks. Software sellers can use a reseller as MoR instead of selling directly.
kind: term
ring: 1
category: Billing and metering
aliases: [merchants of record, MoR, merchant-of-record]
related: [webhook-signature-verification, idempotency, usage-metering, plan-caps]
figure: merchant-of-record-roles.svg
figure_caption: The customer buys from the merchant of record, which pays the software company out.
sources:
  - title: Determine and configure the merchant of record (MoR) - Stripe Documentation
    url: https://docs.stripe.com/connect/merchant-of-record
    read: 2026-12-22
  - title: Merchant of Record - Polar Documentation
    url: https://polar.sh/docs/merchant-of-record/introduction
    read: 2026-12-22
  - title: Merchant of Record - Lemon Squeezy Docs
    url: https://docs.lemonsqueezy.com/help/payments/merchant-of-record
    read: 2026-12-22
  - title: Visa Core Rules and Visa Product and Service Rules (24 October 2026), Glossary
    url: https://usa.visa.com/dam/VCOM/download/about-visa/visa-rules-public.pdf
    read: 2026-12-22
  - title: The One Stop Shop - VAT e-Commerce - European Commission
    url: https://vat-one-stop-shop.ec.europa.eu/one-stop-shop_en
    read: 2026-12-22
  - title: Sales Tax and VAT - Lemon Squeezy Docs
    url: https://docs.lemonsqueezy.com/help/payments/sales-tax-vat
    read: 2026-12-22
  - title: Refunds and Chargebacks - Lemon Squeezy Docs
    url: https://docs.lemonsqueezy.com/help/payments/refunds-chargebacks
    read: 2026-12-22
  - title: Disputes - Stripe Documentation
    url: https://docs.stripe.com/disputes
    read: 2026-12-22
  - title: How Managed Payments works - Stripe Documentation
    url: https://docs.stripe.com/payments/managed-payments/how-it-works
    read: 2026-12-22
  - title: Money flow - Polar Documentation
    url: https://polar.sh/docs/concepts/money-flow
    read: 2026-12-22
  - title: LEMSQZY* Statement Descriptor - Lemon Squeezy Docs
    url: https://docs.lemonsqueezy.com/help/getting-started/statement-descriptor
    read: 2026-12-22
  - title: Webhook delivery - Polar Documentation
    url: https://polar.sh/docs/integrate/webhooks/delivery
    read: 2026-12-22
  - title: Usage-based Billing - Lemon Squeezy Docs
    url: https://docs.lemonsqueezy.com/help/products/usage-based-billing
    read: 2026-12-22
  - title: "Usage: events & meters - Polar Documentation"
    url: https://polar.sh/docs/concepts/usage
    read: 2026-12-22
  - title: Saying goodbye to Lemon Squeezy - Lemon Squeezy blog (16 November 2026)
    url: https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy
    read: 2026-12-22
updated: 2026-12-26
publish: 2026-12-26
---

## Overview

Every sale has a seller, and the seller carries the obligations that come with it. Stripe's documentation defines the merchant of record as the entity the customer understands they are buying from, and as the business responsible for the transaction and for customer recourse such as refunds and disputes.[^1] Lemon Squeezy's documentation describes it as the legal entity selling goods or services to the end customer, responsible for handling the payment, collecting sales tax, processing refunds and chargebacks and ensuring PCI compliance.[^3]

For a small company selling software subscriptions worldwide, one of the heaviest of these obligations is indirect tax. Polar's documentation notes that most countries and many US states tax digital goods and services whether or not the seller is based there, and that the seller has to both collect the right tax for each customer and remit it, which means registering with each tax authority and filing on time; it calls complying everywhere from day one hard and expensive, even for large companies.[^2] A reseller that acts as merchant of record takes on those duties: it resells the software to the customer in its own name and is liable for the tax,[^2][^3] then pays the software company what remains after tax and its fees.[^10]

Visa's rules do not use the term. They speak of a *merchant*, an entity that accepts a card for the sale of goods or services, and of the parties that stand between merchants and the bank that acquires their transactions.[^4] Which entity is the merchant of record is a question of the commercial arrangement; Stripe advises deciding it from the customer's point of view, not from the name of a platform or the payment configuration.[^1]

## How it works

### Three ways to take a payment

| | Direct merchant | Sponsored merchant | Merchant of record (reseller) |
|---|---|---|---|
| Who sells to the customer | the company | the company | the reseller[^2] |
| Who handles the card payment | a payment processor for the company | a payment facilitator, which contracts with the acquirer on the company's behalf[^4] | the reseller |
| Who registers for and remits sales tax and VAT | the company | the company | the reseller[^2] |
| Who answers refunds and chargebacks | the company[^1] | the company[^1] | the reseller[^3] |

Visa defines a *payment facilitator* as an entity that contracts with an acquirer to deposit transactions, receive settlement from, or contract with an acquirer on behalf of a *sponsored merchant*, and a sponsored merchant as an entity that, under its contract with the payment facilitator, accepts cards to sell goods or services.[^4] A sponsored merchant is still the merchant: the facilitator simplifies how it gets paid, not who sells. A *marketplace*, in Visa's glossary, brings cardholders and retailers together on a website or app and processes transactions and receives settlement on the retailers' behalf.[^4]

Polar's documentation draws the same line between a payment service provider, which moves money between customers and the seller while every obligation of the sale stays with the seller, and a merchant of record, which "sits one layer above" and takes on the seller's obligations. Its comparison lists the trade: a payment provider has lower fees, low-level and flexible APIs, and allows any pricing model the seller can build; a merchant of record has higher fees that cover tax and compliance, and offers the pricing models it supports.[^2]

![Three columns. Direct merchant: the company sells and uses a payment processor. Sponsored merchant: the company still sells, and a payment facilitator contracts with the acquirer for it. Merchant of record: the company supplies a reseller, which sells. In the first two columns tax, refunds and disputes fall to the company; in the third, to the reseller](figure:merchant-of-record-models.svg "Only in the third arrangement does the seller change.")

### Sales tax and VAT

Polar's documentation works through a $10 monthly subscription sold to Sweden, where VAT is 25 percent: a Swedish consumer pays $12.50, of which $2.50 goes to the Swedish tax authority, while a Swedish business with a VAT number pays $10 and accounts for the VAT itself under the reverse charge.[^2] Lemon Squeezy's example is a $15 product bought from the United Kingdom, where it adds 20 percent VAT, $3, for a total of $18.[^6]

The European Union's rules show what registration involves. Without the One Stop Shop schemes, a supplier would have to register in each member state where it supplies goods or services to its customers; with them, a business registers in a single member state, the member state of identification, and declares and pays the VAT due in the other member states through OSS returns filed there, quarterly under the Union and non-Union schemes. The schemes are optional, but a business that joins one must use it for all supplies the scheme covers, in all member states.[^5] A merchant of record carries this for its sellers: Polar says it registers in new markets as thresholds are reached and files and pays on an ongoing basis.[^2]

The arrangement has side effects that Polar's documentation lists: the reseller's total sales count toward each country's threshold, so some customers pay tax that a small direct seller below the threshold would not have charged; and the software company cannot deduct VAT it pays on its own purchases against these sales, because it is not the seller. Income tax on the company's earnings stays with the company.[^2] Lemon Squeezy gives the same advice about tax on payouts.[^6]

### Refunds and chargebacks

A chargeback, or dispute, is a card payment reversed at the cardholder's request. Visa's glossary defines a dispute as a transaction that an issuer returns to an acquirer.[^4] Stripe describes the sequence: the cardholder questions the payment with the card issuer, the issuer creates a formal dispute on the card network, which immediately reverses the payment and takes the amount and one or more network dispute fees from Stripe, and Stripe then debits the merchant's balance.[^8]

![Sequence. 1: the cardholder disputes a charge with the card issuer. 2: the issuer files the dispute on the card network and the payment is reversed with fees. 3: the acquirer side takes the amount from the merchant of record. 4: the merchant of record answers with evidence or refunds. 5: it deducts the amount and its dispute fee from the software company's next payout](figure:merchant-of-record-dispute.svg "With a merchant of record, the reseller faces the card network; the software company sees a deduction.")

With a merchant of record, the reseller takes the dispute and passes the cost on. Lemon Squeezy's documentation says it is generally responsible for handling chargebacks against its sellers' sales, usually offers a full refund on the seller's behalf, and deducts the refunded amount (minus its platform fee) plus a $15 dispute fee from the next payout; it also reserves the right to issue refunds within 60 days of purchase to prevent chargebacks, whatever refund policy the seller sets.[^7] Stripe's Managed Payments submits dispute evidence on the seller's behalf without asking for more, may accept a dispute it judges unlikely to win, can refund within 60 days of the transaction in certain cases, and may issue a refund without the seller's approval if the seller does not answer a request for input within 48 hours.[^9] Polar's documentation says it may refund an order itself to head off a likely chargeback, and that each dispute's fee is deducted from the seller's balance whatever the outcome.[^10]

### Money flow and the customer's view

The reseller collects the whole payment, keeps the tax for remittance and its own fees, and pays the rest to the seller.[^10] Lemon Squeezy's UK example breaks the $18 total down as follows:[^6]

| Line | Amount |
|---|---|
| Subtotal | $15.00 |
| Tax (20 % VAT) | $3.00 |
| Total paid by the customer | $18.00 |
| Platform fee ($0.50 + 5 % of total + 1.5 % international payment) | $1.67 |
| Net to the seller (total − tax − fee) | $13.33 |

![A bar for the 18 dollars the customer pays, divided into 3 dollars of VAT kept for the tax authority, 1.67 dollars of platform fee and 13.33 dollars paid out to the seller](figure:merchant-of-record-payout.svg "The seller's revenue is what is left after tax and the reseller's fee.")

Because the reseller is the seller, its name is the one customers see. Lemon Squeezy's purchases appear on bank statements as `LEMSQZY*` followed by the store ID, "because Lemon Squeezy acts as the Merchant of Record for all transactions".[^11] Under Managed Payments, customers see Link as the merchant of record, purchases are shown as "Sold through Link", and the statement reads `LINK.COM*` with the seller's descriptor.[^9] Stripe's MoR guide explains why this matters for anyone choosing a setup: card network rules require the brand to be clear and consistent across checkout, terms, receipts and the statement descriptor, and a mismatch leads to unrecognised charges, disputes and possibly fines.[^1]

## In a software product

An application sold through a merchant of record does not see the payment; it learns about orders, renewals, refunds and cancellations from the reseller's webhooks. Polar's delivery documentation shows the two properties a handler has to cope with: deliveries are signed, and should be checked against the raw body before anything is parsed (see [[webhook-signature-verification]]); and a failed delivery is retried, up to 10 attempts in total, while order is not guaranteed, so handlers should be idempotent on the `webhook-id` header and read state from the payload rather than from arrival order (see [[idempotency]]).[^12]

For products priced by consumption, such as AI applications billed per token, both Polar and Lemon Squeezy document usage-based billing, in which the application reports usage to the reseller and the reseller aggregates it and charges for it.[^13][^14] The application still has to measure that usage itself first, which is the job of [[usage-metering|usage metering]], and to stop it in time, which is the job of [[plan-caps|plan caps]].

## Common mistakes

- **Assuming a payment processor handles tax.** A processor moves money; registering, collecting and remitting stay with the seller unless a merchant of record takes them over.[^2]
- **Choosing the MoR from the integration.** Stripe's guide says the customer-facing arrangement decides who the MoR is, not the charge type or platform label.[^1]
- **Inconsistent branding.** A storefront in one name and a statement in another invites unrecognised-charge disputes.[^1]
- **Forgetting income tax.** A reseller covers sales tax and VAT, not the seller's own income tax.[^2][^6]
- **Treating webhooks as exactly once and in order.** Retries repeat events and order is not guaranteed.[^12]

## History

| Date | Event |
|---|---|
| 1 July 2021 | The EU's mini One Stop Shop of 2015 is extended to the One Stop Shop, covering a wider range of supplies.[^5] |
| 16 November 2026 | Lemon Squeezy closes new store sign-ups and announces that it will stop processing payments on 31 March 2027; it points sellers in supported countries to Stripe's Managed Payments, the merchant of record service built on Stripe by the same team.[^15] |
