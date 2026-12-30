# Import and export

Two commands move the content of a store between the store and files, one file for each type:

```sh
./moduler export --product products.json --category categories.json   # writes new files, with their pictures
./moduler import --category categories.json --product products.json   # adds what the files hold, or updates it
./moduler export -a accounts.json                                    # the short flags do the same
```

They work on your computer and on a server. On a server, the store must run. A file can be anywhere, and its name ends with `.json`.

| Flag | Type of the file | What moves |
|---|---|---|
| `-c`, `--category` | `category` | The categories, with their places |
| `-p`, `--product` | `product` | The products, with their pictures, their attributes and the words they share |
| `-g`, `--page` | `page` | The pages and their pictures |
| `-a`, `--account` | `account` | The customers and the operators |

Each file says its type, and the command refuses a file of another type. The files that come together are checked together, and written in the order that they need.

Inside the store, Git ignores what you put at the root of `local/`, and it never enters the images.

**A file with accounts holds personal data and secrets**: names, emails, addresses, and the passwords, hashed. Only you can read it on the server. Delete it when you no longer need it: a customer who asks for their data to be erased is still in it.

## What moves

| Type | Found again by | Content |
|---|---|---|
| `category`: `categories` | Handle | Texts in every language, place, whether visitors see it |
| `product`: `products`, with `attributes` and `words` | Handle; SKU for a variant | Texts in every language, pictures, categories, options, bundles, prices, prices by quantity, safety information, claims, search engines, and what each module keeps, in `modules` |
| `page`: `pages`, with `pictures` | Its use, such as `terms`, or its address | Drafts and published pages, in every language |
| `account`: `customers`, `operators` | Email | Name, phone, hashed password. For a customer: language, addresses, agreement to receive offers. For an operator: role |

These stay in the store: orders, reviews, subscriptions, affiliates, promotions, settings, keys of the modules and sales. Only a [backup](operations.md#backups) holds them.

| | Import and export | [Backup](operations.md#backups) |
|---|---|---|
| What it holds | Categories, products, pages, accounts | The whole store |
| Into a store that has data | Adds and updates | Replaces everything |
| Use | Start a store from another one, prepare products in a file, keep a readable copy | Repair a store, or move it to another server |

## Rules of an import

- **Nothing is deleted.** What the file does not name stays as it is. Importing a file twice changes nothing the second time.
- **The files are checked first.** A mistake is named with its place, and nothing is written. If something fails later, such as a missing picture, correct it and import again.
- **A published product** needs its safety information, as in the admin. Without it, the product stays a draft and the command stops: write it, or `"published": false`.
- **Products** become what the file says: an import replaces what was changed in the admin. The stock, the supplier's cost and what search engines show are the exceptions: the first two are only set for a new variant, the third only when the file has it. What a file says to a module that is not turned on is left out, and the command says so.
- **A product whose category is missing** comes without it, and the command says so. Import the categories first, or together.
- **Claims** wait for an approval in the admin, also those that were approved in the other store.
- **Pages** must be in a language of the store. A draft never replaces a published page.
- **Customers** never get an email about it. They keep their password, or sign in with a link, and find their addresses.
- **Operators** keep their password, and set up a second factor again. The role of one that the store has already never changes: a file cannot give more rights to somebody.
- **The agreement to receive offers** is only set for a new customer. One who unsubscribed stays so. Import only people who agreed, and keep the proof: `marketing` can say when, and to which version of your policy.
- **Someone whose data this store erased**, at their request, is not created again.

An export leaves out what an import would refuse, such as a product without a price or an operator who has no password yet, and says which and why.

## Write a file by hand

Each file starts with its type. The categories:

```json
{
  "type": "category",
  "categories": [
    {
      "handle": "mugs",
      "name": "Mugs",
      "translations": { "fr": { "name": "Tasses" } }
    }
  ]
}
```

The products:

```json
{
  "type": "product",
  "products": [
    {
      "handle": "stoneware-mug",
      "title": "Stoneware mug",
      "description": "Holds 300 ml.",
      "categories": ["mugs"],
      "images": ["images/mug.webp"],
      "variants": [
        {
          "sku": "MUG-1",
          "title": "Slate",
          "prices": { "eur": 18 },
          "modules": { "physical": { "weightG": 350, "stock": 40 } }
        }
      ],
      "translations": { "fr": { "title": "Tasse en grès", "description": "Contient 300 ml." } }
    }
  ]
}
```

The pages:

```json
{
  "type": "page",
  "pages": [
    { "texts": { "en": { "path": "our-story", "title": "Our story", "content": "We make mugs." } } }
  ]
}
```

The accounts:

```json
{
  "type": "account",
  "customers": [
    {
      "email": "ada@example.com",
      "firstName": "Ada",
      "locale": "fr",
      "marketing": { "agreedAt": "2026-01-15T10:00:00Z" },
      "addresses": [{ "address1": "1 Example Street", "postalCode": "75001", "city": "Paris", "country": "fr", "isDefault": true }]
    }
  ]
}
```

- The path of a picture starts at the folder of the file, and stays inside it. An address, such as `https://example.com/mug.webp`, is kept as it is.
- The address with `"isDefault": true` is the one that the checkout fills in.
- The operators of a file come from an export, because each one needs `passwordHash`. Invite a new one in the admin.
- `published` is `true` unless you write `false`, for a product, a category or a page.
- A page shows a picture of `pictures` by its `id`: `"hero": "team"`, or `![](media:team)` in its text.
- `modules` says what each module keeps, by its name. A product has `{ "subscriptions": { "intervals": [14, 30] } }` to be sold [by subscription](open-a-store.md#sell-by-subscription), and each of its variants `physical`, with its weight, its stock and its `supplier`.
- `kind`, such as `"physical"`, is the name of the module that sells the product, without its family: `product-physical` sells `"physical"`. Without it, it is the first one of the store.

The [sample products](../../tests/demo/products.json) show the other fields: options, bundles, prices by quantity, safety information. An export of your own store shows them all.

## Remove content

```sh
./moduler list --product            # what the store has: each line starts with its id
./moduler deactivate -p blue-mug    # hides a product and keeps it; -g for a page
./moduler remove -p blue-mug        # deletes it
./moduler remove -c cups -g our-story -a ada@example.com
```

`remove` and `deactivate` take an id, or the end of an address, or the email of an account.

| What is removed | What happens |
|---|---|
| A product | The [subscriptions](open-a-store.md#sell-by-subscription) to it end, and their customers get an email. The orders keep their lines |
| A page | A page that the law needs, such as the terms, cannot go while it is published |
| A category | Its products stay without it, and what is under it goes up one level. The command names the pages that show it |
| A customer | They cannot sign in any more, and their subscriptions end. The orders stay. `--privacy` also erases what names them in the rest of the store, apart from what the law keeps |
| An operator | They cannot sign in any more. The last owner stays |
