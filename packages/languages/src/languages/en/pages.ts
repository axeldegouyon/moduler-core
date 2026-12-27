import type { SamplePages } from "../../pages.js";

/** The sample pages in English. */
export const en: SamplePages = {
  terms: {
    title: "Terms of sale",
    description: "The conditions that apply to every order.",
    content: `These terms apply to every order placed on this website. **This is a sample text: have yours written or checked by a lawyer.**

## Seller

The seller is named in the [legal notice](/legal-notice).

## Prices and payment

Prices are in euros and include VAT. The total, delivery included, is shown before you pay.

## Delivery

Delivery times and prices are on the [shipping page](/shipping).

## Right of withdrawal

You can withdraw from the contract within the period given on the [returns page](/returns), without a reason, [online](/withdrawal).

## Subscriptions

This section applies to the products sold by subscription.

- **Order.** You choose how often a product is delivered, among the intervals on its page. Before you pay, you see the price, the interval and the total of the next deliveries, and you agree to the automatic payments.
- **Payment.** The first delivery is paid with your order. Each of the next ones is charged to your saved card on its date. We email you the amount and the date at least {{subscriptions.noticeDays}} days before. A higher amount is never charged before we have told you.
- **Changes.** In your [account](/account), or with the link in our emails, you can skip a delivery or cancel. In your account, you can also pause the subscription, or change its interval, quantity, address or card.
- **Duration.** A subscription has no minimum period. You can cancel it online at any time, free of charge: nothing is charged after that.
- **Payment refused.** We try {{subscriptions.retry.attempts}} times in {{subscriptions.retry.overDays}} days, then the subscription is paused. Nothing is sent without payment.
- **Product unavailable.** The delivery is postponed by {{subscriptions.postponeDays}} days, and nothing is charged meanwhile.
- **End of an offer.** When we stop offering a product by subscription, or at your interval, you receive one more delivery, then your subscription ends by itself. We tell you by email. You can keep it by choosing another interval, if the product still has one.
- **Withdrawal.** The right of withdrawal applies to your subscription and to the products you receive, as explained above.

## Legal guarantees

You benefit from the legal guarantee of conformity for two years after delivery.

## Disputes

Write to us first through the [contact page](/contact). You can also use the consumer mediator named in the legal notice.`,
  },
  privacy: {
    title: "Privacy policy",
    description: "What we do with your personal data.",
    content: `**This is a sample text: complete it with your own processing activities.**

## What we collect

To deliver an order we need your name, address, email and phone number. We give your address only to those who prepare and deliver your order, and nothing more.

## Why, and for how long

- Orders: to fulfil the contract, then for the time accounting law requires.
- Emails about offers: only with your consent, until you withdraw it.
- Measurement and advertising: only with your consent. See the [cookie policy](/cookies).

## Your rights

You can [receive a copy of your data or have it deleted](/privacy-request) at any time. You can also complain to your data protection authority.`,
  },
  shipping: {
    title: "Shipping",
    description: "Delivery times, prices and countries.",
    content: `We deliver to France, Belgium, Germany, Spain, Italy and the Netherlands.

The exact dates and price for your country are on every product page and at checkout. You receive an email at each step, and you can [follow your order](/order-status) at any time.`,
  },
  returns: {
    title: "Returns and refunds",
    description: "How to send a product back and when you are refunded.",
    content: `You have {{returns.windowDays}} days after delivery to change your mind.

1. Open the [withdrawal page](/withdrawal) and choose the items.
2. Follow the instructions we send you by email.
3. We refund you within 14 days, with the payment method you used.

If the product arrived damaged, [write to us](/contact) with a photo: we take care of the return.`,
  },
  "legal-notice": {
    title: "Legal notice",
    description: "Who runs this website.",
    content: `**This is a sample text: replace it with your company's details.**

- Publisher: {{identity.legalEntity.name}}, {{identity.legalEntity.address}}
- Registration number: {{identity.legalEntity.registrationNumber}}
- VAT number: {{identity.legalEntity.vatNumber}}
- Publication director: to complete
- Host: name, address and phone number to complete
- Consumer mediator: name and website to complete`,
  },
  contact: {
    title: "Contact us",
    description: "Ask us anything about a product or an order.",
    content: `We answer within one working day. For an order, [its status page](/order-status) is the quickest way to know where it is.`,
  },
  cookies: {
    title: "Cookie policy",
    description: "The cookies and trackers this website uses.",
    content: `## Needed for the store to work

These cookies keep your cart, your session, your language and your privacy choice. They need no consent.

| Cookie | Use | Kept for |
| --- | --- | --- |
| \`moduler_cart\` | Your cart | 30 days |
| \`moduler_customer\`, \`moduler_affiliate\` | Your session | {{security.customerSessionDays}} days for a customer, {{security.affiliateSessionDays}} for an affiliate |
| \`moduler_order\` | The confirmation of your last order | 1 day |
| \`moduler_code\` | A code waiting for your first product | 1 day |
| \`moduler_locale\` | The language you chose | 1 year |
| \`moduler_consent\` | Your privacy choice | {{consent.validDays}} days |
| \`moduler_capture\` | Not asking for your email again | {{lifecycle.emailFormRepeatDays}} days |

We also count visits with a tool that uses no cookie and does not recognise you.

## Only with your consent

- **Analytics**: recordings of how pages are used, without what you type.
- **Marketing**: the Meta Pixel (\`_fbp\`, 3 months), Google Ads (\`_gcl_au\`, 3 months) and the affiliate who sent you (\`moduler_ref\`, {{affiliates.attributionWindowDays}} days).

You can change your choice at any time with the "Privacy choices" button at the bottom of every page.`,
  },
  about: {
    title: "About us",
    description: "Who we are and how we choose our products.",
    content: `We are a small team that likes simple objects. We test each one at home before we sell it.

{{products:tableware}}`,
  },
};
