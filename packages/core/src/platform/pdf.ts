import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import PDFDocument from "pdfkit";

export const MARGIN = 48;
const PAGE_WIDTH = 595.28;
export const WIDTH = PAGE_WIDTH - 2 * MARGIN;
/** Under this height starts the footer. */
const BOTTOM = 770;
export const GREY = "#595959";
const BLACK = "#1a1a1a";
const SIZE = 8.5;

interface TextStyle {
  bold?: boolean;
  size?: number;
  color?: string;
}

let fonts: Promise<{ regular: Buffer; bold: Buffer }> | undefined;

/** @returns The fonts of the documents, which write every European language. */
function loadFonts() {
  const require = createRequire(import.meta.url);
  const read = (name: string) => readFile(require.resolve(`dejavu-fonts-ttf/ttf/${name}.ttf`));
  fonts ??= Promise.all([read("DejaVuSans"), read("DejaVuSans-Bold")]).then(([regular, bold]) => ({
    regular,
    bold,
  }));
  return fonts;
}

/** An A4 document that is written from top to bottom. */
export class PdfPages {
  readonly #doc: PDFKit.PDFDocument;
  readonly #file: Promise<Buffer>;

  /** @param doc The document. */
  private constructor(doc: PDFKit.PDFDocument) {
    this.#doc = doc;
    this.#file = new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
    });
  }

  /**
   * Start a document. The same content with the same date always gives the same file.
   *
   * @param about Its title, its author, its language and its date.
   * @returns The document, on its first page.
   */
  static async start(about: {
    title: string;
    author: string;
    locale: string;
    date: Date;
  }): Promise<PdfPages> {
    const { regular, bold } = await loadFonts();
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 0 },
      bufferPages: true,
      font: null as never,
      lang: about.locale,
      info: { Title: about.title, Author: about.author, CreationDate: about.date },
    });
    doc.registerFont("regular", regular);
    doc.registerFont("bold", bold);
    return new PdfPages(doc);
  }

  /**
   * Write a text.
   *
   * @param text The text.
   * @param x Where it starts, from the left.
   * @param y Where it starts, from the top.
   * @param options Its width and its alignment.
   * @param style How it looks.
   * @returns Where the next line starts.
   */
  write(
    text: string,
    x: number,
    y: number,
    options: PDFKit.Mixins.TextOptions = {},
    style: TextStyle = {},
  ): number {
    this.#doc
      .font(style.bold ? "bold" : "regular")
      .fontSize(style.size ?? SIZE)
      .fillColor(style.color ?? BLACK)
      .text(text, x, y, options);
    return this.#doc.y;
  }

  /** @param text A text. @param width Its width. @returns The height it takes. */
  heightOf(text: string, width: number): number {
    return this.#doc.font("regular").fontSize(SIZE).heightOfString(text, { width });
  }

  /** @param y Where to draw a line across the page. */
  rule(y: number): void {
    this.#doc
      .moveTo(MARGIN, y)
      .lineTo(PAGE_WIDTH - MARGIN, y)
      .lineWidth(0.5)
      .strokeColor("#c4c4c4")
      .stroke();
  }

  /** @param x Its left side. @param y Its top. @param size Its side. Draws an empty box. */
  box(x: number, y: number, size: number): void {
    this.#doc.rect(x, y, size, size).lineWidth(0.8).strokeColor(BLACK).stroke();
  }

  /** @param height What must fit. @param y Where it would start. @returns Where it starts. */
  fit(height: number, y: number): number {
    if (y + height <= BOTTOM) return y;
    this.#doc.addPage();
    return MARGIN;
  }

  /**
   * Write the footer of every page, and close the document.
   *
   * @param footer Gives the footer of a page, from its number and how many there are.
   * @returns The file.
   */
  finish(footer: (page: number, pages: number) => string): Promise<Buffer> {
    const { start, count } = this.#doc.bufferedPageRange();
    for (let index = 0; index < count; index++) {
      this.#doc.switchToPage(start + index);
      const options = { width: WIDTH, align: "center" as const };
      this.write(footer(index + 1, count), MARGIN, 800, options, { size: 7, color: GREY });
    }
    this.#doc.end();
    return this.#file;
  }
}
