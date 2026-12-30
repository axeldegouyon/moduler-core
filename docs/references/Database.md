# Moduler – Database

One PostgreSQL database for each store.

| Schema | Content | Written by |
|---|---|---|
| `public` | The tables below | The core. `packages/core/src/migrations/` creates them |
| `module_<name>`, such as `module_product_physical` | The tables of one module, if it has some | The module, in its `install.ts`. Removing its data deletes the schema |
| `pgboss` | The jobs that wait, and the schedule | pg-boss, the library of the queue |

`schema_migration` and `schema_migration_lock` say which changes of the schema were made.

Only the owner of a table writes in it. A module may read the tables of the core, and link its own to them. The core never reads the tables of a module, and no module reads those of another: they [ask each other](../guides/write-a-feature.md#four-rules).

## Entities of the core

![Data model](../images/logical-data-model.png)

### Catalog

| Entity | Content |
|---|---|
| `product` | A product: its kind, which is the name of the module that sells it, whether it is published, its VAT class, how many were sold lately |
| `product_text` | Its name, its description, its address and what search engines show, in one language |
| `product_media` | One of its pictures, with its place |
| `product_option`, `product_option_value` | What a customer chooses, such as the size, and the values |
| `variant` | What is sold: a SKU, a name |
| `variant_option_value` | The value that a variant has for an option |
| `variant_component` | What a bundle holds: another variant and its quantity |
| `category`, `category_text` | A category, under another one or not, and its texts in one language |
| `product_category` | A product in a category |
| `manufacturer` | Who makes products, and who answers for them in the EU |
| `product_safety` | The safety information of one product |
| `approved_claim` | A claim about a product, in one language; shown to customers once approved |

### Prices

| Entity | Content |
|---|---|
| `variant_price` | The price of a variant in one currency, from a quantity on, as someone typed it |
| `price_list`, `price_list_price` | A sale, with its dates and its prices |
| `price_change` | A price that a variant had; gives the lowest price of the 30 days before a sale |
| `price_rule` | How the store made its prices from a moment on: the currencies it converts, the countries, the rounding. It gives the lowest price of a converted price too |

### Customers and carts

| Entity | Content |
|---|---|
| `customer` | Someone who bought, or has an account |
| `customer_address` | One of their addresses |
| `cart`, `cart_line` | What someone is buying, with the code that they typed, and what they chose for each module, such as an interval. It stays with the order that it became |
| `payment_customer` | The id of a customer at a payment provider that keeps their cards |

### Orders and payments

| Entity | Content |
|---|---|
| `order` | An order, with its totals |
| `order_address` | Where it goes, or who pays |
| `order_line` | What was bought, as it was that day: name, price, VAT, discount |
| `order_shipping` | How it is shipped, with its price and the dates that were announced |
| `order_discount` | A discount that it got, with the module that gave it |
| `fulfilment`, `fulfilment_event` | The part of an order of one kind of product: where it is, and the stages that it reached |
| `payment` | A payment, from its opening to its refund |
| `refund` | Money to give back, and whether it was |
| `payment_dispute` | A payment contested at its provider |
| `order_change`, `order_change_line` | A cancellation or a return. The edit of an order, an exchange and a claim will use it too |
| `withdrawal_statement`, `withdrawal_statement_line` | A customer's withdrawal from an order, with the lines and the quantities |

### Invoices

| Entity | Content |
|---|---|
| `invoice_series` | The last number given, per type of document and year |
| `invoice` | An invoice or a credit note, with everything it says |
| `invoice_vat_line` | Its amounts at one VAT rate |

### Events, consent, privacy

| Entity | Content |
|---|---|
| `event_outbox` | Something that happened in the store, to tell to other tools |
| `event_delivery` | The delivery of one event to one tool |
| `browsing_event` | A step of a visitor in the shop; one partition for each day |
| `webhook_endpoint` | An outgoing webhook destination |
| `inbound_webhook` | A message of a provider or a supplier, processed once; without its content |
| `consent_record` | A consent choice for one purpose |
| `privacy_request` | A request to export or erase personal data |

### Pages, texts and pictures

| Entity | Content |
|---|---|
| `page`, `page_text` | A page written in the admin, and its content in one language |
| `page_media` | A picture that the page shows |
| `media_file`, `media_text` | A picture of a product or of the library, and what it shows in one language. The file is in the file storage |
| `shop_text`, `shop_picture` | A text or a picture of the theme that an operator changed |
| `path_record` | An address that a product, a category or a page had, and that leads to its new one |

### Emails and search

| Entity | Content |
|---|---|
| `email_text` | The words of an email in one language, when an operator changed them |
| `email_log` | An email to send, or that was sent |
| `search_entry` | The words by which the admin finds an order, a customer or a product. Triggers write it |

### Operators and logs

| Entity | Content |
|---|---|
| `operator` | Someone who uses the admin, or who was invited, with their role |
| `operator_credential`, `operator_two_factor`, `operator_session`, `operator_verification` | Their password, their second factor, their sessions, the links that were sent to them. better-auth reads and writes these |
| `operator_notice` | An alert of the admin |
| `audit_log` | A change made in the admin, or one that was refused |
| `auth_log` | A sign-in, or an attempt that failed |
| `sign_in_throttle` | The recent failures of an address or an email, which make the next attempts wait |

### Settings

| Entity | Content |
|---|---|
| `store_setting` | The value of one setting of the store. There is a row for each one, even at its default. The row `setup` has the regions, the languages and the theme |
| `store_module` | What the operators said about a module: whether it is on, its settings, its encrypted keys. Its installation adds the row, turned off; it stays after a removal, unless the data is deleted too |

## Entities of the modules

A store only has those of the modules that it installed.

| Module | Entity | Content |
|---|---|---|
| `product-physical` | `variant_weight` | What a variant weighs |
| | `stock_location`, `stock_level` | A place that ships, the store or a supplier. How many of a variant are there, and how many are promised to orders |
| | `stock_reservation` | What an order line keeps there until it leaves |
| | `supplier` | Who ships, with its module, its account and its encrypted keys; one is active. The store itself is one, when it ships its orders |
| | `supplier_product` | A variant as offered by one supplier, with its cost |
| | `shipping_method`, `shipping_rate` | A way to ship, and its price for one country and weight range. The ones of a supplier are copied every day |
| | `supplier_order`, `supplier_order_line` | The part of an order that a supplier ships, written with the order. It says where the hand-off is, and what each product cost then; a bundle has one line per component |
| | `shipment` | A parcel, with its tracking number |
| | `return`, `return_line` | What comes back, and what was received |
| `subscriptions` | `subscription_offer` | The intervals at which a product is sold |
| | `subscription` | A variant that a customer receives and pays for at a regular interval |
| | `subscription_renewal` | One renewal, with its charge and its order |
| `promotions` | `promotion`, `promotion_target` | A discount: its value, its dates, its limits, and the products or the categories that it is limited to |
| | `promotion_code` | A code that gives it: for everybody, or for one person |
| `reviews` | `review`, `review_photo` | A customer's review of one order line, and its photos |
| `affiliates` | `affiliate`, `affiliate_code` | Someone who earns commissions, and the codes that name them |
| | `commission_entry` | A commission owed for an order, or its reversal when a refund comes after payment |
| | `affiliate_payout` | A payment made to an affiliate, covering one or more commissions |
| `reporting` | `ad_spend_day` | The advertising spend of one channel for a day |
| | `day_note` | The explanation of a day's result |

## Personal Data

The periods are the defaults of the settings; each store can change them in the admin. The nightly job deletes what is past its period. For the tables of a module, the core asks this module, for the exports and the erasures too.

| Data | Where | Why we keep it | Deleted when | Deleted by |
|---|---|---|---|---|
| Name, email, phone, language and addresses of a customer | `customer`, `customer_address` | Their account and their orders | When they leave or ask for it; a guest goes with their last order | Customer, operator, erasure |
| Email, addresses, browser and content of a cart | `cart`, `cart_line` | The checkout, and a reminder when they agreed | 90 days after its last change; with the order when it became one | Nightly job, erasure |
| Name, email and address of the buyer, what they bought | `order`, `order_address`, `order_line` | Fulfilling the order, legal guarantee, accounting | With the order, after its legal retention. An erasure removes the visitor's id and the browser | Nightly job when the store turns it on |
| Payment: amount, id and card at the provider | `payment`, `payment_customer`, `refund` | Taking and refunding the money | With the order; 90 days when it was not paid | Nightly job; an erasure removes the cards at the provider |
| Message of the customer about a return or a cancellation | `order_change` | Handling it | With the order | Nightly job when the store turns it on |
| Customer's name and confirmation email | `withdrawal_statement` | Legal proof of the withdrawal | With the order | Nightly job when the store turns it on |
| Name, address and email of the buyer | `invoice` | Accounting record that the law requires | With the order; an erasure keeps it | Nightly job when the store turns it on |
| Dispute, linked to the customer through the order | `payment_dispute` | Answering the bank, holding the commission | With the order | Nightly job when the store turns it on |
| Order progress, tracking number, and a hold reason or an error that may quote customer data | `fulfilment_event`, `supplier_order`, `shipment` | Fulfilling and tracking the order | With the order | Nightly job when the store turns it on |
| Subscription, address, id of the card at its provider and mandate | `subscription`, `subscription_renewal` | Renewing the order and proving the mandate | 10 years after it was cancelled; an erasure cancels it | Nightly job when the store turns it on |
| Affiliate's handle, display name, email and payout account | `affiliate` | Identifying, contacting and paying the affiliate | 3 years after the last commission paid; the row stays, anonymized, because `commission_entry` refers to it | Operator |
| Affiliate's commissions and payouts | `commission_entry`, `affiliate_payout` | Accounting records | After 10 years, with the accounting records | Operator |
| Email of the person a code is for | `promotion_code` | Issuing the code | 90 days after its end | Nightly job, erasure |
| Address of an email and what it says | `email_log` | Sending it, showing the operator what was sent | What it says once it left, the rest after 30 days | The core, nightly job, erasure |
| Pseudonymous visitor id, customer id, browser and event properties | `event_outbox`, `browsing_event` | Delivering the events, reminders | After 30 days | Nightly job, erasure |
| Pseudonymous visitor id, customer id and consent choices | `consent_record` | Proof of consent | After 5 years; an erasure removes the customer id | Nightly job |
| Hash of the requester's email | `privacy_request` | Proof of compliance | After 3 years | Nightly job |
| Reviewer's display name, title, text and photos | `review`, `review_photo` | Publishing the review, with publish consent | On request, or with the order | Operator, erasure |
| Names, emails and phones, as words to search | `search_entry` | Finding an order or a customer in the admin | With the order or the customer | Triggers |
| Manufacturer's and responsible person's name and address, when they are individuals | `manufacturer` | Showing the product's safety information | When no product needs it | Operator |
| Support email, and name and address of the company | `store_setting` | Showing the legal notice and contacting the store | When the operator replaces them | Operator |
| Account at a supplier or at another service | `supplier`, `store_module` | Sending the orders, using the service | When the operator replaces it, or removes the data of the module | Operator |
| Name, email, phone and role of an operator | `operator` | Giving access to the admin | With the account | Owner |
| Author of a change, with their email; names of the fields | `audit_log` | Knowing who changed what | After 1 year (`retention.auditLogDays`) | Nightly job |
| Email typed, address and browser of a sign-in | `auth_log` | Finding an intrusion | After 6 months (`retention.authLogDays`) | Nightly job; erasure for a customer or an affiliate |
| Keyed hash of an address or an email | `sign_in_throttle` | Slowing down those who guess | After 1 day | Nightly job |
| Id of the staff member who made a change | The columns `created_by`, `updated_by`, `approved_by`, `verified_by`, `moderated_by`, `recorded_by`, `issued_by`, `closed_by`, `cancelled_by`, `uploaded_by` | Knowing who made it | - | - |
| Cause of a day's result, free text that may name a person | `day_note` | Explaining a day's result | - | - |

An erasure also anonymizes the customer, deletes their open carts, ends their subscriptions, removes their saved cards at the providers and deletes their profile in the marketing tool. Orders stay, with their invoices.

With `retention.orders.automatic`, the nightly job deletes the orders that have not changed for `retention.orders.years`, 10 by default, with everything that belongs to them, and the guest customer when nothing else refers to them. It is off by default. No job deletes commissions, payouts or affiliates: that is up to the operator.

**Never stored:** card numbers (kept by the payment provider), the content of an inbound webhook, the evidence of a dispute, and EXIF and GPS metadata of pictures.

## Security

### Access

| Who | Can do | Cannot do |
|---|---|---|
| Owner | Access every area through the admin | See a webhook secret after its creation, or the value of a key |
| Manager | The same, without the accounts, the logs, the settings, the modules and the accounts of the suppliers. A module says who uses each of its pages | Change an account, a setting, a module or a supplier |
| Support | See and change orders and customers, see their documents and disputes | See anything else, except the products, stock and promotions that an order shows |
| Customer | See their own orders, subscriptions, returns and invoices | See `supplier_status` or operator-only data |
| Affiliate | See their own codes, `commission_entry` and `affiliate_payout` | See another affiliate's data or a customer's data |
| Supplier | Receive the customer's name, address and phone, and the items | Receive any other customer data |

### Conventions

**Shape**

| Rule | Reason |
|---|---|
| Each store has its own database | One store's data never mixes with another's |
| The tables of a module are in its own schema, and only this module writes in them | A module leaves nothing behind when it goes, and the store works the same without it |
| Third normal form, with four exceptions: `product.sold_recently`, `order.*_total`, `review.product_id` and `search_entry` | The same fact is not stored twice and left to diverge. The exceptions are copies that a job, the order itself or a trigger keeps right, because every list or search would compute them again |
| A line, an address, a cost and a VAT rate are copied in the order, and a cost in `supplier_order_line` | A later change of the catalog does not rewrite an order or a past margin |
| Every link is a foreign key, except `commission_entry.order_id`, `path_record.entity_id`, `search_entry.entity_id`, `browsing_event.product_id`, the ids of regions, and what the core keeps of a module: `shipping_method_id`, `order_discount.source_id`, `kind` | The database refuses an orphan. The accounts of an affiliate outlive an order, a region is a setting, and an order outlives a module |
| Every foreign key has an index | Deleting a row, or reading what belongs to it, never reads a whole table |
| Keys are surrogate identifiers with a prefix, such as `order_…`, that follow time; or the natural key of an association or of a setting | Keys stay stable when business data changes, and new rows are written next to each other |
| `deleted_at` only on `product`, `variant`, `category`, `customer`, `customer_address` and `supplier` | An order, an invoice or a subscription may still name them. The rest is really deleted |
| A closed list of values is a `check`, not a type | A new value is one line of a migration |
| JSON only for what is read whole: attributes of a theme, properties of an event, content of an invoice, settings of a module, what a line of a cart has for a module, address of an open cart | What is searched or joined has a column |

**Money, dates, people**

| Rule | Reason |
|---|---|
| Amounts are `numeric(14, 3)`, in the unit of the currency, next to a `currency_code` | No rounding of binary numbers, and room for the currencies with three decimals |
| A moment is a `timestamptz`, a day is a `date` | A day has no time zone, so it never shifts by one |
| Weights end in `_g` | Grams are never confused with another unit |
| An email is in lower case, which the database checks, and is never a key | Personal data does not spread through references, and can change or be erased |
| Keys of modules and suppliers, and webhook secrets, are encrypted; tokens and requesters' emails are hashed | A database leak does not expose them in clear text |

**What the database guarantees**

| Rule | Reason |
|---|---|
| `cart.order_id` is unique, and an order is written in one transaction with its lines, what each module adds, its event and its jobs | A cart becomes one order, or nothing at all |
| `payment` is unique per provider and reference, `refund.idempotency_key` and `supplier_order.idempotency_key` are unique | A retry never pays, refunds or ships twice |
| `fulfilment` is unique per order and kind, `supplier_order.order_id` is unique | A paid order is never forgotten, even after a crash, and never sent twice |
| `stock_level.reserved` changes in the transaction of the order, under a lock on the row | Two customers cannot buy the last one |
| `promotion.used` and `promotion_code.used` change in it too | A code is not used more often than its limit |
| `cart_line` is unique per cart, variant and choices | A product added again is one line, and a subscription to it is another |
| `audit_log`, `auth_log`, `invoice` and `invoice_vat_line` refuse an update, and an invoice cannot be deleted without its order, by triggers | A log or an issued invoice cannot be altered, and the numbers have no gap |
| `invoice_series` is locked while a number is given, in the transaction that writes the invoice; `invoice.source` is unique | Numbers have no gap and no double, and an order, a refund or a request gets one document |
| `payment_dispute` is unique per provider and reference, and an older message changes nothing | Webhooks can come twice or out of order |
| `inbound_webhook` is keyed by `source` and `external_event_id`, and the row is written with the result of the processing | The same webhook is never processed twice, and one that failed can be sent again |
| `event_outbox` is written with what it tells, and `event_delivery` has one row per event and tool | No event is lost, and a retry only targets the tool that failed |
| `commission_entry` is unique per order and cause; `is_held` is separate from `status` | An order or a refund is never counted twice, and a commission takes its course again when a dispute is won |
| `subscription_renewal` is unique per subscription and date, and `subscription.first_line_id` is unique | A renewal is never charged twice, and a line gives one subscription |
| `subscription.is_ending` is set when the customer is told that the next delivery is the last one | Nothing is charged after it, even if the store offers the interval again |
| `review.order_line_id` is unique | A purchased line is reviewed once. The link of an invitation is signed, and nothing of it is kept |
| One row of `supplier` at most is active, and its `adapter_key` never changes | New orders have one destination, and orders placed with a former supplier can still be followed |
| `product_text`, `category_text` and `page_text` are unique per language and path; `path_record` holds the former addresses only | An address leads to one thing. Each kind has its own section in the addresses; a page, which has none, cannot take the name of a section, a language or a route of the store |
| `page.role` is unique | One page at most is the terms of sale |
| A picture in use cannot be deleted | `page_media`, `product_media` and `shop_picture` refer to it |

**How it is used**

| Rule | Reason |
|---|---|
| One transaction for each change of the store, opened by `Changes`, which never calls another server | Rows are locked for milliseconds, and a change is whole or absent |
| Rows are locked in one order: cart, order, supplier order, promotion or commission, stock | Two changes never wait for each other, and the stock, that every order waits for, is locked the shortest |
| `store_setting.value` is checked by the schema of the code | One that a new version refuses is replaced by its default when it is read, and reported |
| `shop_text` and `email_text` hold only what an operator changed | The corrections of the theme and of Moduler reach the texts nobody changed |
| `supplier_order.handoff_status` and `fulfilment.stage` are separate; a supplier only moves the stage forward, compared with `supplier_stage`, and an operator moves it anywhere | A late or repeated update cannot move an order back, and the choice of an operator wins until the supplier says something new |
| `supplier_status` is for operators only | Supplier-specific codes do not reach customers |
| Checkout reads only `shipping_rate` | It does not depend on a supplier being available |
| The lists and searches of the shop are kept in Redis; stock, carts and what is paid are always read here | The pages are fast, and nobody pays an old price |
| `browsing_event` has one partition for each day | A day is forgotten at once, without reading it |
| Daily P&L is computed from orders, supplier orders and `ad_spend_day`, never stored | The result cannot drift from its sources |
