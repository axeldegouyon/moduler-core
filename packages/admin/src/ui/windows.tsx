import { X } from "lucide-react";
import { AlertDialog, Dialog } from "radix-ui";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "./basics";
import { useText } from "./text";

const VEIL = "fixed inset-0 z-40 bg-black/40 animate-appear";
const FIELDS = "input:not([type=hidden]), select, textarea";

/** @param event A window that opens. Its first field is ready to be typed in, not its button that closes. */
function focusFirstField(event: Event): void {
  const field = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(FIELDS);
  if (!field) return;
  event.preventDefault();
  field.focus();
}

/** A panel that opens on the side of the page. */
export function Drawer(props: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** The button that opens it, unless something else does. */
  trigger?: ReactNode;
  title: string;
  description?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { isOpen, onOpenChange, trigger, title, description, footer, children } = props;
  const { t } = useText();
  return (
    <Dialog.Root open={isOpen} onOpenChange={onOpenChange}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className={VEIL} />
        <Dialog.Content
          {...(!description && { "aria-describedby": undefined })}
          onOpenAutoFocus={focusFirstField}
          className="bg-surface animate-slide-in fixed inset-y-0 right-0 z-40 flex w-full max-w-xl flex-col shadow-xl sm:inset-y-2 sm:right-2 sm:rounded-xl sm:border"
        >
          <div className="flex items-start justify-between gap-4 border-b px-6 py-4">
            <div>
              <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
              {description && (
                <Dialog.Description className="text-subtle mt-1">{description}</Dialog.Description>
              )}
            </div>
            <Dialog.Close aria-label={t("common.close")} className="text-subtle hover:text-ink p-1">
              <X size={18} aria-hidden />
            </Dialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t px-6 py-3">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** What the operator is asked before something happens. */
export interface Question {
  title: string;
  description: string;
  /** The button that says yes. */
  confirm: string;
  /** Whether it takes something away; yes by default. */
  isDanger?: boolean;
}

const QuestionContext = createContext((_question: Question) => Promise.resolve(false));

/** @returns A function that asks something, and tells whether the operator agreed. */
export const useQuestion = () => useContext(QuestionContext);

/** Asks the questions of the pages, one at a time. */
export function QuestionProvider({ children }: { children: ReactNode }) {
  const { t } = useText();
  const [question, setQuestion] = useState<Question | null>(null);
  const answer = useRef<(isSure: boolean) => void>(() => undefined);
  const ask = useCallback((next: Question) => {
    // One that is still open is answered no.
    answer.current(false);
    setQuestion(next);
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
    });
  }, []);
  const reply = useMemo(
    () => (isSure: boolean) => {
      answer.current(isSure);
      answer.current = () => undefined;
      setQuestion(null);
    },
    [],
  );
  return (
    <QuestionContext value={ask}>
      {children}
      <AlertDialog.Root open={question !== null} onOpenChange={(isOpen) => !isOpen && reply(false)}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className={VEIL} />
          <AlertDialog.Content className="bg-surface animate-appear fixed top-1/2 left-1/2 z-40 w-[calc(100vw-2rem)] max-w-md -translate-1/2 rounded-xl border p-6 shadow-xl">
            <AlertDialog.Title className="text-base font-semibold">
              {question?.title}
            </AlertDialog.Title>
            <AlertDialog.Description className="text-subtle mt-2">
              {question?.description}
            </AlertDialog.Description>
            <div className="mt-6 flex justify-end gap-2">
              <AlertDialog.Cancel asChild>
                <Button>{t("common.cancel")}</Button>
              </AlertDialog.Cancel>
              <Button
                variant={question?.isDanger === false ? "primary" : "danger"}
                onClick={() => reply(true)}
              >
                {question?.confirm}
              </Button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </QuestionContext>
  );
}
