import { roundMoney } from "@moduler/config";
import { documentTextsFor } from "@moduler/languages/documents";
import { moneyText } from "../../lib/money";
import {
  type InvoiceContent,
  type InvoiceItem,
  type InvoiceParty,
  type InvoiceRecord,
  vatOf,
} from "../../modules/invoices/service";
import { GREY, MARGIN, PdfPages, WIDTH } from "../documents/pdf";

/** The columns of the items: where they end, and how wide they are. */
const COLUMNS = {
  title: { x: MARGIN, width: 200 },
  quantity: { x: 250, width: 32 },
  unit: { x: 286, width: 72 },
  rate: { x: 362, width: 44 },
  net: { x: 410, width: 66 },
  gross: { x: 480, width: 67 },
} as const;

/**
 * Work out the price without VAT of each item, so that the column adds up to the total at its
 * rate exactly.
 *
 * @param items The items.
 * @param currency The currency of the invoice.
 * @returns The price without VAT of each one, in the same order.
 */
export function netPrices(items: readonly InvoiceItem[], currency: string): number[] {
  const sums = new Map<number, { gross: number; net: number }>();
  return items.map(({ rate, gross }) => {
    const before = sums.get(rate) ?? { gross: 0, net: 0 };
    const sum = roundMoney(before.gross + gross, currency);
    const net = roundMoney(sum - roundMoney((sum * rate) / (100 + rate), currency), currency);
    sums.set(rate, { gross: sum, net });
    return roundMoney(net - before.net, currency);
  });
}

/**
 * Draw an invoice or a credit note. The same record always gives the same document.
 *
 * @param invoice The record, with its VAT lines.
 * @returns The PDF.
 */
