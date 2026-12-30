import { describe, expect, it } from "vitest";
import { type EmailText, html, renderText } from "./email.js";

describe("html", () => {
  it("escapes every text, and keeps the HTML it made", () => {
    const name = html`<b>${"<Anna & co>"}</b>`;
    expect(String(html`<p title="${'"x"'}">${name}${null}${false}${0}</p>`)).toBe(
      '<p title="&quot;x&quot;"><b>&lt;Anna &amp; co&gt;</b>0</p>',
    );
    expect(String(html`${["<", html`<br />`]}`)).toBe("&lt;<br />");
  });
});

describe("renderText", () => {
  it("writes the marks, the lists and the line breaks", () => {
    const text: EmailText[] = [
      {
        type: "paragraph",
        content: ["Hello\n<you>, ", { type: "strong", content: ["read"] }, " ", LINK],
      },
      {
        type: "list",
        isOrdered: false,
        items: [["one"], [{ type: "emphasis", content: ["two"] }]],
      },
      { type: "list", isOrdered: true, items: [["three"]] },
    ];
    expect(String(renderText(text, { link: "color:red" })).replace(/>\n\s*</g, "><")).toBe(
      '<p style="">Hello<br />&lt;you&gt;, <strong>read</strong> ' +
        '<a href="https://example.com/?a=1&amp;b=2" style="color:red">this</a></p>' +
        '<ul style=""><li>one</li><li><em>two</em></li></ul><ol style=""><li>three</li></ol>',
    );
  });
});

const LINK = { type: "link", url: "https://example.com/?a=1&b=2", content: ["this"] } as const;
