import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import {
  Button,
  DataTable,
  Input,
  ListSearch,
  Page,
  Pager,
  Panel,
  post,
  Ready,
  useAction,
  useApi,
  useLeaveWarning,
  useList,
  useSession,
} from "@moduler/sdk/admin";
import type { StockList } from "./answers.ts";
import { useText } from "./text.ts";

/** How many units of each variant the store has, which can be counted again all at once. */
export default function StockPage() {
  const { t } = useText();
  const { mayWrite } = useSession();
  const list = useList();
  const loaded = useApi<StockList>(`product-physical/stock?${list.query}`);
  /** What was typed in, by variant. An empty text is a variant that nobody counts. */
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const { isRunning, run } = useAction(() => {
    setTyped({});
    loaded.reload();
  });
  const changed = Object.entries(typed);
  useLeaveWarning(changed.length > 0);
  const save = (event: FormEvent) => {
    event.preventDefault();
    const levels = changed.map(([variant_id, text]) => ({
      ...{ variant_id, on_hand: text.trim() === "" ? null : Number(text) },
    }));
    void run(() => post("product-physical/stock", { levels }), t("stock.saved"));
  };
  return (
    <Page title={t("menu.stock")} intro={t("stock.intro")}>
      <Panel>
        <ListSearch list={list} label={t("stock.search")} />
        <Ready of={loaded}>
          {({ levels, count }) => (
            <form onSubmit={save} className="divide-line divide-y">
              <DataTable
                rows={levels}
                rowKey={({ variant_id }) => variant_id}
                empty={t("products.none")}
                columns={[
                  {
                    label: t("common.product"),
                    cell: ({ product_id, product_title }) => (
                      <Link to={`/products/${product_id}`} className="link">
                        {product_title}
                      </Link>
                    ),
                  },
                  { label: t("products.sku"), cell: ({ sku }) => sku ?? "–" },
                  {
                    label: t("stock.reserved"),
                    isNumber: true,
                    cell: ({ reserved }) => reserved,
                  },
                  {
                    label: t("products.available"),
                    isNumber: true,
                    cell: ({ on_hand, reserved }) =>
                      on_hand === null ? t("products.notCounted") : on_hand - reserved,
                  },
                  {
                    label: t("stock.onHand"),
                    cell: ({ variant_id, on_hand, sku, product_title }) => (
                      <Input
                        type="number"
                        min={0}
                        step={1}
                        disabled={!mayWrite("product-physical/stock")}
                        aria-label={t("stock.countOf", { name: sku ?? product_title })}
                        className="max-w-32"
                        value={typed[variant_id] ?? on_hand ?? ""}
                        onChange={({ target }) =>
                          setTyped((all) => ({ ...all, [variant_id]: target.value }))
                        }
                      />
                    ),
                  },
                ]}
              />
              {changed.length > 0 && (
                <div className="bg-surface sticky bottom-0 flex justify-end gap-2 px-6 py-3">
                  <Button onClick={() => setTyped({})}>{t("common.cancel")}</Button>
                  <Button type="submit" variant="primary" isLoading={isRunning}>
                    {t("stock.save", { count: changed.length })}
                  </Button>
                </div>
              )}
              <Pager list={list} count={count} />
            </form>
          )}
        </Ready>
      </Panel>
    </Page>
  );
}
