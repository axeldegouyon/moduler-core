import { Button } from "@medusajs/ui";
import { useId } from "react";

/** @param file A file. @returns Its content in base64. */
export async function toBase64(file: File): Promise<string> {
  const reader = new FileReader();
  await new Promise((resolve, reject) => {
    reader.onload = resolve;
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return (reader.result as string).split(",")[1] ?? "";
}

/** A button that asks for files of the computer. */
export function FileButton(props: {
  button: string;
  /** The kinds of files, as the `accept` of an input. */
  accept: string;
  isMultiple?: boolean;
  isRunning?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => Promise<unknown>;
}) {
  const id = useId();
  return (
    <>
      <input
        id={id}
        type="file"
        multiple={props.isMultiple}
        accept={props.accept}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={({ target }) => {
          const files = [...(target.files ?? [])];
          // The same file can then be chosen again, after an error for example.
          target.value = "";
          if (files.length > 0) void props.onFiles(files);
        }}
      />
      <Button
        size="small"
        variant="secondary"
        type="button"
        isLoading={props.isRunning}
        disabled={props.disabled}
        onClick={() => document.getElementById(id)?.click()}
      >
        {props.button}
      </Button>
    </>
  );
}
