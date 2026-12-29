# Analytics and advertising

| Tool | Without a choice | With analytics consent | With marketing consent |
|---|---|---|---|
| Umami: visits, funnel, revenue | Yes, without any cookie | Yes | Yes |
| Umami: session replay | No | Yes | No |
| Meta Pixel and Conversions API | No | No | Yes |
| Google Ads: conversions and remarketing | No | No | Yes |
| Your own tool | Only if it stores nothing and follows nobody | As it declares | As it declares |

Each tool is a [module](modules.md): an owner turns it on in the admin, under **Configuration**, **Modules and themes**. Visitors are asked only for the consent these tools need, and see no banner when they need none.

## Umami

Moduler connects to an Umami that you have: [Umami Cloud](https://umami.is), or a server that you [install yourself](https://umami.is/docs/install). It neither installs nor updates it, and the backups of the store do not hold its data.

1. In Umami, add the website.
2. In the store, `./moduler add -m analytics-umami`, or install it [from the admin](operations.md#modules-from-the-admin).
3. Set up the module **Umami** in the admin, with the address of its script, such as `https://stats.example.com/script.js`, and the id of the website.
4. Create a funnel report with the events `product_view`, `add_to_cart`, `checkout_start` and `purchase`. Filter it by `utm_source` to compare campaigns.

The revenue and attribution reports read the value of `purchase`. No event holds an order number or personal data.

**Replays.** Turn the session replays on in the module, then turn replays on in the website's settings in Umami, with the strict masking level and the sample rate you want. Umami decides on the masking: check it there before the first visit is recorded.

**Umami elsewhere.** When the data goes to another address than the script, the module has a field for it.

## Meta

1. Set up the module **Meta** with the id of your pixel and an access token of the Conversions API.
2. Check the events in Meta's test tool: put its test code in the module, and remove it afterwards. The browser and the server send the same `event_id`, so Meta counts each event once.
3. Meta retires each version of its API after about two years. An update of the module brings the new one; a field of the module sets it by hand.

Never add health or skin data to an event. Events accept only the properties listed in `@moduler/config`.

## Google Ads

1. In Google Ads, create a conversion for purchases, with the Google tag and a value that changes with each order.
2. Set up the module **Google Ads** with the two parts of the `send_to` value that Google gives, `AW-123456789/label`: the id of the tag, then the label of the purchase.

The tag loads only after marketing consent, and tells Google that consent (basic Consent Mode). Product views, carts and purchases also feed remarketing, with the id of the product in the store as the item id: use the same id in your product feed.

## Another tool

[Modules](modules.md#write-a-module) explains how to add a tool in the browser, on the server or both.

Without any code, **Configuration**, **Outgoing webhooks** sends chosen events to any HTTPS address. The purpose `MARKETING` limits them to people who agreed. When no other tool asks for that consent, tick **Marketing** in the admin, under **Store settings**, **Consent**, or nobody can give it. The `x-moduler-signature` header is `t=<timestamp>,v1=<HMAC-SHA256 of "<timestamp>.<body>">`: verify it, and drop an `event_id` you already have. List each recipient in the store's privacy policy.

## After each change of theme or app

`npx @moduler/store-testkit` buys a product and checks that the store records its steps for a visitor who agrees, and nothing for one who refuses. Run it on staging too, with `STORE_URL=https://<staging address>` and the [sample products](open-a-store.md#1-run-the-store) in that store, then look at your analytics tools: the tests have no access to them.
