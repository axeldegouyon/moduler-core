import type { AdminTextKey } from "@moduler/languages/admin";
import { ArrowLeft } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { Link } from "react-router";
import type { Loaded } from "./api";
import {
  Badge,
  Button,
  Checkbox,
  cx,
  Input,
  Label,
  Select,
  Switch,
  Text,
  Textarea,
  type Tone,
} from "./basics";
import { useText } from "./text";
import { Drawer, useQuestion } from "./windows";

/** A page of the admin, with its title. */
export function Page(props: {
  title: string;
  /** What it is for, in a sentence. */
  intro?: string;
  /** The list that it belongs to. */
  back?: { to: string; label: string };
  /** What is next to the title, such as a status. */
  mark?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { title, intro, back, mark, actions, children } = props;
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <title>{`${title} · Moduler`}</title>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          {back && (
            <Link to={back.to} className="text-subtle hover:text-ink flex items-center gap-1">
              <ArrowLeft size={14} aria-hidden />
              {back.label}
            </Link>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold break-words">{title}</h1>
            {mark}
          </div>
          {intro && <Text className="text-subtle max-w-3xl">{intro}</Text>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** A block of a page. The one of a list needs no title: the page has it. */
export function Panel(props: { title?: string; actions?: ReactNode; children: ReactNode }) {
  const { title, actions, children } = props;
  const id = useId();
  return (
    <section
      aria-labelledby={title && id}
      className="bg-surface divide-line divide-y rounded-xl border"
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3">
          <h2 id={id} className="text-base font-semibold">
            {title}
          </h2>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
      )}
      {children}
    </section>
  );
}

/** Shows what was loaded, or why it is not there yet. */
export function Ready<T>(props: { of: Loaded<T>; children: (data: T) => ReactNode }) {
  const { data, error } = props.of;
  const { t } = useText();
  if (data) return <>{props.children(data)}</>;
  return (
    <Text className="px-6 py-4" role={error ? "alert" : "status"}>
      {error ?? t("common.loading")}
    </Text>
  );
}

/** What a column shows of each row. */
export interface Column<T> {
  label: string;
  cell: (row: T) => ReactNode;
  /** Whether it holds numbers, which are compared from the right. */
  isNumber?: boolean;
}

/** A table that scrolls sideways on small screens. */
export function DataTable<T extends object | string>(props: {
  columns: (Column<T> | false)[];
  rows: readonly T[];
  empty: string;
  /** What identifies a row; its `id` by default. */
  rowKey?: (row: T) => string;
}) {
  const { rows, empty, rowKey = (row) => (row as unknown as { id: string }).id } = props;
  const columns = props.columns.filter((column) => column !== false);
  if (rows.length === 0) return <Text className="text-subtle px-6 py-4">{empty}</Text>;
  const side = ({ isNumber }: Column<T>) => (isNumber ? "text-right tabular-nums" : "text-left");
  return (
    <div className="overflow-x-auto">
      {/* On a phone the table scrolls: narrower columns would put a word on each line. */}
      <table className="w-full" style={{ minWidth: `${columns.length * 6}rem` }}>
        <thead className="text-subtle border-b text-xs">
          <tr>
            {columns.map((column) => (
              <th
                key={column.label}
                scope="col"
                className={cx("px-3 py-2 font-medium first:pl-6 last:pr-6", side(column))}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-line divide-y">
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td
                  key={column.label}
                  className={cx("px-3 py-2.5 align-top first:pl-6 last:pr-6", side(column))}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Facts, each one with its name. */
export function Facts(props: { facts: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-6 gap-y-2 px-6 py-4">
      {props.facts.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-subtle">{name}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const TONES: Record<Exclude<Tone, "grey">, readonly string[]> = {
  green: [
    "ACTIVE",
    "LIVE",
    "PACKAGE_USED",
    "PUBLISHED",
    "PAID",
    "SENT",
    "DELIVERED",
    "DONE",
    "SUCCEEDED",
    "WON",
    "CONFIRMED",
  ],
  orange: [
    "PREPARING",
    "PENDING",
    "TO_PREPARE",
    "IN_MANUAL_QUEUE",
    "POSTPONED",
    "PAUSED",
    "INVITED",
    "DELAYED",
    "CREDIT_NOTE",
    "UNDER_REVIEW",
    "DRAFT",
    "HELD",
    "WAITING",
    "REQUESTED",
    "ON_HOLD",
  ],
  red: [
    "INCOMPLETE",
    "CANCELLED",
    "FAILED",
    "REJECTED",
    "REFUSED",
    "OPEN",
    "LOST",
    "UNROUTED",
    "NOT_PAID",
  ],
  blue: ["TO_APPLY", "APPROVED", "SUBMITTED", "RECEIVED", "SHIPPED"],
};
const TONE_OF = new Map(
  Object.entries(TONES).flatMap(([tone, codes]) => codes.map((code) => [code, tone as Tone])),
);

/** A status, with a colour that repeats what the word says. */
export function Status({ code }: { code: string }) {
  const { words } = useText();
  return <Badge tone={TONE_OF.get(code) ?? "grey"}>{words(code)}</Badge>;
}

/** Shows whether visitors see something, and turns it on or off. */
export function PublishSwitch(props: {
  /** What it is, for those who cannot see the row. */
  label: string;
  isOn: boolean;
  disabled: boolean;
  onChange: (isOn: boolean) => void;
}) {
  const { label, isOn, ...rest } = props;
  return (
    <div className="flex items-center gap-2">
      <Switch aria-label={label} checked={isOn} {...rest} />
      <Status code={isOn ? "PUBLISHED" : "DRAFT"} />
    </div>
  );
}

/** A choice in a short list. */
export function Choice(props: {
  label: string;
  value: string;
  options: readonly string[];
  /** Names an option; Moduler's own word for its code by default. */
  optionLabel?: (option: string) => string;
  onChange: (value: string) => void;
}) {
  const { words } = useText();
  const { label, value, options, optionLabel = words, onChange } = props;
  return (
    <Select
      aria-label={label}
      value={value}
      className="w-auto"
      onChange={({ target }) => onChange(target.value)}
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {optionLabel(option)}
        </option>
      ))}
    </Select>
  );
}

/** What a form asks. */
export interface Field {
  name: string;
  label: string;
  type?:
    | "text"
    | "email"
    | "url"
    | "number"
    | "date"
    | "datetime-local"
    | "textarea"
    | "select"
    | "checkbox"
    | "file"
    | "password";
  /** For a box to tick, whether it is ticked. */
  value?: string | number | boolean | null;
  options?: readonly string[];
  /** Names an option; Moduler's own word for its code by default. */
  optionLabel?: (option: string) => string;
  required?: boolean;
  hint?: string;
  min?: number;
  max?: number;
  step?: number | "any";
  maxLength?: number;
  /** How many lines a long text shows. */
  rows?: number;
  /** What the browser fills it with; a key must not get a password that it remembers. */
  autoComplete?: string;
}

/** A box to tick, whose name is sent when it is ticked. */
export function CheckField(props: {
  name: string;
  label: string;
  value?: string;
  isChecked: boolean;
  hint?: string;
}) {
  const { name, label, value, isChecked, hint } = props;
  const id = useId();
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
        name={name}
        value={value}
        defaultChecked={isChecked}
        aria-describedby={hint && `${id}-hint`}
        className="mt-0.5"
      />
      <div>
        <Label htmlFor={id}>{label}</Label>
        {hint && (
          <Text id={`${id}-hint`} isSmall isSubtle>
            {hint}
          </Text>
        )}
      </div>
    </div>
  );
}

/** One input of a form, with its name. */
export function FormField({ field }: { field: Field }) {
  const id = useId();
  const { t, words } = useText();
  const { name, label, type = "text", value, options, required = true, hint, ...rest } = field;
  const { optionLabel = words, rows = 4, ...limits } = rest;
  if (type === "checkbox") {
    return <CheckField name={name} label={label} hint={hint} isChecked={value === true} />;
  }
  const shared = {
    id,
    name,
    required,
    defaultValue: typeof value === "boolean" ? undefined : (value ?? undefined),
    "aria-describedby": hint && `${id}-hint`,
  };
  const input = () => {
    if (type === "textarea") {
      return <Textarea {...shared} rows={rows} maxLength={limits.maxLength} />;
    }
    if (type === "file") {
      return <input id={id} name={name} type="file" accept=".csv,text/csv" required={required} />;
    }
    if (type !== "select") return <Input {...shared} {...limits} type={type} />;
    return (
      <Select {...shared}>
        {options!.map((option) => (
          <option key={option} value={option}>
            {optionLabel(option)}
          </option>
        ))}
      </Select>
    );
  };
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>
        {label}
        {!required && <span className="text-subtle font-normal"> {t("common.optional")}</span>}
      </Label>
      {input()}
      {hint && (
        <Text id={`${id}-hint`} isSmall isSubtle>
          {hint}
        </Text>
      )}
    </div>
  );
}

/** A part of a form with a name, whose value React holds. */
export function Labelled(props: {
  label: string;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{props.label}</Label>
      {props.children(id)}
      {props.hint && (
        <Text isSmall isSubtle>
          {props.hint}
        </Text>
      )}
    </div>
  );
}

/** Asks before the tab is closed while something is not saved. */
export function useLeaveWarning(hasChanges: boolean): void {
  useEffect(() => {
    if (!hasChanges) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasChanges]);
}

/** @param form A form. @returns The texts that it holds. An empty one is left out. */
export function formValues(form: HTMLFormElement): Record<string, string> {
  return Object.fromEntries(
    [...new FormData(form)].flatMap(([name, value]) =>
      typeof value === "string" && value.trim() ? [[name, value.trim()]] : [],
    ),
  );
}

/** A button that opens a form on the side. */
export function FormDrawer(props: {
  button: string;
  title: string;
  description?: string;
  fields?: Field[];
  children?: ReactNode;
  submit?: string;
  isPrimary?: boolean;
  disabled?: boolean;
  /** Return false to keep the form open, for example when the change was refused. */
  onSubmit: (values: Record<string, string>, form: HTMLFormElement) => Promise<boolean>;
}) {
  const { button, title, description, fields, children, submit, isPrimary, disabled } = props;
  const [isOpen, setOpen] = useState(false);
  const [isSending, setSending] = useState(false);
  const formId = useId();
  const { t } = useText();
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // A form inside a window of this one is not this one.
    if (event.target !== event.currentTarget) return;
    const form = event.currentTarget;
    setSending(true);
    const isDone = await props.onSubmit(formValues(form), form);
    setSending(false);
    if (isDone) setOpen(false);
  };
  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={setOpen}
      title={title}
      description={description}
      trigger={
        <Button variant={isPrimary ? "primary" : "secondary"} disabled={disabled}>
          {button}
        </Button>
      }
      footer={
        <>
          <Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} isLoading={isSending}>
            {submit ?? t("common.save")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={send} className="flex flex-col gap-4 px-6 py-4">
        {fields?.map((field) => (
          <FormField key={field.name} field={field} />
        ))}
        {children}
      </form>
    </Drawer>
  );
}

/** A button that asks before it does something that cannot be undone. */
export function ConfirmButton(props: {
  button: string;
  title: string;
  description: string;
  disabled?: boolean;
  isDanger?: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  const { button, title, description, disabled, isDanger, onConfirm } = props;
  const ask = useQuestion();
  return (
    <Button
      disabled={disabled}
      onClick={async () => {
        const question = { title, description, confirm: button };
        if (await ask({ ...question, ...(isDanger !== undefined && { isDanger }) })) {
          await onConfirm();
        }
      }}
    >
      {button}
    </Button>
  );
}

/** A text of the admin with a name that is put together, such as `setting.` and its key. */
export const textKey = (key: string): AdminTextKey => key as AdminTextKey;
