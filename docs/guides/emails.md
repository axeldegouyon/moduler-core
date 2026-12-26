# Emails and campaigns

| Emails | Written in | Sent by |
|---|---|---|
| What customers wait for: orders, sign-in, privacy, subscriptions; and the alerts of operators | The admin, **Emails** | `STORE_EMAIL_ADAPTER_KEY`: `smtp`, or `none` |
| Campaigns: abandoned carts, review requests, offers | The marketing tool | `STORE_MARKETING_ADAPTER_KEY`: `dittofeed`, or `none` |

The two variables are in `.env` and are independent. Another service needs an [integration](integrations.md).

## Change the words

In the admin, open **Store operations**, **Emails**. Owners and managers can change the subject, the text and the button of each email, in each language of the store.

- An email you did not change keeps the text of Moduler, and gets its corrections with the updates.
- The buttons under the text insert a value, such as the order number. Those with `*` must stay in the text.
- A value can be missing, such as the first name of a guest. The paragraph or the line that uses it is then left out. A subject cannot use such a value.
- The preview shows sample values. **Send me a test** sends the same to your own address, without saving.
- **Back to the default text** forgets your version of this language.
- The parcels, the products, the withdrawal link and the address of the company are added by themselves.

A developer can also change the default texts in the code, for example for a language that Moduler does not have. In `apps/backend/src/emails.ts`, what you leave out keeps its default:

```ts
export const emails: EmailOptions = {
  layout: emailLayout(),
  copies: { it: { order_placed: orderPlaced } },
};
```

`orderPlaced` has the shape of the texts in `packages/languages/src/languages/en/emails.ts`. The values of each email are in `packages/config/src/emails.ts`.

## Change the design

The design comes from the theme, in `themes/linen/email/`. `apps/backend/src/emails.ts` gives it the logo and the colours of the store:

```ts
layout: emailLayout({
  logo: { src: "/images/logo.png", width: 160, height: 40 },
  colors: { accent: "#1d5a49" },
}),
```

Use a PNG or a JPEG for the logo: many mailboxes do not show SVG or WebP. [Themes](themes.md#emails) explains how to write another design.

## SMTP

Every email provider gives an SMTP account: Amazon SES, Brevo, Mailgun, Postmark, Resend and the others.

```sh
STORE_EMAIL_ADAPTER_KEY=smtp
STORE_EMAIL_SMTP_HOST=smtp.example.com
STORE_EMAIL_SMTP_PORT=587
STORE_EMAIL_SMTP_USER=store
SMTP_PASSWORD=…
STORE_EMAIL_FROM_ADDRESS=orders@example.com
```

- Publish the SPF, DKIM and DMARC records your provider gives for your domain.
- The connection must be encrypted. Port 465 needs `STORE_EMAIL_SMTP_IMPLICIT_TLS=true`. For a test mailbox on your computer, set `STORE_EMAIL_SMTP_ALLOW_PLAIN_TEXT=true`.
- The invoice is attached to the order confirmation, and the credit note to the refund email.
- An order email that is refused is tried again for a day. The others are not: the person asks again.

## See the emails during development

With `STORE_EMAIL_ADAPTER_KEY=sandbox`, no email leaves. Each one is a page in `apps/backend/.sandbox/emails`, with its attachments: open it in a browser.

## Dittofeed

Dittofeed sends the campaigns. You write them in its editor.

1. Start it: add `marketing` to `COMPOSE_PROFILES` in `.env`, then `docker compose up -d`.
2. Open `https://<MARKETING_ADDRESS>` and sign in with `DITTOFEED_PASSWORD`.
3. In its settings, connect an email provider in the EU, such as Amazon SES or Resend, and set the default sender. Publish the SPF, DKIM and DMARC records it gives for your domain.
4. Copy the write key to `DITTOFEED_WRITE_KEY`, with its `Basic ` at the start, and create an admin key for `DITTOFEED_ADMIN_KEY`.
5. Fill in the settings. The workspace id is in Dittofeed's settings, and the group id is a new identifier that `uuidgen` makes:

```sh
STORE_MARKETING_ADAPTER_KEY=dittofeed
STORE_MARKETING_DITTOFEED_URL=http://dittofeed:3000
STORE_MARKETING_DITTOFEED_WORKSPACE_ID=…
STORE_MARKETING_DITTOFEED_MARKETING_GROUP_ID=…
```

6. Start the store again, then create the campaigns:

```sh
docker compose up -d
docker compose exec backend medusa exec ./src/scripts/campaigns.js
```

In development, the command is `npm run campaigns`.

Each campaign is a template and a journey named `moduler.<name>`: `cart_abandoned`, `browse_abandoned`, `how_to_use`, `review_request`, `cross_sell` and `customer_inactive`. The command never changes one that exists, so run it again after an upgrade to add the new ones.

- In a template, put a value that may be missing inside `{% if %}`. Dittofeed does not send an email that uses a missing value.
- Text that a visitor typed must go through the `escape` filter.
- A profile uses the store's default language until Dittofeed has computed it, about a minute after the first event.

Review the campaigns, then start each journey in Dittofeed. They go only to people in the marketing group, that is, who agreed. Each email carries an unsubscribe link and the one-click header, and the store reads the refusals every hour.

## Rules

- The withdrawal link is in every email about an order: EU law requires it. A design of your own must show `legalLinks`.
- Keep marketing content out of the emails about orders and accounts: they are sent whether or not the person agreed to it.
- The delays of the campaigns are in the admin, under **Store settings**, **Reminders and follow-up emails**. For a code in the third cart email and in the last inactivity email, create a promotion and give its code there: each person gets their own single-use copy.

To use another service, see [Connect another service](integrations.md).
