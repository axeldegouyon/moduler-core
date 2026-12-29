# Themes

A theme is the design of a store, all in code: header, navigation, footer, colours, fonts, logo, and the layout of each kind of page. The admin chooses the theme, and writes the texts and the home picture that it shows.

The themes are in the store, in `local/themes/`, one folder each. `./moduler setup --store` and `./moduler deploy` download the first one when the store has none: Linen, plain and light.

## Change the theme

Copy `local/themes/linen/` under another name first, such as `local/themes/my-theme/`: the original can then still be [updated](#updates). In the copy, delete `.gitignore`, so that Git keeps your theme, and give `package.json` its own `name` and `title`. Choose it in the admin, then edit its files. `npm run dev` shows each change at once. Start with the colours, the fonts and the spaces, in `styles/tokens.css`:

```css
:root {
  --color-accent: #1d5a49;
}
```

The checkout takes the same values. Keep text at a contrast of 4.5:1 or more; [the tests of the store](#tests) measure it.

## Choose the theme

In the admin, **Configuration**, **Modules and themes**, **Theme**, then **Apply**: the shop and the emails follow at once, without a deployment. On the server, `./moduler activate -t linen` does the same. Every folder of `local/themes/` is in the store, so you can come back.

A new folder needs a deployment first, or a restart of `npm run dev`. To get a theme of Moduler, search it [in the admin](operations.md#modules-from-the-admin), or:

```sh
./moduler add -t linen
```

`package.json` holds what the admin and npm read:

```json
{
  "name": "theme-mine",
  "title": "My theme",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "peerDependencies": {
    "@moduler/config": "^1.0.0",
    "@moduler/storefront": "^1.0.0"
  }
}
```

`peerDependencies` says which versions of Moduler the theme works with. npm refuses the others.

## How a theme is organized

One file is one design. `index.ts` lists them, and says which one is used.

| Folder or file | Content |
|---|---|
| `index.ts` | The designs in use, and the choice between them |
| `layout/` | The logo, the header, the footer, and how they go around a page |
| `pages/` | Home, articles, content page, landing page of a bundle, and what follows an order |
| `product/` | The designs of a product page |
| `category/` | The designs of a category page |
| `email/` | The designs of the emails |
| `parts/` | What several designs share, such as the buy area |
| `styles/` | The variables (`tokens.css`), and a stylesheet for each kind of page. `theme.css` imports them |
| `content/` | The texts of the theme in each language, and the pictures it asks for |
| `install.ts`, `remove.ts` | What the theme adds to the database, and [how to delete it](modules.md#its-data). Keep those of Linen: the first one shows the theme when the store has lost the one it showed, the other deletes the texts and the pictures that only it shows |
| `package.json` | Its name, its version, and the versions of Moduler it works with |

The name of an imported file ends with `.ts` or `.tsx`, because the backend runs the emails as they are written.

The checkout is not in a theme: it holds the rules on payment, consent and law. It takes the logo, the colours and the fonts.

## Have several designs

Write each design in its own file, then choose in `index.ts` from what the page shows:

```ts
import { StandardProduct } from "./product/standard.ts";
import { StoryProduct } from "./product/story.ts";

productLayout: ({ categories }) =>
  categories.some(({ handle }) => handle === "gifts") ? StoryProduct : StandardProduct,
```

`categoryLayout` receives the category in the same way. For the emails, `email/index.ts` chooses from `email.template`, such as `order_shipped`.

## What a theme provides

`defineTheme`, from `@moduler/storefront/theme`, checks it: the compiler names what is missing.

| Part | What it is |
|---|---|
| `color` | The colour of the browser around the pages, on phones |
| `content` | The texts and the pictures that the store can replace |
| `Logo` | Also shown above the checkout |
| `Layout` | Header, navigation and footer around a page |
| `Home` | The home page |
| `Articles` | The list of the articles |
| `Content` | A legal page, an article or any other page |
| `Landing` | The page of a bundle for emails and advertising, without navigation |
| `AfterPurchase` | What follows the thanks after an order |
| `productLayout(product)` | Returns the layout of this product, for example from its category |
| `categoryLayout(category)` | Returns the layout of this category |

Its stylesheet gives a value to every variable of `THEME_TOKENS`: colours, fonts, sizes, spaces, radius and widths. The components of the storefront package and the checkout are drawn with them.

## What a theme receives

Every part receives `context`:

| Field | Content |
|---|---|
| `locale` | The language of the page |
| `t(key)` | Writes a small text of Moduler, or one of `content` |
| `config` | The store and its settings. It stays on the server: never give it to a client component |
| `categories` | Every category, with its parent |
| `pages` | Every page of this language, without its content |
| `paymentMethods` | The names of the payment methods |
| `href(path)` | The address of a page in the language of the visitor |

Then what its page needs: `product`, `reviews`, `related`, `bundle` and `parts` for a product; `category`, `products`, `page` and `pageCount` for a category; `articles` for the home page and the list of the articles; `page`, `suggestions`, `products` and `children`, the text, for a content page. The types in `@moduler/storefront/theme` describe each field.

### Texts and pictures

`content/` has the words of the theme, one file for each language. The admin shows them under **Content**, **Shop texts**, where the store writes its own. An empty field there shows the words of the theme.

```ts
import type { ThemeContent } from "@moduler/config/theme";

export default {
  texts: { en: { "home.title": "Everyday things, made to last" }, fr: { … } },
  pictures: ["home.hero"],
} satisfies ThemeContent;
```

Small texts such as "Add to cart" come from Moduler, in every language.

## Emails

A mailbox reads neither the stylesheet nor the components of the store, so a theme has a separate part for the emails: the folder `email/`. What its `index.ts` exports by default is the design in use. In Linen, `standardEmail` takes a logo, colours and a font there.

The colours of the emails are in `email/options.ts`. Change them with those of `styles/tokens.css`.

For another design, write a function that receives the email and returns its HTML, and export it from `email/index.ts`:

```ts
import { type EmailLayout, html, renderText } from "@moduler/config/email";

const layout: EmailLayout = ({ locale, direction, subject, text, button, legalLinks }) => html`
  <!doctype html>
  <html lang="${locale}" dir="${direction}">
    <head><title>${subject}</title></head>
    <body>
      ${renderText(text, { paragraph: "margin:0 0 16px" })}
      ${button && html`<a href="${button.url}">${button.label}</a>`}
      ${legalLinks.map(({ label, url }) => html`<a href="${url}">${label}</a>`)}
    </body>
  </html>
`;
export default layout;
```

- `html` escapes every value, because some come from visitors. Never build the page by joining strings.
- Show everything the email holds: `EmailContent` lists it. The parcels and the items are empty when an email has none.
- Write the styles in the `style` attributes, and the columns with tables. Many mailboxes read nothing else.
- The version without HTML is made by Moduler.

## What a theme must keep

- The checkout and its layout belong to Moduler. A theme gives them its logo and its variables, nothing else.
- The links that the law asks for in every page: legal pages, withdrawal, personal data, privacy choices. The default footer shows them.
- `BuyArea` and the other components of the storefront package hold the rules on prices, stock and consent. Arrange them, but do not rewrite them.

## Updates

A new version of Moduler can give a theme more. It never removes or renames a part, a field or a variable without a new major version, so a theme keeps working.

`./moduler update -t linen` moves Linen to its last version for your store. An update never erases your changes: a theme that you changed is refused, which is why yours has another name. The cart, the checkout and the components are in `@moduler/storefront`, and come with its updates.

To give your theme to another store, [make an archive of it](modules.md#share-it).

## Tests

Neither command adds anything to the store. Run them from its root:

```sh
npx @moduler/theme-testkit   # a few seconds, without a running store
npx @moduler/store-testkit   # about a minute, in a real browser
```

- `theme-testkit` checks every folder of `local/themes/`: each part can be drawn, every variable has a value, the links that the law asks for are there, each text exists in every language of the theme, the emails show everything they hold, and the two scripts are there.
- `store-testkit` buys a product, withdraws from the order, and measures accessibility and speed. It makes a temporary database with sample products on the PostgreSQL server of the store, and deletes it at the end. See [Test the store](open-a-store.md#test-the-store).
