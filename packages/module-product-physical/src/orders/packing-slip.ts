import {
  PDF_GREY as GREY,
  PDF_MARGIN as MARGIN,
  PdfPages,
  type WholeOrder,
} from "@moduler/sdk/feature";
import { textsFor } from "@moduler/sdk";
import { DOCUMENTS } from "../i18n/index.ts";

/** Where the columns are, in points from the left of the page. */
const SKU = { x: 330, width: 130 };
const QUANTITY = { x: 470, width: 40 };
/** The side of a box to tick. */
const BOX = 11;

/** What a packing slip shows. */
interface PackingSlip {
  order: WholeOrder;
  storeName: string;
  /** The clock of the store. */
  timeZone: string;
}

/**
 * Draw the packing slip of an order: what goes in the parcel and where it goes, without any price.
 *
 * @param slip The order and the store.
 * @returns The PDF.
 */
export async function drawPackingSlip(slip: PackingSlip): Promise<Buffer> {
  const { order, storeName, timeZone } = slip;
  const { locale, recipient } = order;
  const t = textsFor(DOCUMENTS, locale);
  const title = `${t.packingSlip} ${order.number}`;
  const pdf = await PdfPages.start({ title, author: storeName, locale, date: order.created_at });
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone });
  pdf.write(storeName, MARGIN, MARGIN, { width: 240 }, { bold: true, size: 13 });
  const right = { width: 247, align: "right" as const };
  let y = pdf.write(t.packingSlip, 300, MARGIN, right, { bold: true, size: 17 }) + 6;
  y = pdf.write(`${t.order} ${order.number}`, 300, y, right, { size: 11 }) + 2;
  pdf.write(day.format(order.created_at), 300, y, right, { color: GREY });
  y = pdf.write(t.deliveredTo, MARGIN, MARGIN + 60, {}, { color: GREY }) + 3;
  for (const line of recipient ? addressLines(recipient, locale) : []) {
    if (line) y = pdf.write(line, MARGIN, y, { width: 300 }, { size: 12 }) + 2;
  }
  const method = order.shippings.map(({ name }) => name).join(", ");
  y = pdf.write(`${t.shipping}: ${method}`, MARGIN, y + 12) + 20;
  /** @param at Where. @returns Where the lines start. */
  const heading = (at: number) => {
    const style = { color: GREY, size: 7.5 };
    pdf.write(t.description, MARGIN + BOX + 10, at, {}, style);
    pdf.write(t.reference, SKU.x, at, { width: SKU.width }, style);
    const place = { width: QUANTITY.width, align: "right" as const };
    const end = pdf.write(t.quantity, QUANTITY.x, at, place, style);
    pdf.rule(end + 4);
    return end + 12;
  };
  y = heading(y);
  const width = SKU.x - MARGIN - BOX - 20;
  for (const line of order.lines) {
    const { title: item, variant_title, sku, current_quantity: quantity, components } = line;
    if (quantity === 0) continue;
    const parts = components.map((part) => `${part.quantity * quantity} × ${part.sku ?? ""}`);
    const name = [variant_title ? `${item} – ${variant_title}` : item, ...parts].join("\n");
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

/** @param address Where an order goes. @param locale The language of the document. @returns Its lines. */
function addressLines(address: NonNullable<WholeOrder["recipient"]>, locale: string) {
  const country = address.country_code.toUpperCase();
  return [
    `${address.first_name} ${address.last_name}`.trim(),
    ...[address.company, address.address_1, address.address_2],
    `${address.postal_code} ${address.city}`.trim(),
    ...[address.province, new Intl.DisplayNames(locale, { type: "region" }).of(country)],
    address.phone,
  ];
}
