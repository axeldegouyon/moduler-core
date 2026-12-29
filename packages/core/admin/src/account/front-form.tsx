import { type FormEvent, type ReactNode, useState } from "react";
import { Button, type Field, FormField, formValues, Text } from "../ui";

/** A form outside of the admin. What goes wrong is said above its button. */
export function FrontForm(props: {
  fields: Field[];
  submit: string;
  children?: ReactNode;
  onSubmit: (values: Record<string, string>) => Promise<unknown>;
}) {
  const { fields, submit, children, onSubmit } = props;
  const [error, setError] = useState<string | null>(null);
  const [isSending, setSending] = useState(false);
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      await onSubmit(formValues(event.currentTarget));
    } catch (problem) {
      setError((problem as Error).message);
    }
    setSending(false);
  };
  return (
    <form onSubmit={send} className="flex flex-col gap-4">
      {fields.map((field) => (
        <FormField key={field.name} field={field} />
      ))}
      {error && (
        <Text role="alert" className="text-danger">
          {error}
        </Text>
      )}
      <Button type="submit" variant="primary" isLoading={isSending}>
        {submit}
      </Button>
      {children}
    </form>
  );
}
