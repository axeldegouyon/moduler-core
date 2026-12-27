# Themes

A theme is the design of a store, all in code: header, navigation, footer, colours, fonts, logo, and the layout of each kind of page. Nothing of it is set in the admin.

The themes are in the store, in `themes/`, one folder each. A new store has one: Linen, plain and light, made to be changed. It belongs to your store: an update of Moduler does not touch it.

## Change the theme

Edit the files of `themes/linen/`. `npm run dev` shows each change at once. Start with the colours, the fonts and the spaces, in `styles/tokens.css`:

```css
:root {
  --color-accent: #1d5a49;
}
```

The checkout takes the same values. Keep text at a contrast of 4.5:1 or more; [the tests of the store](#tests) measure it.

## Make another theme

1. Copy `themes/linen/` under another name, such as `themes/my-theme/`.
2. Write its name in `store/store.config.ts`:

```ts
theme: "my-theme",
```

3. Restart `npm run dev`, or deploy.

The shop and the emails both follow this line, so nothing else changes. A name that `themes/` does not have stops the build and the backend, with the names it could be. Keep `linen/` to come back to it, or delete it. A theme that someone gives you goes in the same place.

## How a theme is organized

One file is one design. `index.ts` lists them, and says which one is used.

| Folder or file | Content |
|---|---|
| `index.ts` | The designs in use, and the choice between them |
| `layout/` | The logo, the header, the footer, and how they go around a page |
| `pages/` | Home, blog, content page, landing page of a bundle, and what follows an order |
| `product/` | The designs of a product page |
| `category/` | The designs of a category page |
| `email/` | The designs of the emails |
| `parts/` | What several designs share, such as the buy area |
| `styles/` | The variables (`tokens.css`), and a stylesheet for each kind of page. `theme.css` imports them |
| `texts.ts` | The texts that the theme asks the store for |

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

`defineTheme`, from `@modulerjs/storefront-kit/theme`, checks it: the compiler names what is missing.

| Part | What it is |
|---|---|
| `color` | The colour of the browser around the pages, on phones |
| `Logo` | Also shown above the checkout |
| `Layout` | Header, navigation and footer around a page |
| `Home` | The home page |
| `Blog` | The list of the articles |
| `Content` | A legal page, an article or any other page |
| `Landing` | The page of a bundle for emails and advertising, without navigation |
| `AfterPurchase` | What follows the thanks after an order |
| `productLayout(product)` | Returns the layout of this product, for example from its category |
| `categoryLayout(category)` | Returns the layout of this category |

Its stylesheet gives a value to every variable of `THEME_TOKENS`: colours, fonts, sizes, spaces, radius and widths. The components of the kit and the checkout are drawn with them.

## What a theme receives

Every part receives `context`:

| Field | Content |
|---|---|
| `locale` | The language of the page |
| `t(key)` | Writes a text of the kit, or one that the theme asks the store for |
| `config` | The store and its settings. It stays on the server: never give it to a client component |
| `categories` | Every category, with its parent |
| `pages` | Every page of this language, without its content |
| `paymentMethods` | The names of the payment methods |
| `href(path)` | The address of a page in the language of the visitor |

Then what its page needs: `product`, `reviews`, `related`, `bundle` and `parts` for a product; `category`, `products`, `page` and `pageCount` for a category; `articles` for the home page and the blog; `page`, `suggestions`, `products` and `children`, the text, for a content page. The types in `@modulerjs/storefront-kit/theme` describe each field.

A theme that has texts of its own lists their names as a type, such as `LinenText`. The store writes them in `store/messages/`, in each language.

## Emails

A mailbox reads neither the stylesheet nor the components of the store, so a theme has a separate part for the emails: the folder `email/`. What its `index.ts` exports by default is the design in use. In Linen, `standardEmail` takes a logo, colours and a font there.

The colours of the emails are in `email/options.ts`. Change them with those of `styles/tokens.css`.

For another design, write a function that receives the email and returns its HTML, and export it from `email/index.ts`:

```ts
import { type EmailLayout, html, renderText } from "@modulerjs/config/email";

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
- `BuyArea` and the other components of the kit hold the rules on prices, stock and consent. Arrange them, but do not rewrite them.

## Updates

A new version of Moduler can give a theme more. It never removes or renames a part, a field or a variable without a new major version, so a theme keeps working.

The files of the theme are yours, so our later changes to Linen do not reach your store. The `CHANGELOG.md` of the template lists those worth copying. The cart, the checkout and the components are in `@modulerjs/storefront-kit`, and come with its updates.

## Tests

Neither command adds anything to the store. Run them from its root:

```sh
npx @modulerjs/theme-testkit   # a few seconds, without a running store
npx @modulerjs/store-testkit   # about a minute, in a real browser
```

- `theme-testkit` checks every folder of `themes/`: each part can be drawn, every variable has a value, the links that the law asks for are there, each text exists in `store/messages`, and the emails show everything they hold.
- `store-testkit` buys a product, withdraws from the order, and measures accessibility and speed. It makes a temporary database with sample products on the PostgreSQL server of your `.env`, and deletes it at the end. See [Test the store](open-a-store.md#test-the-store).
