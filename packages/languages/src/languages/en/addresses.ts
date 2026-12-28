/** The words that start the addresses of the products, the categories and the articles in English. */
export const en = { products: "products", categories: "categories", article: "article" };

export type SectionWords = Readonly<Record<keyof typeof en, string>>;
