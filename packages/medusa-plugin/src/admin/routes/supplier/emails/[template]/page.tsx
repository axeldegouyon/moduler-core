import { useParams } from "react-router-dom";
import { useApi } from "../../../../lib/api";
import { EmailEditor, type EmailForm } from "../../../../lib/email-editor";
import { Ready } from "../../../../lib/ui";

/** Changes the words of an email. */
export default function EmailPage() {
  const { template = "" } = useParams();
  const loaded = useApi<{ email: EmailForm }>(`emails/${template}`);
  return <Ready of={loaded}>{({ email }) => <EmailEditor key={template} form={email} />}</Ready>;
}
