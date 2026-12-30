# Emails and campaigns

| Emails | Written in | Sent by |
|---|---|---|
| What customers wait for: orders, sign-in, privacy, subscriptions; and the alerts of operators | The admin, **Content**, **Emails** | The store, [by one of three ways](#send-the-emails) |
| Campaigns: abandoned carts, review requests, offers | The marketing tool | The module **Dittofeed** |

An owner sets both up in the admin, under **Configuration**, **Modules and themes**. They are independent.

## Change the words

In the admin, open **Content**, **Emails**. Owners and managers can change the subject, the text and the button of each email, in each language of the store.

- An email you did not change keeps the text of Moduler, and gets its corrections with the updates.
- The buttons under the text insert a value, such as the order number. Those with `*` must stay in the text.
- A value can be missing, such as the first name of a guest. The paragraph or the line that uses it is then left out. A subject cannot use such a value.
- The preview shows sample values. **Send me a test** sends the same to your own address, without saving.
- **Back to the default text** forgets your version of this language.
- The parcels, the products, the withdrawal link and the address of the company are added by themselves.

## Change the design

The design comes from the theme, in `local/themes/linen/email/`. Give it the logo and the colours of the store in its `index.ts`:

```ts
const standard = standardEmail({
  logo: { src: "/images/logo.png", width: 160, height: 40 },
  colors: { accent: "#1d5a49" },
});
```

Use a PNG or a JPEG for the logo: many mailboxes do not show SVG or WebP. [Themes](themes.md#emails) explains how to write another design.

## Send the emails

Every store has the three ways, without any module to install. One is used at a time.

| Way | For |
|---|---|
| **SMTP** | An email provider: Amazon SES, Brevo, Mailgun, Postmark, Resend and the others. We recommend it: it has servers that the mailboxes already trust |
| **This server** | The store delivers each email to the mail server of its recipient, without a provider |
| **Development: files** | Nothing leaves: [the emails are files](#see-the-emails-during-development) |

The emails come from the support email, or from the address you choose in **Store settings**, **Emails**.

### SMTP

Set it up with the server, the port, the user and the password that your provider gives.

- Publish the SPF, DKIM and DMARC records your provider gives for your domain.
- The connection must be encrypted. Port 465 is encrypted from the start. A test mailbox on your computer can go without encryption.

### This server

It costs nothing, but a new server is unknown to the mailboxes, and some put its first emails in the spam. Many hosts also close the port 25: ask yours to open it.

1. Give the name of the server on the internet, such as `shop.example.com`.
2. The page shows the records to add to your DNS: SPF, DKIM and DMARC. The store makes the DKIM key by itself.
3. At the host of the server, set the reverse DNS of its address to the same name.
4. Send yourself a test from **Content**, **Emails**, and look where it arrives.

An email is encrypted on its way when the server of the recipient can, but the store cannot check who this server is, as between most mail servers. With SMTP, the store checks the provider.

### In both cases

- The invoice is attached to the order confirmation, and the credit note to the refund email.
- An order email that is refused is tried again for a day. The others are not: the person asks again.

## See the emails during development

Turn on **Development: files**: no email leaves. Each one is a page in `apps/core/.sandbox/emails`, with its attachments: open it in a browser. The backend warns when a store in production uses it.

## Dittofeed

Dittofeed sends the campaigns. You write them in its editor. Moduler connects to a Dittofeed that you have: its cloud, or a server that you [install yourself](https://docs.dittofeed.com/deployment/self-hosted). It neither installs nor updates it, and the backups of the store do not hold its data: save its databases yourself.

1. Give your server an address with HTTPS, and set it as `DASHBOARD_URL` in Dittofeed: without it, the unsubscribe links lead elsewhere.
2. Check the unsubscribe button that mailboxes show next to the sender. It sends a `POST` with a form to `/dashboard/public/subscription-management`, which Dittofeed 0.23 refuses. In your proxy, turn it into a `GET` of the same address, without its `Content-Type`.
3. In its settings, connect an email provider in the EU, such as Amazon SES or Resend, and set the default sender. Publish the SPF, DKIM and DMARC records it gives for your domain.
4. In the store, `./moduler add -m marketing-dittofeed`, then set up the module **Dittofeed** in the admin:

| Field | Value |
|---|---|
| Address | The one of your Dittofeed, such as `https://marketing.example.com`. The backend of the store must reach it |
| Workspace, write key, admin key | In the settings of Dittofeed. The write key keeps its `Basic ` at the start; create the admin key |
| Marketing group | A new identifier, that `uuidgen` makes |

5. Choose **Create the campaigns**.

Each campaign is a template and a journey named `moduler.<name>`: `cart_abandoned`, `browse_abandoned`, `how_to_use`, `review_request`, `cross_sell` and `customer_inactive`. The button never changes one that exists, so use it again after an update to add the new ones.

- In a template, put a value that may be missing inside `{% if %}`. Dittofeed does not send an email that uses a missing value.
- Text that a visitor typed must go through the `escape` filter.
- A profile uses the store's default language until Dittofeed has computed it, about a minute after the first event.

Review the campaigns, then start each journey in Dittofeed. They go only to people in the marketing group, that is, who agreed. Each email carries an unsubscribe link and the one-click header, and the store reads the refusals every hour.

## Rules

- The withdrawal link is in every email about an order: EU law requires it. A design of your own must show `legalLinks`.
- Keep marketing content out of the emails about orders and accounts: they are sent whether or not the person agreed to it.
- The delays of the campaigns are in the admin, under **Store settings**, **Reminders and follow-up emails**. For a code in the third cart email and in the last inactivity email, create a promotion and give its name in the settings of the module **Promotions**: each person gets their own single-use code.

To use another service, see [Modules](modules.md#write-a-module).
