import { defineWidgetConfig } from "@medusajs/admin-sdk";
import { Button, Container, Drawer, Text, usePrompt } from "@medusajs/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, useAction, useApi } from "../lib/ui/api";
import { DataTable, Pager, PublishSwitch, Ready } from "../lib/ui/components";
import { SearchField } from "../lib/ui/log-search";
import { useText } from "../lib/ui/text";

const PAGE = 20;

interface ProductRow {
  id: string;
  title: string;
  status: string;
}

/** The products, each with the switch that shows it in the store or hides it. */
function ProductSwitches() {
  const { t } = useText();
  const prompt = usePrompt();
  const queries = useQueryClient();
  const [text, setText] = useState("");
  const [offset, setOffset] = useState(0);
  const query = new URLSearchParams({
    fields: "id,title,status",
    order: "title",
    limit: String(PAGE),
    offset: String(offset),
    ...(text && { q: text }),
  });
  const loaded = useApi<{ products: ProductRow[]; count: number }>(`/admin/products?${query}`);
  const { isRunning, run } = useAction(() => {
    loaded.reload();
    // The list of Medusa, behind.
    void queries.invalidateQueries({ queryKey: ["products"] });
  });

  /** @param product A product. @returns Whether the operator agrees to end its subscriptions. */
  const agrees = async ({ id, title }: ProductRow) => {
    const { subscribers } = await api<{ subscribers: number }>(`products/${id}/subscription`);
    if (subscribers === 0) return true;
    return prompt({
      title,
      description: t("publish.subscribers", { count: subscribers }),
      confirmText: t("publish.turnOff"),
      cancelText: t("common.cancel"),
    });
  };
  const turn = async (product: ProductRow, isOn: boolean) => {
    if (!isOn && !(await agrees(product))) return;
    await run(
      () =>
        api(`/admin/products/${product.id}`, {
          method: "POST",
          body: { status: isOn ? "published" : "draft" },
        }),
      t(isOn ? "publish.on" : "publish.off"),
    );
  };

  return (
    <>
      <SearchField
        label={t("publish.search")}
        onSearch={(value) => {
          setText(value);
          setOffset(0);
        }}
      />
      <Ready of={loaded}>
        {({ products, count }) => (
          <>
            <DataTable
              rows={products}
              empty={t("publish.none")}
              columns={[
                { label: t("publish.search"), cell: ({ title }) => title },
                {
                  label: t("common.status"),
                  cell: (product) => (
                    <PublishSwitch
                      label={product.title}
                      isOn={product.status === "published"}
                      disabled={isRunning}
                      onChange={(isOn) => void turn(product, isOn)}
                    />
                  ),
                },
              ]}
            />
            <Pager offset={offset} limit={PAGE} count={count} onChange={setOffset} />
          </>
        )}
      </Ready>
    </>
  );
}

/** Opens the switches of the products, above the list of Medusa, which has no place in its rows. */
export default function ProductSwitchesWidget() {
  const { t } = useText();
  return (
    <Container className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
      <Text size="small">{t("publish.text")}</Text>
      <Drawer>
        <Drawer.Trigger asChild>
          <Button size="small" variant="secondary">
            {t("publish.open")}
          </Button>
        </Drawer.Trigger>
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>{t("publish.open")}</Drawer.Title>
            <Drawer.Description>{t("publish.text")}</Drawer.Description>
          </Drawer.Header>
          <Drawer.Body className="overflow-y-auto p-0">
            <ProductSwitches />
          </Drawer.Body>
        </Drawer.Content>
      </Drawer>
    </Container>
  );
}

export const config = defineWidgetConfig({ zone: "product.list.after" });
