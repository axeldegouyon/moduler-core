import type { EmailInline, EmailText } from "@moduler/contracts/email";

const BULLET = /^\s*[-*]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;
/** Bold, italic, or a link to a web or an email address. */
const MARK =
  /\*\*(?<strong>[^*]+)\*\*|\*(?<emphasis>[^*\s](?:[^*]*[^*\s])?)\*|\[(?<label>[^\]]+)\]\((?<url>(?:https?:\/\/|mailto:)[^\s(){}]+)\)/g;

/**
 * Read what an operator wrote: paragraphs separated by an empty line, lists, `**bold**`,
 * `*italic*` and `[links](https://…)`. Anything else, HTML too, is plain text.
 *
 * @param body The text.
 * @returns Its parts.
 */
export function parseText(body: string): EmailText[] {
  return body
    .trim()
    .split(/\r?\n\s*\n/)
    .filter((block) => block.trim())
    .map((block): EmailText => {
      const lines = block.trim().split(/\r?\n/);
      for (const [sign, isOrdered] of [
        [BULLET, false],
        [NUMBER, true],
      ] as const) {
        if (!lines.every((line) => sign.test(line))) continue;
        return {
          type: "list",
          isOrdered,
          items: lines.map((line) => parseLine(line.replace(sign, ""))),
        };
      }
      return { type: "paragraph", content: parseLine(lines.join("\n")) };
    });
}

/** @param line A line. @returns Its parts. */
function parseLine(line: string): EmailInline[] {
  const parts: EmailInline[] = [];
  let end = 0;
  for (const found of line.matchAll(MARK)) {
    if (found.index > end) parts.push(line.slice(end, found.index));
    end = found.index + found[0].length;
    const { strong, emphasis, label, url } = found.groups!;
    if (strong) parts.push({ type: "strong", content: parseLine(strong) });
    else if (emphasis) parts.push({ type: "emphasis", content: parseLine(emphasis) });
    else parts.push({ type: "link", url: url!, content: [label!] });
  }
  if (end < line.length) parts.push(line.slice(end));
  return parts;
}

/**
 * Change every plain text of an email, and leave its marks as they are. The values of an email
 * are put in this way, so that what a visitor typed is never read as a mark.
 *
 * @param text The parts of the email.
 * @param change Changes a text; null leaves out the paragraph or the line of a list it is in.
 * @returns The new parts.
 */
export function mapText(
  text: readonly EmailText[],
  change: (words: string) => string | null,
): EmailText[] {
  const inline = (parts: readonly EmailInline[]): EmailInline[] | null => {
    const changed = parts.map((part): EmailInline | null => {
      if (typeof part === "string") return change(part);
      const content = inline(part.content);
      return content && { ...part, content };
    });
    return changed.includes(null) ? null : (changed as EmailInline[]);
  };
  return text.flatMap((part): EmailText[] => {
    if (part.type === "paragraph") {
      const content = inline(part.content);
      return content ? [{ ...part, content }] : [];
    }
    const items = part.items.flatMap((item) => {
      const changed = inline(item);
      return changed ? [changed] : [];
    });
    return items.length > 0 ? [{ ...part, items }] : [];
  });
}

/** @param parts Parts of a line. @returns Them, for a mailbox that shows no HTML. */
function plainLine(parts: readonly EmailInline[]): string {
  return parts
    .map((part) => {
      if (typeof part === "string") return part;
      const words = plainLine(part.content);
      return part.type === "link" ? `${words} (${part.url.replace(/^mailto:/, "")})` : words;
    })
    .join("");
}

/** @param text The parts of an email. @returns Its paragraphs, for a mailbox that shows no HTML. */
export function plainText(text: readonly EmailText[]): string[] {
  return text.map((part) =>
    part.type === "paragraph"
      ? plainLine(part.content)
      : part.items
          .map((item, index) => `${part.isOrdered ? `${index + 1}.` : "-"} ${plainLine(item)}`)
          .join("\n"),
  );
}
