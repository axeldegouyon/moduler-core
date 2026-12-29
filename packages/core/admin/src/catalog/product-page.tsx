import { useNavigate, useParams } from "react-router";
import { useSession, useStore } from "../account/session";
import type { Category, Product } from "../server";
import { ProductPictures } from "./product-pictures";
import { ProductClaims, ProductSafety } from "./product-safety";
import { type SaveProduct, ProductTexts } from "./product-texts";
import { ProductVariants } from "./product-variants";
import { SearchPanel } from "./search-texts";
import { pathsOf } from "./tree";
import {
  CheckField,
  ConfirmButton,
  Facts,
  FormDrawer,
  Page,
  Panel,
  post,
  PublishSwitch,
  Ready,
  remove,
  useAction,
  useApi,
  useText,
} from "../ui";

interface Answer {
  product: Product;
  /** How many customers receive it again and again. */
  subscribers: number;
  locales: string[];
  /** How many days before a payment the store warns the customer. */
  notice_days: number;
}

/** @param text Intervals that someone typed. @returns The numbers; the server checks them. */
const parseIntervals = (text = "") =>
  text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);

/** Where a product is in the shop, its VAT and its subscription. */
function ProductSettings(props: { answer: Answer; isEditor: boolean; save: SaveProduct }) {
  const { answer, isEditor, save } = props;
  const { product, subscribers, notice_days: days } = answer;
  const { t, words } = useText();
  const { flags } = useStore();
  const { data } = useApi<{ categories: Category[] }>("categories");
  const paths = pathsOf(data?.categories ?? []);
  const intervals = product.subscription_intervals;
  const submit = (values: Record<string, string>) =>
    save({
      handle: values.handle,
      vat_class: values.vat_class,
      category_ids: paths.flatMap(({ id }) => (`category:${id}` in values ? [id] : [])),
      // Without the subscriptions, what was offered is kept for the day they come back.
      ...(flags.subscriptions && { subscription_intervals: parseIntervals(values.intervals) }),
    });
  return (
    <Panel
      title={t("productPage.settings")}
      actions={
        isEditor &&
        data && (
          <FormDrawer
            button={t("common.edit")}
            title={t("productPage.settings")}
            fields={[
              {
                ...{ name: "vat_class", label: t("productPage.vat"), type: "select" },
                ...{ options: ["NORMAL", "REDUCED", "ZERO"], value: product.vat_class },
                hint: t("productPage.vatHint"),
              },
              ...(flags.subscriptions
                ? [
                    {
                      ...{ name: "intervals", label: t("productSubscription.intervals") },
                      ...{ value: intervals.join(", "), required: false },
                      hint: t("productSubscription.intervalsHint", { days }),
                    },
                  ]
                : []),
              {
                ...{ name: "handle", label: t("productPage.handle"), value: product.handle },
                ...{ maxLength: 100, hint: t("productPage.handleHint") },
              },
            ]}
            onSubmit={submit}
          >
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 font-medium">{t("menu.categories")}</legend>
              {paths.map(({ id, path }) => (
                <CheckField
                  key={id}
                  name={`category:${id}`}
                  label={path}
                  isChecked={product.category_ids.includes(id)}
                />
              ))}
            </fieldset>
          </FormDrawer>
        )
      }
    >
      <Facts
        facts={[
          [
            t("menu.categories"),
            paths
              .filter(({ id }) => product.category_ids.includes(id))
              .map(({ path }) => path)
              .join(", ") || "–",
          ],
          [t("productPage.vat"), words(product.vat_class)],
          [
            t("productSubscription.title"),
            !flags.subscriptions
              ? t("productSubscription.disabled")
              : intervals.map((every) => t("subscriptions.days", { days: every })).join(", ") ||
                t("productSubscription.none"),
          ],
          ...(subscribers > 0 ? [[t("productPage.subscribers"), subscribers] as const] : []),
          [t("productPage.handle"), product.handle],
        ]}
      />
    </Panel>
  );
}

/** Everything about a product. */
export function ProductPage() {
  const { t } = useText();
  const { id } = useParams();
  const navigate = useNavigate();
  const { mayWrite } = useSession();
  const { default_locale } = useStore();
  const loaded = useApi<Answer>(`products/${id}`);
  const { isRunning, run } = useAction(loaded.reload);
  const removal = useAction(() => navigate("/products"));
  const isEditor = mayWrite("products");
  const save: SaveProduct = (changes, success = t("productPage.saved")) =>
    run(() => post(`products/${id}`, changes), success);
  return (
    <Ready of={loaded}>
      {(answer) => {
        const { product, locales, subscribers } = answer;
        const title = product.texts[default_locale]?.title ?? product.handle;
        const isOn = product.status === "PUBLISHED";
        const shared = { product, locales, isEditor, save };
        return (
          <Page
            title={title}
            back={{ to: "/products", label: t("menu.products") }}
            mark={
              <PublishSwitch
                label={title}
                isOn={isOn}
                disabled={isRunning || !isEditor}
                onChange={(next) =>
                  void save(
                    { status: next ? "PUBLISHED" : "DRAFT" },
                    t(next ? "publish.on" : "publish.off"),
                  )
                }
              />
            }
            actions={
              isEditor && (
                <ConfirmButton
                  button={t("common.delete")}
                  title={t("productPage.delete")}
                  description={
                    subscribers > 0
                      ? t("productPage.deleteSubscribed", { count: subscribers })
                      : t("productPage.deleteText")
                  }
                  disabled={removal.isRunning}
                  onConfirm={() =>
                    removal.run(() => remove(`products/${id}`), t("productPage.deleted"))
                  }
                />
              )
            }
          >
            <div className="grid items-start gap-4 xl:grid-cols-[1fr_22rem]">
              <div className="flex min-w-0 flex-col gap-4">
                <ProductTexts {...shared} />
                <ProductPictures {...shared} isRunning={isRunning} />
                <ProductVariants {...shared} />
                <SearchPanel
                  kind="products"
                  locales={locales}
                  texts={product.texts}
                  isEditor={isEditor}
                  save={(texts) => save({ texts }, t("seo.saved"))}
                />
                <ProductSafety {...shared} />
                <ProductClaims {...shared} onDone={loaded.reload} />
              </div>
              <ProductSettings answer={answer} isEditor={isEditor} save={save} />
            </div>
          </Page>
        );
      }}
    </Ready>
  );
}
