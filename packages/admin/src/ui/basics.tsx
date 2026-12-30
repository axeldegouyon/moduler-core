import { LoaderCircle } from "lucide-react";
import { Slot, Tabs as RadixTabs } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";

/** @param names The classes of an element, some of which may not apply. @returns Those that do. */
export const cx = (...names: (string | false | null | undefined)[]): string =>
  names.filter(Boolean).join(" ");

const BUTTONS = {
  primary: "bg-accent text-on-accent border-transparent hover:opacity-90",
  secondary: "bg-surface text-ink border-edge/60 hover:bg-hover",
  danger: "bg-danger text-surface border-transparent hover:opacity-90",
  transparent: "text-ink border-transparent hover:bg-hover",
};

/** A button. With `asChild`, the link inside looks like one. */
export function Button(
  props: ComponentProps<"button"> & {
    variant?: keyof typeof BUTTONS;
    isLoading?: boolean;
    asChild?: boolean;
  },
) {
  const { variant = "secondary", isLoading, asChild, className, children, ...rest } = props;
  const style = cx(
    "inline-flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50",
    BUTTONS[variant],
    className,
  );
  if (asChild) {
    return (
      <Slot.Root className={style} {...rest}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button type="button" className={style} {...rest} disabled={rest.disabled || isLoading}>
      {isLoading && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/** A paragraph. */
export function Text(
  props: ComponentProps<"p"> & { isSmall?: boolean; isStrong?: boolean; isSubtle?: boolean },
) {
  const { isSmall, isStrong, isSubtle, className, ...rest } = props;
  const style = cx(
    isSmall && "text-xs",
    isStrong && "font-medium",
    isSubtle && "text-subtle",
    className,
  );
  return <p className={style || undefined} {...rest} />;
}

/** The name of a field. */
export function Label({ className, ...rest }: ComponentProps<"label">) {
  return <label className={cx("text-sm font-medium", className)} {...rest} />;
}

/** A field of one line. */
export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cx("field", className)} {...rest} />;
}

/** A field of several lines. */
export function Textarea({ className, ...rest }: ComponentProps<"textarea">) {
  return <textarea className={cx("field", className)} {...rest} />;
}

/** A choice in a list. */
export function Select({ className, ...rest }: ComponentProps<"select">) {
  return <select className={cx("field", className)} {...rest} />;
}

/** A box to tick. */
export function Checkbox({ className, ...rest }: ComponentProps<"input">) {
  return (
    <input
      type="checkbox"
      className={cx("accent-accent size-4 shrink-0 cursor-pointer", className)}
      {...rest}
    />
  );
}

/** Turns something on or off. */
export function Switch(
  props: Omit<ComponentProps<"input">, "onChange"> & { onChange: (isOn: boolean) => void },
) {
  const { onChange, className, ...rest } = props;
  return (
    <input
      type="checkbox"
      role="switch"
      onChange={({ target }) => onChange(target.checked)}
      className={cx(
        "bg-edge checked:bg-accent before:bg-surface relative h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full transition-colors before:absolute before:top-0.5 before:left-0.5 before:size-4 before:rounded-full before:transition-transform checked:before:translate-x-4 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...rest}
    />
  );
}

const BADGES = {
  green: "bg-success-soft text-success",
  orange: "bg-warning-soft text-warning",
  red: "bg-danger-soft text-danger",
  blue: "bg-info-soft text-info",
  grey: "bg-neutral-soft text-ink",
};
export type Tone = keyof typeof BADGES;

/** A word that says a state. */
export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={cx(
        "inline-block rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap",
        BADGES[tone],
      )}
    >
      {children}
    </span>
  );
}

/** Parts of a page, of which one is shown. */
export const Tabs = {
  Root: RadixTabs.Root,
  Content: RadixTabs.Content,
  List: ({ className, ...rest }: ComponentProps<typeof RadixTabs.List>) => (
    <RadixTabs.List className={cx("flex flex-wrap gap-1 border-b", className)} {...rest} />
  ),
  Trigger: ({ className, ...rest }: ComponentProps<typeof RadixTabs.Trigger>) => (
    <RadixTabs.Trigger
      className={cx(
        "text-subtle hover:text-ink data-[state=active]:border-accent data-[state=active]:text-ink -mb-px border-b-2 border-transparent px-3 py-1.5 font-medium",
        className,
      )}
      {...rest}
    />
  ),
};
