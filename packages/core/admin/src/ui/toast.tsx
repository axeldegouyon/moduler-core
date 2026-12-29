import { X } from "lucide-react";
import { Toast } from "radix-ui";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { useText } from "./text";

/** How long a message stays, in milliseconds. An error takes longer to read. */
const SHOWN_MS = { success: 4000, error: 10_000 };

interface Message {
  id: number;
  kind: "success" | "error";
  text: string;
}

const ToastContext = createContext({
  success: (_text: string) => undefined as void,
  error: (_text: string) => undefined as void,
});

/** @returns What tells the operator how something ended. */
export const useToast = () => useContext(ToastContext);

let lastId = 0;

/** Shows short messages above the page, which a screen reader says too. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useText();
  const [messages, setMessages] = useState<Message[]>([]);
  const add = useCallback((kind: Message["kind"], text: string) => {
    lastId += 1;
    const message = { id: lastId, kind, text };
    setMessages((shown) => [...shown.slice(-3), message]);
  }, []);
  const toast = useMemo(
    () => ({
      success: (text: string) => add("success", text),
      error: (text: string) => add("error", text),
    }),
    [add],
  );
  return (
    <ToastContext value={toast}>
      <Toast.Provider label={t("common.message")}>
        {children}
        {messages.map(({ id, kind, text }) => (
          <Toast.Root
            key={id}
            type={kind === "error" ? "foreground" : "background"}
            duration={SHOWN_MS[kind]}
            onOpenChange={() => setMessages((shown) => shown.filter((one) => one.id !== id))}
            className={`bg-surface animate-appear flex items-start gap-3 rounded-lg border border-l-4 p-3 shadow-lg ${kind === "error" ? "border-l-danger" : "border-l-success"}`}
          >
            <Toast.Description className="min-w-0 flex-1 break-words">{text}</Toast.Description>
            <Toast.Close aria-label={t("common.close")} className="text-subtle hover:text-ink">
              <X size={16} aria-hidden />
            </Toast.Close>
          </Toast.Root>
        ))}
        <Toast.Viewport className="fixed bottom-4 left-4 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2" />
      </Toast.Provider>
    </ToastContext>
  );
}
