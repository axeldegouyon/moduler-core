import { Search as SearchIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import { type KeyboardEvent, useEffect, useId, useState } from "react";
import { useNavigate } from "react-router";
import { useSession, useStore } from "../account/session";
import { menuWith } from "./menu";
import { Button, cx, textKey, useApi, useText } from "../ui";

/** What the server found. */
interface Found {
  results: { kind: "ORDER" | "CUSTOMER" | "PRODUCT"; id: string; label: string }[];
}

const FOLDERS = { ORDER: "orders", CUSTOMER: "customers", PRODUCT: "products" };
/** The server is asked once the operator stops writing for this long. */
const DELAY_MS = 200;
const SHORTEST = 2;

/** @param text What is written. @returns It, once it no longer changes. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

/** Finds an order, a customer, a product or a page of the admin, from anywhere. */
export function Search() {
  const { t, words } = useText();
  const { mayRead } = useSession();
  const { features } = useStore();
  const navigate = useNavigate();
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState(0);
  const settled = useSettled(text.trim());
  const isLong = settled.length >= SHORTEST;
  const { data } = useApi<Found>(
    isOpen && isLong ? `search?q=${encodeURIComponent(settled)}` : null,
  );

  useEffect(() => {
    const open = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);

  const wanted = text.trim().toLowerCase();
  const pages = menuWith(features)
    .flatMap((section) => section.pages)
    .filter(({ area }) => mayRead(area))
    .map(({ to, label }) => ({ to, label: t(textKey(label)), about: t("search.page") }))
    .filter(({ label }) => wanted && label.toLowerCase().includes(wanted));
  const found = (wanted && isLong ? (data?.results ?? []) : []).map((one) => ({
    to: `/${FOLDERS[one.kind]}/${one.id}`,
    label: one.label,
    about: words(one.kind),
  }));
  const rows = [...found, ...pages];
  const current = Math.min(chosen, rows.length - 1);

  const go = (to: string) => {
    setOpen(false);
    setText("");
    navigate(to);
  };
  const press = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && rows.length > 0) {
      event.preventDefault();
      setChosen((current + step + rows.length) % rows.length);
    }
    if (event.key === "Enter" && rows[current]) go(rows[current].to);
  };
  return (
    <Dialog.Root open={isOpen} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button className="text-subtle w-full justify-start sm:w-72">
          <SearchIcon size={16} aria-hidden />
          {t("common.search")}
          <kbd className="ml-auto text-xs" aria-hidden>
            Ctrl K
          </kbd>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="animate-appear fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="bg-surface animate-appear fixed top-[12vh] left-1/2 z-40 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border shadow-xl"
        >
          <Dialog.Title className="sr-only">{t("common.search")}</Dialog.Title>
          <input
            type="search"
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls={`${id}-list`}
            aria-activedescendant={rows[current] && `${id}-${current}`}
            aria-label={t("search.label")}
            placeholder={t("search.label")}
            value={text}
            maxLength={100}
            className="w-full border-b bg-transparent px-4 py-3 text-base outline-none"
            onKeyDown={press}
            onChange={({ target }) => {
              setText(target.value);
              setChosen(0);
            }}
          />
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label={t("search.results")}
            className="max-h-96 overflow-y-auto"
          >
            {rows.map(({ to, label, about }, index) => (
              <li
                key={to}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === current}
                className={cx(
                  "flex cursor-pointer items-center justify-between gap-4 px-4 py-2",
                  index === current && "bg-hover",
                )}
                onMouseMove={() => setChosen(index)}
                onClick={() => go(to)}
              >
                <span className="min-w-0 truncate">{label}</span>
                <span className="text-subtle text-xs">{about}</span>
              </li>
            ))}
          </ul>
          <p role="status" className="text-subtle px-4 py-3 empty:hidden">
            {wanted && settled === text.trim() && data && rows.length === 0 && t("search.none")}
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
