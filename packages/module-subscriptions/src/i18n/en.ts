/** What the admin shows, in English. */
export const admin = {
  "code.POSTPONED": "Postponed",
  "code.SKIPPED": "Skipped",
  "code.SUBSCRIPTION": "A subscription",
  "menu.subscriptions": "Subscriptions",

  "productSubscription.title": "Subscription",
  "productSubscription.none": "Sold once only.",
  "productSubscription.disabled":
    "Subscriptions are off in this store: turn them on in the store settings.",
  "productSubscription.intervals": "Intervals in days",
  "productSubscription.intervalsHint":
    "Separate them with commas, for example 14, 30, 45. Each one must be longer than the notice before a charge ({days} days).",

  "subscriptions.none": "No subscriptions here.",
  "subscriptions.customer": "Customer",
  "subscriptions.every": "Every",
  "subscriptions.days": { by: "days", one: "Every day", other: "Every {days} days" },
  "subscriptions.next": "Next payment",
  "subscriptions.last": "Last delivery",
  "subscriptions.renewals": "Renewals",
  "subscriptions.cancel": "Cancel subscription",
  "subscriptions.cancelTitle": "Cancel this subscription?",
  "subscriptions.cancelText": "No further payment is taken, and the customer gets an email.",
  "subscriptions.cancelled": "Subscription cancelled",
  "email.subscription_renewal_notice": "Next delivery",
  "email.subscription_last_delivery": "Last delivery",
  "email.subscription_payment_failed": "Payment failed",
  "email.subscription_paused": "Subscription paused",
  "email.subscription_postponed": "Delivery postponed",
  "email.subscription_cancelled": "Subscription cancelled",
  "email.subscription_unavailable": "Product withdrawn",
  "emailValue.renewal_on": "Date of the next payment",
  "emailValue.amount_text": "Amount charged",
  "setting.discountPercent": "Discount (%)",
  "setting.noticeDays": "Days between the notice and the charge",
  "setting.postponeDays": "Days a delivery waits when out of stock",
  "setting.retryAttempts": "Payment attempts",
  "setting.retryDays": "Days over which payment is tried again",
  "setting.mandateVersion": "Version of the agreement text",
  "setting.linkDays": "Subscription (days)",
  "emailGroup.subscriptions": "Subscriptions",
  "productSubscription.subscribers": "Subscriptions",
  "off.title": "Turn subscriptions off?",
  "off.text":
    "Nobody is charged and nothing is renewed while they are off. They go on once they are back.",
};

/** What the shop shows, in English. */
export const shop = {
  "subscription.next": "Next payment on {date}: {amount}",
  "subscription.last":
    "This is the last delivery: we no longer offer this subscription at this interval.",
  "subscription.keep": "Choose another interval to keep it.",
  "subscription.every": "Every",
  "subscription.days": { by: "days", one: "day", other: "{days} days" },
  "subscription.skip": "Skip the next delivery",
  "subscription.pause": "Pause",
  "subscription.resume": "Resume",
  "subscription.cancel": "Cancel my subscription",
  "subscription.cancelConfirm": "Yes, cancel it",
  "subscription.ACTIVE": "Active",
  "subscription.PAUSED": "Paused",
  "subscription.CANCELLED": "Cancelled",
  "subscription.pay": "Pay now",
  "subscription.paid": "Payment received. Thank you.",
  "subscription.manage": "Change my card, address or quantity",
  "subscription.invalid": "This link has expired. Sign in to manage your subscription.",
  "subscription.address": "Deliver to",
  "subscription.card": "Pay with",
  "subscription.saved": "Your subscription is up to date.",
  "subscribe.once": "One-time purchase",
  "subscribe.title": "Subscribe",
  "subscribe.save": "Subscribe and save {percent}%",
  "subscribe.every": { by: "days", one: "Every day", other: "Every {days} days" },
  "subscribe.info": {
    by: "days",
    one: "{price}, charged every day. Skip, pause or cancel online at any time.",
    other: "{price}, charged every {days} days. Skip, pause or cancel online at any time.",
  },
  "subscribe.signIn": "Sign in to subscribe",
  "subscription.each": {
    by: "days",
    one: "Subscription, every day",
    other: "Subscription, every {days} days",
  },
  "subscribe.agreement": {
    by: "days",
    one: "I authorise {store} to charge this card {amount} every day, until I cancel online. The next charge is on {date}.",
    other:
      "I authorise {store} to charge this card {amount} every {days} days, until I cancel online. The next charge is on {date}.",
  },
  "subscribe.agreementNeeded": "Agree to the automatic payments to subscribe.",
  "subscription.title": "Your subscriptions",
  "subscription.none": "No subscriptions.",
};

