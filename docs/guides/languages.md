# Languages

English, French, Spanish and German are ready. Turn on only the languages in which you can answer customers.

## Choose the languages of a store

In the admin, **Configuration**, **Regions and languages**, **Languages**:

1. **Add a language.** Visitors do not see it yet.
2. The column **Still to write** lists what it lacks: the legal pages, the texts that the theme does not have in this language, and the products.
3. Write them, then choose **Put online**.

- **Main** is the language of a visitor whose browser asks for none of the others, and of the alerts to operators.
- A visitor starts in the language of their browser. The language they choose at the bottom of a page is kept for a year, in the cookie `moduler_locale`.
- An order keeps its language: its emails use it.
- The admin follows the language each operator chooses in their profile.

## Where each text is

| Text | Where to change it |
|---|---|
| Pages, guides and legal texts | The admin, **Content**, **Pages and articles** |
| Home page, articles, product page | The admin, **Content**, **Shop texts** |
| Emails | The admin, **Content**, **Emails** |
| Products, categories and options | The admin, or [a file to import](import-export.md) |
| Small texts: cart, checkout, account, errors | `@moduler/languages`, in Moduler. A store does not change them |
| Pages of Moduler in the admin | `@moduler/languages`, in Moduler |

A small text without a translation shows in English. A product without one shows in the main language of the store.

## Add a language to Moduler

A language that is not in the list, such as Italian, is added to Moduler for every store:

1. Copy `packages/languages/src/languages/en/` to a folder named after the language, and translate its files: the small texts, the emails, the admin, the sample legal pages and the words of the invoices.
2. Add it to the lists of the files of `packages/languages/src/` that name each language.
3. Run `npm test -w @moduler/languages`: it compares the keys, the values between braces and the plural forms with those the language needs.
4. Have a native speaker read it in a running store.

A theme brings its own words, in `content/`. In a language that it does not have, the store writes them in **Shop texts**.

**Plurals.** A text that changes with a number gives one form per case of the language, as [Unicode names them](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html):

```ts
"cart.count": { by: "count", one: "{count} item", other: "{count} items" },
```

The emails have no plural forms: write sentences that work with any number.

**Legal words.** The law gives the words of some buttons, such as those to order and to withdraw. Take them from the official text in that language, not from a translation.

**Right to left.** The page takes its direction from its language, and the theme uses sides that turn with it (`margin-inline-start`, never `margin-left`).

**Fonts.** The theme uses the fonts of the visitor's device, which cover every script. If you add your own in `local/themes/linen/styles/tokens.css`, keep the others after it.
