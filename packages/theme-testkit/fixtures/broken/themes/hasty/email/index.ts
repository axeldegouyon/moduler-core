import { type EmailLayout, html } from "@modulerjs/config/email";

/** Forgets everything but the subject. */
const layout: EmailLayout = ({ subject }) => html`<title>${subject}</title>`;
export default layout;
