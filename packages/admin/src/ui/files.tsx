import { useRef } from "react";
import { Button } from "./basics";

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

/** @param form A form with a file. @returns The text of the file. */
export const fileText = (form: HTMLFormElement): Promise<string> =>
  (new FormData(form).get("file") as File).text();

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
  const { button, accept, isMultiple, isRunning, disabled, onFiles } = props;
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple={isMultiple}
        accept={accept}
        hidden
        onChange={({ target }) => {
          const files = [...(target.files ?? [])];
          // The same file can then be chosen again, after an error for example.
          target.value = "";
          if (files.length > 0) void onFiles(files);
        }}
      />
      <Button isLoading={isRunning} disabled={disabled} onClick={() => input.current?.click()}>
        {button}
      </Button>
    </>
  );
}
