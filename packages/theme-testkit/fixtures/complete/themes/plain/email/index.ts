import { type EmailLayout, html, renderText } from "@modulerjs/config/email";

const layout: EmailLayout = (email) =>
  html`<!doctype html>
    <html lang="${email.locale}" dir="${email.direction}">
      <head>
        <title>${email.subject}</title>
      </head>
      <body>
        ${renderText(email.text)}
        ${[...email.parcels, ...email.legalLinks, ...(email.button ? [email.button] : [])].map(
          ({ label, url }) => (url ? html`<a href="${url}">${label}</a>` : html`<p>${label}</p>`),
        )}
        ${email.items.map(({ title, quantity }) => html`<p>${quantity} × ${title}</p>`)}
        <p>${email.store.name} ${email.store.company}</p>
      </body>
    </html>`;
export default layout;
