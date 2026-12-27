import { useParams } from "react-router-dom";
import { useApi } from "../../../../lib/ui/api";
import { EmailEditor, type EmailForm } from "../../../../lib/editor/email-editor";
import { Ready } from "../../../../lib/ui/components";

/** Changes the words of an email. */
export default function EmailPage() {
  const { template = "" } = useParams();
  const loaded = useApi<{ email: EmailForm }>(`emails/${template}`);
  return <Ready of={loaded}>{({ email }) => <EmailEditor key={template} form={email} />}</Ready>;
}
