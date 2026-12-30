import { type EmailLayout, html, renderText } from "@moduler/contracts/email";

/** The design of the emails of a store whose theme has none: black on white. */
export const plainLayout: EmailLayout = (email) => {
  const link = ({ label, url }: { label: string; url: string }) =>
    html`<p><a href="${url}">${label}</a></p>`;
  return html`<!doctype html>
    <html lang="${email.locale}" dir="${email.direction}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width" />
        <title>${email.subject}</title>
      </head>
      <body style="max-width:600px;margin:0 auto;padding:24px;font:16px/1.5 Arial,sans-serif">
        ${renderText(email.text)}
        ${email.parcels.map(({ label, url }) => (url ? link({ label, url }) : html`<p>${label}</p>`))}
        ${email.items.map(({ title, quantity }) => html`<p>${quantity} × ${title}</p>`)}
        ${email.button && link(email.button)} ${email.legalLinks.map(link)}
        <p>${email.store.name}</p>
      </body>
    </html>`;
};
