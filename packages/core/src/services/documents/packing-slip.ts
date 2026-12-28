import { documentTextsFor } from "@moduler/languages/documents";
import type { StoreOrder } from "../store/order-reader";
import { GREY, MARGIN, PdfPages } from "./pdf";

const SKU = { x: 330, width: 130 };
const QUANTITY = { x: 470, width: 40 };
/** The side of the box to tick once an item is in the parcel. */
const BOX = 11;

/** What a packing slip says besides the order itself. */
interface PackingSlip {
  order: Pick<StoreOrder, "number" | "createdAt" | "recipient" | "lines">;
  storeName: string;
  shippingMethod: string;
  /** Where the store is. */
  timeZone: string;
  /** The language of the customer, who finds the slip in the parcel. */
  locale: string;
}

/**
 * Draw the slip that goes in a parcel: where it goes and what is in it, without any price.
 *
 * @param slip What it says.
 * @returns The PDF.
 */
export async function renderPackingSlip(slip: PackingSlip): Promise<Buffer> {
  const { order, storeName, shippingMethod, timeZone, locale } = slip;
  const t = documentTextsFor(locale);
  const title = `${t.packingSlip} ${order.number}`;
  const pdf = await PdfPages.start({ title, author: storeName, locale, date: order.createdAt });
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone });
  const { firstName, lastName, company, address1, address2, postalCode, city, ...rest } =
    order.recipient;
  const country = new Intl.DisplayNames(locale, { type: "region" }).of(
    rest.countryCode.toUpperCase(),
  );

  pdf.write(storeName, MARGIN, MARGIN, { width: 240 }, { bold: true, size: 13 });
  const right = { width: 247, align: "right" as const };
  let y = pdf.write(t.packingSlip, 300, MARGIN, right, { bold: true, size: 17 }) + 6;
  y = pdf.write(`${t.order} ${order.number}`, 300, y, right, { size: 11 }) + 2;
  pdf.write(day.format(order.createdAt), 300, y, right, { color: GREY });

  const address = [
    `${firstName} ${lastName}`.trim(),
    company,
    address1,
    address2,
    `${postalCode} ${city}`.trim(),
    rest.province,
    country,
    rest.phone,
  ];
  y = pdf.write(t.deliveredTo, MARGIN, MARGIN + 60, {}, { color: GREY }) + 3;
  for (const line of address) {
    if (line) y = pdf.write(line, MARGIN, y, { width: 300 }, { size: 12 }) + 2;
  }
  y = pdf.write(`${t.shipping}: ${shippingMethod}`, MARGIN, y + 12) + 20;

  const heading = (at: number) => {
    const style = { color: GREY, size: 7.5 };
    pdf.write(t.description, MARGIN + BOX + 10, at, {}, style);
    pdf.write(t.reference, SKU.x, at, { width: SKU.width }, style);
    const end = pdf.write(
      t.quantity,
      QUANTITY.x,
      at,
      { width: QUANTITY.width, align: "right" },
      style,
    );
    pdf.rule(end + 4);
    return end + 12;
  };
  y = heading(y);
  const width = SKU.x - MARGIN - BOX - 20;
  for (const { title: item, option, sku, quantity, components } of order.lines) {
    const parts = components.map((part) => `${part.quantity * quantity} × ${part.sku}`);
    const name = [option ? `${item} – ${option}` : item, ...parts].join("\n");
    const start = pdf.fit(pdf.heightOf(name, width) + 14, y);
    y = start < y ? heading(start) : start;
    pdf.box(MARGIN, y, BOX);
    pdf.write(sku ?? "", SKU.x, y, { width: SKU.width });
    const amount = { width: QUANTITY.width, align: "right" as const };
    pdf.write(String(quantity), QUANTITY.x, y, amount, { bold: true, size: 11 });
    y = pdf.write(name, MARGIN + BOX + 10, y, { width }) + 10;
  }
  pdf.rule(y);
  return pdf.finish((page, pages) =>
    [title, storeName, t.page.replace("{page}", `${page}`).replace("{pages}", `${pages}`)].join(
      " · ",
    ),
  );
}
