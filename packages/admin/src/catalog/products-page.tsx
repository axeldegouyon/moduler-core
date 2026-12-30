import { Link, useNavigate } from "react-router";
import { useSession, useStore } from "../account/session";
import type { Category, ProductList } from "../server";
import {
  DataTable,
  FormDrawer,
  ListSearch,
  Page,
  Pager,
  Panel,
  post,
  PublishSwitch,
  Ready,
  Text,
  useAction,
  useApi,
  useList,
  useText,
} from "../ui";

/** @param stock The units that are left; null when nobody counts them. */
function Stock({ stock }: { stock: number | null }) {
  const { t } = useText();
  if (stock === null) return t("products.notCounted");
  return <span className={stock <= 0 ? "text-danger font-medium" : undefined}>{stock}</span>;
}

/** Every product, with what is left of it. */
export function ProductsPage() {
  const { t } = useText();
  const navigate = useNavigate();
  const { mayWrite } = useSession();
  const { default_locale, product_kinds: kinds } = useStore();
  const list = useList();
  const loaded = useApi<ProductList>(`products?${list.query}`);
  const { data } = useApi<{ categories: Category[] }>("categories");
  const categories = data?.categories ?? [];
  const { isRunning, run } = useAction(loaded.reload);
  const isEditor = mayWrite("products");
  const create = async ({ title, kind }: Record<string, string>) => {
    let id = "";
    const isDone = await run(async () => {
      const texts = { [default_locale]: { title } };
      ({ id } = await post<{ id: string }>("products", { texts, kind }));
    }, t("products.created"));
    if (isDone) navigate(`/products/${id}`);
    return isDone;
  };
  return (
    <Page
      title={t("menu.products")}
      actions={
        isEditor && (
          <FormDrawer
            isPrimary
            button={t("products.create")}
            title={t("products.create")}
            description={t("products.createText")}
            fields={[
              { name: "title", label: t("common.name"), maxLength: 200 },
              ...(kinds.length > 1
                ? [
                    {
                      ...{ name: "kind", label: t("products.kind"), type: "select" as const },
                      options: kinds.map(({ name }) => name),
                      optionLabel: (name: string) =>
                        kinds.find((one) => one.name === name)?.title ?? name,
                    },
                  ]
                : []),
            ]}
            submit={t("common.continue")}
            onSubmit={create}
          />
        )
      }
    >
      <Panel>
        <ListSearch
          list={list}
          label={t("products.search")}
          choices={[
            { name: "status", label: t("common.status"), options: ["PUBLISHED", "DRAFT"] },
            {
              ...{ name: "category_id", label: t("products.category") },
              options: categories.map(({ id }) => id),
              optionLabel: (id) => categories.find((one) => one.id === id)?.name ?? id,
            },
          ]}
        />
        <Ready of={loaded}>
          {({ products, count }) => (
            <>
              <DataTable
                rows={products}
                empty={t("products.none")}
                columns={[
                  {
                    label: t("common.product"),
                    cell: ({ id, title, image, variants }) => (
                      <div className="flex items-center gap-3">
                        {image ? (
                          <img
                            src={image}
                            alt=""
                            loading="lazy"
                            className="size-10 rounded-md object-cover"
                          />
                        ) : (
                          <span className="bg-page size-10 rounded-md" />
                        )}
                        <div>
                          <Link to={`/products/${id}`} className="link">
                            {title}
                          </Link>
                          <Text isSmall isSubtle>
                            {variants.length > 1
                              ? t("products.variants", { count: variants.length })
                              : variants[0]?.sku}
                          </Text>
                        </div>
                      </div>
                    ),
                  },
                  {
                    label: t("common.status"),
                    cell: ({ id, title, status }) => (
                      <PublishSwitch
                        label={title}
                        isOn={status === "PUBLISHED"}
                        disabled={isRunning || !isEditor}
                        onChange={(isOn) =>
                          void run(
                            () => post(`products/${id}`, { status: isOn ? "PUBLISHED" : "DRAFT" }),
                            t(isOn ? "publish.on" : "publish.off"),
                          )
                        }
                      />
                    ),
                  },
                  {
                    label: t("products.stock"),
                    isNumber: true,
                    cell: ({ stock }) => <Stock stock={stock} />,
                  },
                  {
                    label: t("products.sold"),
                    isNumber: true,
                    cell: ({ sold_recently }) => sold_recently,
                  },
                ]}
              />
              <Pager list={list} count={count} />
            </>
          )}
        </Ready>
      </Panel>
    </Page>
  );
}