/** What the operators are alerted about, in English. */
export const alerts = {
  "renewalPostponed.title": "A subscription renewal was postponed",
  "renewalPostponed.text": "{id} to {date}: {error}",
};

/** The emails, before an operator changes them, in English. */
export const emails = {
  subscription_renewal_notice: {
    subject: "Your next delivery on {renewal_on}",
    text: [
      "Hello {first_name},",
      "On {renewal_on}, we will charge {amount_text} to your saved card and send the items below.",
      "Until then, you can skip this delivery, change your subscription or cancel it.",
    ],
    action: "Manage my subscription",
  },
  subscription_last_delivery: {
    subject: "Your last delivery on {renewal_on}",
    text: [
      "Hello {first_name},",
      "On {renewal_on}, we will charge {amount_text} to your saved card and send the items below.",
      "This is the last delivery of your subscription, because we no longer offer it at this interval. It then ends by itself, and nothing more is charged.",
      "Until then, you can cancel it, or keep it by choosing another interval if the product still has one.",
    ],
    action: "Manage my subscription",
  },
  subscription_payment_failed: {
    subject: "Your payment did not go through",
    text: [
      "Hello {first_name},",
      "We could not charge {amount_text} for your subscription. Confirm the payment or use another card; we will try again in a few days.",
    ],
    action: "Pay or change my card",
  },
  subscription_paused: {
    subject: "Your subscription is paused",
    text: [
      "Hello {first_name},",
      "We could not charge your card after several attempts, so your subscription is paused. Nothing is charged or sent until you resume it.",
    ],
    action: "Resume my subscription",
  },
  subscription_postponed: {
    subject: "Your next delivery is postponed",
    text: [
      "Hello {first_name},",
      "We cannot send your next delivery for now, so nothing was charged. We will try again on {renewal_on}.",
    ],
    action: "Manage my subscription",
  },
  subscription_cancelled: {
    subject: "Your subscription is cancelled",
    text: [
      "Hello {first_name},",
      "Your subscription is cancelled. No further payment will be taken.",
    ],
    action: "See my subscription",
  },
  subscription_unavailable: {
    subject: "Your subscription has ended",
    text: [
      "Hello {first_name},",
      "We no longer sell the product below, so your subscription to it has ended. Nothing more is charged.",
    ],
    action: "See my subscription",
  },
};

/** What the store adds to its own pages, once the module is on, in English. */
export const pages = {
  terms: `## Subscriptions

This section applies to the products sold by subscription.

- **Order.** You choose how often a product is delivered, among the intervals on its page. Before you pay, you see the price, the interval and the total of the next deliveries, and you agree to the automatic payments.
- **Payment.** The first delivery is paid with your order. Each of the next ones is charged to your saved card on its date. We email you the amount and the date at least {{subscriptions.noticeDays}} days before. A higher amount is never charged before we have told you.
- **Changes.** In your [account](/account), or with the link in our emails, you can skip a delivery or cancel. In your account, you can also pause the subscription, or change its interval, quantity, address or card.
- **Duration.** A subscription has no minimum period. You can cancel it online at any time, free of charge: nothing is charged after that.
- **Payment refused.** We try {{subscriptions.retryAttempts}} times in {{subscriptions.retryDays}} days, then the subscription is paused. Nothing is sent without payment.
- **Product unavailable.** The delivery is postponed by {{subscriptions.postponeDays}} days, and nothing is charged meanwhile.
- **End of an offer.** When we stop offering a product by subscription, or at your interval, you receive one more delivery, then your subscription ends by itself. We tell you by email. You can keep it by choosing another interval, if the product still has one.
- **Withdrawal.** The right of withdrawal applies to your subscription and to the products you receive, as explained above.`,
};
