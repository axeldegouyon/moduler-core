# Pages, articles and pictures

What this page describes is in the admin, under **Content**, and shows in the store at once. Owners and managers can use it.

## Write a page

Open **Pages and articles**, then **Create a page**.

| Type | Where the store shows it |
|---|---|
| Article | On `/article`, on the home page, and among the suggestions of other articles |
| Legal page | In the footer |
| Page | In the footer |

- A draft is visible in the admin only. The switch of the list publishes a page or turns it back into a draft; so does the one of **Turn products on or off**, under the list of the products.
- Write it in one language or several: one tab each. A visitor finds the pages of their language only.
- The address comes from the title. See [Addresses](#addresses).
- **Main picture** is shown at the top of an article, when somebody shares the page, and when another article suggests it.
- Articles with the same tags suggest each other first.
- When two people edit the same page, the second one to save is told, and loses nothing of the first.

The content is Markdown, with buttons for the usual marks. HTML is ignored. Two marks bring something from the store:

| Mark | What the page shows |
|---|---|
| `{{returns.windowDays}}` | The value of a setting, so a legal text never contradicts the store: see [the settings it can show](settings.md#in-a-page) |
| `{{products:mugs}}`, alone on its line | The products of the category whose handle is `mugs` |

## The pages that the store needs

The store links to some pages by what they are for: the checkout to the terms of sale, the cookie banner to the cookie policy, the withdrawal form to the contact page. **Used as** says what a page is for. The page used for the contact shows the contact form.

A new store has a draft of each one, in its languages, with a sample text. Complete it, have the legal ones checked by counsel, then publish. Until then, **Pages and articles** says which ones visitors cannot read. Once it is published, it can be replaced by another page with the same use, but not removed or turned back into a draft.

The version of a legal page is the day of its last change. The store keeps it with each consent and each mandate, but it does not keep the former texts: save a copy before you change them.

## Shop texts

**Shop texts** holds what the theme says outside the pages: the home page, the articles and the product page, in each language, and the picture of the home page.

- An empty field shows the text of the theme, in grey. A new version of the theme can correct it.
- Another theme can ask for other texts. Those you wrote for this one are kept.
- Small texts such as "Add to cart" are in Moduler, and cannot be changed here.

## Pictures

**Media library** holds the pictures of the pages. JPEG, PNG and WebP are accepted, up to 20 MB. Each one is encoded again, which removes the place and the camera, and resized to 2,560 pixels wide at most.

- **Describe** says what a picture shows, in each language. A page uses this text unless it gives its own.
- A picture that a page uses, draft included, cannot be deleted.

The files stay where the store keeps its uploads: on the server, or in the S3 bucket. Pictures of products stay on their product.

## Addresses

The main language of the store has no folder; each other one has its own. The names of the sections are translated by Moduler.

| | English, the main language | French |
|---|---|---|
| Product | `/products/amazing-mug` | `/fr/produits/super-tasse` |
| Category | `/categories/mugs` | `/fr/categories/tasses` |
| Article | `/article/choose-a-mug` | `/fr/article/choisir-sa-tasse` |
| Page | `/terms` | `/fr/cgv` |

- A product and a category have an **Address and search engines** panel in their page of the admin, with one address per language. A page has the same field.
- An empty field is filled from the name, once it is published. When that address is taken, a number is added. An address that you type and that is taken is refused.
- An address holds small letters without accents, digits and hyphens.
- A page cannot take an address of the store, such as `cart`, the name of a section in any language, such as `produits`, nor a language, such as `fr`.
- An address that changes leads to the new one with a permanent redirect, whatever the number of changes. There is nothing to do. An address used again by something else stops redirecting, and one of a product, a category or a page that is deleted or unpublished leads nowhere.
- Changing the main language of the store moves every address: the former ones lead to the new ones too, but search engines need time to follow. Choose it before you open.

Visitors who open the home page go to the language of their browser, or to the main language when the store does not speak it. The language that they choose in the store wins, and is kept for a year. Every other page stays in the language of its address.

## Search engines

- A product, a category and a page have a title and a description for search engines, per language.
- An empty field uses the title and the text of the store.
- The sitemap lists the published pages, with their address in each language.
