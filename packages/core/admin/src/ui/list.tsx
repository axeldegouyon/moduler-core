import { type FormEvent, useState } from "react";
import { useSearchParams } from "react-router";
import { Button, Input, Label } from "./basics";
import { Choice, formValues } from "./components";
import { useText } from "./text";

const PAGE = 50;
const ALL = "ALL";

/** What is searched in a list, and the page of it that is shown. */
export interface List {
  /** What the server is asked. */
  query: string;
  limit: number;
  offset: number;
  /** @param name A part of the search. @returns What it is now. */
  value: (name: string) => string;
  /** Search something else; an empty text no longer counts. */
  search: (changes: Readonly<Record<string, string>>) => void;
  setOffset: (offset: number) => void;
}

/**
 * Keep the search of a list in the address of the page, so that the operator finds it again when
 * they come back from one of its rows.
 *
 * @param defaults What is searched before the operator says something.
 * @returns The list.
 */
export function useList(defaults: Readonly<Record<string, string>> = {}): List {
  const [params, setParams] = useSearchParams();
  const offset = Number(params.get("offset")) || 0;
  const asked = { ...defaults, ...Object.fromEntries(params) };
  const said = Object.entries(asked).filter(([, value]) => value !== "" && value !== ALL);
  const change = (changes: Readonly<Record<string, string>>) =>
    setParams((current) => {
      const next = { ...Object.fromEntries(current), ...changes };
      const isNeeded = ([name, value]: [string, string]) => value !== (defaults[name] ?? "");
      return Object.fromEntries(Object.entries(next).filter(isNeeded));
    });
  return {
    query: new URLSearchParams([...said, ["limit", `${PAGE}`]]).toString(),
    limit: PAGE,
    offset,
    value: (name) => asked[name] ?? "",
    search: (changes) => change({ ...changes, offset: "" }),
    setOffset: (next) => change({ offset: next > 0 ? `${next}` : "" }),
  };
}

/**
 * Keep the search of a list that is inside a window: it starts again each time.
 *
 * @param limit How many rows a page has.
 * @returns The list, whose text is `q`.
 */
export function useWindowList(limit: number): List {
  const [text, setText] = useState("");
  const [offset, setOffset] = useState(0);
  return {
    query: new URLSearchParams({
      ...(text && { q: text }),
      ...{ limit: `${limit}`, offset: `${offset}` },
    }).toString(),
    ...{ limit, offset, setOffset },
    value: (name) => (name === "q" ? text : ""),
    search: ({ q = "" }) => {
      setText(q);
      setOffset(0);
    },
  };
}

/** The fields that search a list. What is chosen counts at once, a text once it is sent. */
export function ListSearch(props: {
  list: List;
  /** What can be typed in. */
  label: string;
  /** What can be chosen, by its name in the search. */
  choices?: readonly {
    name: string;
    label: string;
    options: readonly string[];
    optionLabel?: (option: string) => string;
  }[];
  /** Whether two days can be searched between. */
  hasDays?: boolean;
  /** The name of the text in the search. */
  textName?: string;
}) {
  const { list, label, choices = [], hasDays, textName = "q" } = props;
  const { t, words } = useText();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    list.search({ [textName]: formValues(event.currentTarget)[textName] ?? "" });
  };
  return (
    <form role="search" onSubmit={submit} className="flex flex-wrap items-end gap-3 px-6 py-3">
      <Input
        // Another address of the page, such as the one before, shows its own text.
        key={list.value(textName)}
        name={textName}
        type="search"
        maxLength={200}
        defaultValue={list.value(textName)}
        aria-label={label}
        placeholder={label}
        className="max-w-72"
      />
      {choices.map(({ name, label: about, options, optionLabel = words }) => (
        <Choice
          key={name}
          label={about}
          value={list.value(name) || ALL}
          options={[ALL, ...options]}
          optionLabel={(option) =>
            option === ALL ? t("common.allOf", { label: about }) : optionLabel(option)
          }
          onChange={(value) => list.search({ [name]: value === ALL ? "" : value })}
        />
      ))}
      {hasDays &&
        (["from", "to"] as const).map((name) => (
          <Label key={name} className="flex items-center gap-2">
            {t(`common.${name}`)}
            <Input
              type="date"
              className="w-auto"
              value={list.value(name)}
              onChange={({ target }) => list.search({ [name]: target.value })}
            />
          </Label>
        ))}
      <Button type="submit">{t("common.search")}</Button>
    </form>
  );
}

/** Buttons to the previous and next page of a list. */
export function Pager(props: {
  list: Pick<List, "offset" | "limit" | "setOffset">;
  count: number;
}) {
  const { count } = props;
  const { offset, limit, setOffset } = props.list;
  const { t } = useText();
  if (count <= limit && offset === 0) return null;
  const last = Math.min(offset + limit, count);
  return (
    <div className="flex items-center justify-between px-6 py-3">
      <p>{t("common.range", { from: Math.min(offset + 1, count), to: last, count })}</p>
      <div className="flex gap-2">
        <Button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
          {t("common.previous")}
        </Button>
        <Button disabled={offset + limit >= count} onClick={() => setOffset(offset + limit)}>
          {t("common.next")}
        </Button>
      </div>
    </div>
  );
}