export async function renderInvoicePdf(invoice: InvoiceRecord): Promise<Buffer> {
  const content = invoice.content as unknown as InvoiceContent;
  const { locale } = content;
  const t = documentTextsFor(locale);
  const fill = (text: string, values: Record<string, unknown>) =>
    text.replace(/\{(\w+)\}/g, (_match, name: string) => String(values[name] ?? ""));
  const sign = invoice.type === "CREDIT_NOTE" ? -1 : 1;
  const currency = invoice.currency_code;
  const money = (amount: number) => moneyText(amount * sign, currency, locale);
  const percent = (rate: number) =>
    new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(
      rate / 100,
    );
  const day = (value: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
      new Date(`${value}T00:00:00Z`),
    );
  const title = invoice.type === "INVOICE" ? t.invoice : t.creditNote;
  const pdf = await PdfPages.start({
    title: `${title} ${invoice.number}`,
    author: content.seller.name,
    locale,
    date: new Date(`${invoice.issued_on}T00:00:00Z`),
  });

  pdf.write(content.storeName, MARGIN, MARGIN, { width: 240 }, { bold: true, size: 13 });
  pdf.write(title, 300, MARGIN, { width: 247, align: "right" }, { bold: true, size: 17 });
  const facts: [string, string][] = [
    [t.number, invoice.number],
    [t.date, day(invoice.issued_on)],
    [t.order, String(content.orderNumber)],
    [t.orderDate, day(content.orderedOn)],
  ];
  let y = MARGIN + 28;
  for (const [label, value] of facts) {
    pdf.write(label, 300, y, { width: 120, align: "right" }, { color: GREY });
    y = pdf.write(value, 426, y, { width: 121, align: "right" }) + 2;
  }

  const party = (label: string, { name, address, ...rest }: InvoiceParty, x: number, top: number) =>
    [
      name,
      ...address,
      rest.email,
      rest.registrationNumber && `${t.registrationNumber}: ${rest.registrationNumber}`,
      rest.vatNumber && `${t.vatNumber}: ${rest.vatNumber}`,
    ].reduce<number>(
      (at, line, index) =>
        line ? pdf.write(line, x, at + 1, { width: 155 }, { bold: index === 0 }) : at,
      pdf.write(label, x, top, { width: 155 }, { color: GREY }),
    );
  y += 18;
  y =
    Math.max(
      party(t.seller, content.seller, MARGIN, y),
      party(t.buyer, content.buyer, 220, y),
      content.deliveredTo ? party(t.deliveredTo, content.deliveredTo, 392, y) : 0,
    ) + 22;

  if (content.corrects) {
    const { number, issuedOn } = content.corrects;
    const reasons = {
      REFUND: t.refund,
      CANCELLATION: t.cancellation,
      CORRECTION: t.correction,
      ORDER: "",
    };
    y = pdf.write(fill(t.corrects, { number, date: day(issuedOn) }), MARGIN, y, {}, { bold: true });
    y = pdf.write(fill(reasons[invoice.reason], { number: content.orderNumber }), MARGIN, y + 3);
    if (content.comment) y = pdf.write(content.comment, MARGIN, y + 3, { width: WIDTH });
    y += 16;
  }

  if (content.items.length > 0) {
    const heading = (at: number) => {
      const style = { color: GREY, size: 7.5 };
      pdf.write(t.description, COLUMNS.title.x, at, { width: COLUMNS.title.width }, style);
      const end = Math.max(
        ...(
          [
            ["quantity", t.quantity],
            ["unit", t.unitNet],
            ["rate", t.rate],
            ["net", t.net],
            ["gross", t.gross],
          ] as const
        ).map(([name, label]) =>
          pdf.write(
            label,
            COLUMNS[name].x,
            at,
            { width: COLUMNS[name].width, align: "right" },
            style,
          ),
        ),
      );
      pdf.rule(end + 4);
      return end + 11;
    };
    y = heading(y);
    const nets = netPrices(content.items, currency);
    for (const [index, item] of content.items.entries()) {
      const name = item.isShipping ? `${t.shipping}: ${item.title}` : item.title;
      const { width } = COLUMNS.title;
      const height = pdf.heightOf(name, width) + 18;
      const start = pdf.fit(height, y);
      y = start < y ? heading(start) : start;
      const right = (column: keyof typeof COLUMNS, text: string) =>
        pdf.write(text, COLUMNS[column].x, y, { width: COLUMNS[column].width, align: "right" });
      const net = nets[index]!;
      right("quantity", String(item.quantity));
      right("unit", money(roundMoney(net / item.quantity, currency)));
      right("rate", percent(item.rate));
      right("net", money(net));
      right("gross", money(item.gross));
      let end = pdf.write(name, COLUMNS.title.x, y, { width });
      if (item.discount > 0) {
        const discount = fill(t.discount, { amount: money(item.discount) });
        end = pdf.write(discount, COLUMNS.title.x, end, { width }, { color: GREY, size: 7.5 });
      }
      y = end + 6;
    }
    pdf.rule(y);
    y += 12;
  }

  const vat = vatOf(invoice);
  const totals: [string, string, boolean?][] = [
    [
      t.totalNet,
      money(
        roundMoney(
          vat.reduce((sum, line) => sum + line.net, 0),
          currency,
        ),
      ),
    ],
    ...vat.map((line): [string, string] => [
      fill(t.vatAt, { rate: percent(line.rate) }),
      money(line.vat),
    ]),
    [t.totalGross, money(Number(invoice.total)), true],
  ];
  y = pdf.fit(totals.length * 16 + 10, y);
  for (const [label, amount, isTotal] of totals) {
    const style = { bold: isTotal, size: isTotal ? 10.5 : 8.5 };
    pdf.write(label, 286, y, { width: 150, align: "right" }, style);
    y = pdf.write(amount, 440, y, { width: 107, align: "right" }, style) + 4;
  }
  if (content.notes) {
    const height = pdf.heightOf(content.notes, WIDTH);
    pdf.write(content.notes, MARGIN, pdf.fit(height, y + 20), { width: WIDTH });
  }

  return pdf.finish((page, pages) =>
    [`${title} ${invoice.number}`, content.seller.name, fill(t.page, { page, pages })].join(" · "),
  );
}
