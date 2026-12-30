# Moduler documentation

## Guides

| Guide | Content |
| --- | --- |
| [Open a store](guides/open-a-store.md) | From the template to a store of your brand that takes payments |
| [Change the settings](guides/settings.md) | Where each setting is: the checkout, the cart, the prices in several currencies, and what stays in `local/.env` |
| [Pages, articles and pictures](guides/pages.md) | The page editor, legal pages, the texts of the shop, the media library, addresses and search engines |
| [Import and export](guides/import-export.md) | Categories, products, pages and accounts, to a file and from a file |
| [Themes](guides/themes.md) | Choose, change, update and write a theme: what it receives and what it must provide |
| [Languages](guides/languages.md) | Choose, change and add languages |
| [Ship the orders](guides/supplier-adapter.md) | Ship yourself or through a supplier, statuses, orders by hand, a supplier of your own |
| [Invoices, VAT and disputes](guides/invoices-and-disputes.md) | Numbering, credit notes, export per country, contested payments |
| [Emails and campaigns](guides/emails.md) | Words and design of the emails, how they leave, campaigns with your Dittofeed |
| [Analytics and advertising](guides/analytics.md) | Umami, replays, Meta, Google Ads, outgoing webhooks |
| [Modules](guides/modules.md) | Features and services: turn on, install, update, remove. Write and share one for a service |
| [Write a feature](guides/write-a-feature.md) | A module with its own tables, screens and texts, or a new kind of product |
| [Run a store](guides/operations.md) | Server, updates, changes that the admin asks for, backups, monitoring, accounts and roles, logs, how long data is kept |

## References

| Reference | Content |
| --- | --- |
| [Architecture](references/Architecture.md) | Languages, users, actors and how they communicate, trust boundaries, core and features, patterns, file structure |
| [Database](references/Database.md) | Logical data model: entities by area, personal data and its retention, access, conventions |

## Diagrams

| Diagram | Image | Source |
| --- | --- | --- |
| Architecture | [images/architecture.png](images/architecture.png) | [diagrams/architecture.puml](diagrams/architecture.puml) |
| Class diagram | [images/class-diagram.png](images/class-diagram.png) | [diagrams/class-diagram.puml](diagrams/class-diagram.puml) |
| Logical data model | [images/logical-data-model.png](images/logical-data-model.png) | [diagrams/logical-data-model.puml](diagrams/logical-data-model.puml) |

Render diagrams with:

```sh
plantuml -tpng -DPLANTUML_LIMIT_SIZE=16384 -o ../images/ docs/diagrams/*.puml
```

The size limit is needed because the class diagram is larger than PlantUML's default 4096-pixel cap.
