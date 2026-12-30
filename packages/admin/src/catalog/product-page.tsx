import { useNavigate, useParams } from "react-router";
import { useSession, useStore } from "../account/session";
import { Slot } from "../modules";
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
  locales: string[];
}

/** Where a product is in the shop, and its VAT. */
function ProductSettings(props: { answer: Answer; isEditor: boolean; save: SaveProduct }) {
  const { answer, isEditor, save } = props;
  const { product } = answer;
  const { t, words } = useText();
  const { data } = useApi<{ categories: Category[] }>("categories");
  const paths = pathsOf(data?.categories ?? []);
  const submit = (values: Record<string, string>) =>
    save({
      handle: values.handle,
      vat_class: values.vat_class,
      category_ids: paths.flatMap(({ id }) => (`category:${id}` in values ? [id] : [])),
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
        const { product, locales } = answer;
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
                  description={t("productPage.deleteText")}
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
              <div className="flex min-w-0 flex-col gap-4">
                <ProductSettings answer={answer} isEditor={isEditor} save={save} />
                <Slot name="product" {...{ product, isEditor, save }} />
              </div>
            </div>
          </Page>
        );
      }}
    </Ready>
  );
}
