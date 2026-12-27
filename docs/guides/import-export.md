# Import and export

Two commands move the products, the pages and the customers of a store between the store and a file:

```sh
./moduler export local/shop.json              # writes a new file, with its pictures in local/shop-pictures/
./moduler import local/shop.json              # adds what the file holds, or updates it
./moduler import product ~/Downloads/new.json # takes the products of the file, and nothing else
```

They work on your computer and on a server. On a server, the store must run. The file can be anywhere, and its name ends with `.json`.

| Kind, before the file | What moves |
|---|---|
| `product` | The products, with their categories, their attributes and the words they share |
| `page` | The pages and their pictures |
| `customer` | The customers |
| Nothing | Everything |

With a kind, an import does not even check the rest of the file, and refuses a file that holds nothing of this kind.

Inside the store, Git ignores what you put at the root of `local/`, and it never enters the images.

**A file with customers holds personal data**: names, emails and addresses. Only you can read it on the server. Delete it when you no longer need it: a customer who asks for their data to be erased is still in it.

## What moves

| In the file | Found again by | Content |
|---|---|---|
| `products`, with `categories`, `attributes` and `words` | Handle; SKU for a variant | Texts in every language, pictures, options, bundles, prices, prices by quantity, stock, weight, supplier SKU and cost, subscriptions, safety information, claims, search engines |
| `pages`, with `pictures` | Its use, such as `terms`, or its address | Drafts and published pages, in every language |
| `customers` | Email | Name, company, phone, language, addresses, agreement to receive offers |

Each part is optional: a file can hold customers only.

These stay in the store: orders, reviews, subscriptions, admin accounts, settings, keys of the modules, collections, tags, sales, and prices of one region or group. Only a [backup](operations.md#backups) holds them.

| | Import and export | [Backup](operations.md#backups) |
|---|---|---|
| What it holds | Products, pages, customers | The whole store |
| Into a store that has data | Adds and updates | Replaces everything |
| Use | Start a store from another one, prepare products in a file, keep a readable copy | Repair a store, or move it to another server |

## Rules of an import

- **Nothing is deleted.** What the file does not name stays as it is. Importing a file twice changes nothing the second time.
- **The whole file is checked first.** A mistake is named with its place, and nothing is written. If something fails later, such as a missing picture, correct it and import again.
- **Products** become what the file says: an import replaces what was changed in the admin. The stock, the supplier's cost and what search engines show are the exceptions: the first two are only set for a new variant, the third only when the file has it.
- **Claims** wait for an approval in the admin, also those that were approved in the other store.
- **Pages** must be in a language of the store. A draft never replaces a published page.
- **Customers** never get an email about it, and need no password: they sign in with a link, as usual, and find their addresses.
- **The agreement to receive offers** is only set for a new customer. One who unsubscribed stays so. Import only people who agreed, and keep the proof: `marketing` can say when, and to which version of your policy.
- **Someone whose data this store erased**, at their request, is not created again.

An export leaves out what an import would refuse, such as a product without a price, and says which and why.

## Write a file by hand

```json
{
  "categories": [
    {
      "handle": "mugs",
      "name": "Mugs",
      "translations": { "fr": { "name": "Tasses" } }
    }
  ],
  "products": [
    {
      "handle": "stoneware-mug",
      "title": "Stoneware mug",
      "description": "Holds 300 ml.",
      "categories": ["mugs"],
      "images": ["images/mug.webp"],
      "variants": [{ "sku": "MUG-1", "title": "Slate", "weightG": 350, "prices": { "eur": 18 } }],
      "translations": { "fr": { "title": "Tasse en grès", "description": "Contient 300 ml." } }
    }
  ],
  "pages": [
    { "texts": { "en": { "path": "our-story", "title": "Our story", "content": "We make mugs." } } }
  ],
  "customers": [
    {
      "email": "ada@example.com",
      "firstName": "Ada",
      "locale": "fr",
      "marketing": { "agreedAt": "2026-01-15T10:00:00Z" },
      "addresses": [{ "address1": "1 Example Street", "postalCode": "75001", "city": "Paris", "country": "fr" }]
    }
  ]
}
```

- The path of a picture starts at the folder of the file, and stays inside it. An address, such as `https://example.com/mug.webp`, is kept as it is.
- `published` is `true` unless you write `false`, for a product, a category or a page.
- A page shows a picture of `pictures` by its `id`: `"hero": "team"`, or `![](media:team)` in its text.
- `subscriptionIntervalsDays`, such as `[14, 30]`, offers a product [by subscription](open-a-store.md#sell-by-subscription).

The [sample products](../../packages/store-testkit/demo/store.json) show the other fields: options, bundles, prices by quantity, safety information. An export of your own store shows them all.
