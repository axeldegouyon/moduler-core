/** What the admin shows, in English. */
export const admin = {
  "code.affiliate": "Affiliate",
  "code.weekly": "Every week",
  "code.monthly": "Every month",
  "menu.affiliates": "Affiliates",

  "affiliates.intro": "A commission is approved once the return window of its order is over.",
  "affiliates.add": "Add an affiliate",
  "affiliates.added": "Affiliate added",
  "affiliates.saved": "Affiliate saved",
  "affiliates.none": "No affiliates yet.",
  "affiliates.affiliate": "Affiliate",
  "affiliates.handle": "Handle",
  "affiliates.handleHint": "Used in the link: lower-case letters, digits and hyphens.",
  "affiliates.percent": "Commission (%)",
  "affiliates.percentHint": "Applies to future orders. Empty: the store’s default rate.",
  "affiliates.codes": "Codes",
  "affiliates.codesHint": "Codes of existing promotions, separated by commas.",
  "affiliates.rate": "Rate",
  "affiliates.owed": "Owed",
  "affiliates.paidBy": "Paid by",
  "affiliates.notChosen": "Not chosen yet",
  "affiliates.people": "People and codes",

  "commissions.title": "Commissions",
  "commissions.month": "Month",
  "commissions.mark": { by: "count", one: "Mark {count} as paid", other: "Mark {count} as paid" },
  "commissions.markTitle": "Record a payment made outside the store",
  "commissions.markText": "The affiliate sees these commissions as paid.",
  "commissions.paymentRef": "Reference of the payment",
  "commissions.marked": "Commissions marked as paid",
  "commissions.none": "No commissions here.",
  "commissions.choose": "Choose the commission of {name}",
  "commissions.refund": "Refund",
  "commissions.base": "Base",
  "commissions.commission": "Commission",

  "payouts.title": "Payouts",
  "payouts.prepare": "Prepare payouts now",
  "payouts.prepared": "Payouts prepared from what is owed",
  "payouts.approve": "Approve and send",
  "payouts.approved": "Payouts approved and sent",
  "payouts.none": "No payouts yet.",
  "payouts.choose": "Choose the payout of {name}",
  "payouts.provider": "Provider",
  "payouts.details": "Details",
  "email.affiliate_sign_in": "Sign-in link of an affiliate",
  "email.affiliate_payout_method_missing": "Payment method to choose",
  "email.affiliate_payout_method_changed": "Payment method changed",
  "emailValue.provider": "Payment service",
  "setting.defaultCommissionRate": "Default commission (0.1 is 10%)",
  "setting.attributionWindowDays": "Days a link counts after a visit",
  "setting.payoutSchedule": "Payouts",
  "setting.payoutMinimum": "Smallest payout",
  "setting.payoutAutomatic": "Send payouts without approval",
  "setting.payoutProviders": "Payouts sent by (none: you pay by hand)",
  "setting.sessionDays": "Days an affiliate stays signed in",
  "off.title": "Turn affiliates off?",
  "off.text": "Links and codes stop earning commissions. Those already earned are still paid.",
  "emailGroup.affiliates": "Affiliates",
};

/** What the shop shows, in English. */
export const shop = {
  "affiliate.welcome": "{name} recommends us",
  "affiliate.code": "Use the code {code} for your order",
  "affiliate.apply": "Apply the code",
  "affiliate.applied": "The code {code} applies to your cart",
  "affiliate.shop": "See the products",
  "affiliate.signIn": "Affiliate sign-in",
  "affiliate.link": "Your link",
  "affiliate.codes": "Your codes",
  "affiliate.rate": "Your commission: {rate}%",
  "affiliate.totals": "Your commissions",
  "affiliate.payouts": "Your payouts",
  "affiliate.nothing": "Nothing yet.",
  "affiliate.PENDING": "Waiting for the end of the return period",
  "affiliate.APPROVED": "Approved",
  "affiliate.PAID": "Paid",
  "affiliate.VOIDED": "Cancelled",
  "affiliate.SENT": "On its way",
  "affiliate.FAILED": "Failed",
  "affiliate.method": "How you are paid",
  "affiliate.methodReady": "Paid with {provider}",
  "affiliate.methodMissing": "Choose how you want to be paid.",
  "affiliate.payoutEmail": "Your email at {provider}",
  "affiliate.useMethod": "Pay me with {provider}",
  "affiliate.signInAgain": "For your security, sign in again to change how you are paid.",
  "affiliate.footer": "Affiliates",
};

/** What the operators are alerted about, in English. */
export const alerts = {
  "payoutsToApprove.title": "Affiliate payouts are waiting for your approval",
  "payoutsToApprove.text": "Ready in Affiliates: {count}",
  "payoutFailed.title": "An affiliate payout failed",
  "payoutFailed.text": "{id}: {reason}. Its commissions will be in the next run",
  "affiliateErasure.title": "An affiliate asked to be erased",
  "affiliateErasure.text": "Pay the balance, then close and anonymize the affiliate",
};

/** The emails, before an operator changes them, in English. */
export const emails = {
  affiliate_sign_in: {
    subject: "Your sign-in link to the partner area",
    text: [
      "Open this link to see your commissions at {store_name}. It works once, for {valid_minutes} minutes.",
      "If you did not ask for it, ignore this email.",
    ],
    action: "Sign in",
  },
  affiliate_payout_method_missing: {
    subject: "Tell us how to pay your commissions",
    text: [
      "Hello {first_name},",
      "You have commissions to receive, but we do not know where to send them. Choose how you want to be paid; your balance is kept until then.",
    ],
    action: "Choose how I am paid",
  },
  affiliate_payout_method_changed: {
    subject: "The way you are paid has changed",
    text: [
      "Hello {first_name},",
      "Your commissions are now paid through {provider}. If you did not make this change, write to {support_email} immediately.",
    ],
  },
};

/** What the store adds to its own pages, once the module is on, in English. */
export const pages = {
  cookies: `- **Affiliates**: the affiliate who sent you (\`moduler_ref\`, {{affiliates.attributionWindowDays}} days). An affiliate who signs in also gets the cookie of their session (\`moduler_affiliate\`, {{affiliates.sessionDays}} days), which needs no consent.`,
};
