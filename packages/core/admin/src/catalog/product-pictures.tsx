import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { MediaPicker } from "../content/media";
import type { Product } from "../server";
import type { SaveProduct } from "./product-texts";
import { Button, Panel, Text, useText } from "../ui";

/** The pictures of a product, in the order in which the shop shows them. */
export function ProductPictures(props: {
  product: Product;
  isEditor: boolean;
  isRunning: boolean;
  save: SaveProduct;
}) {
  const { product, isEditor, isRunning, save } = props;
  const { t } = useText();
  const ids = product.media.map(({ id }) => id);
  const change = (next: string[]) => save({ media_ids: next }, t("productPage.picturesSaved"));
  /** @param index A picture. @param step Where it goes from there. */
  const move = (index: number, step: 1 | -1) => {
    const next = ids.filter((_, place) => place !== index);
    next.splice(index + step, 0, ids[index]!);
    void change(next);
  };
  return (
    <Panel
      title={t("productPage.pictures")}
      actions={
        isEditor && (
          <MediaPicker
            button={t("productPage.addPicture")}
            onChoose={({ id }) => void change([...ids.filter((one) => one !== id), id])}
          />
        )
      }
    >
      {ids.length === 0 ? (
        <Text isSubtle className="px-6 py-4">
          {t("media.none")}
        </Text>
      ) : (
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-4 px-6 py-4">
          {product.media.map(({ id, url, name }, index) => (
            <li key={id} className="flex min-w-0 flex-col gap-1">
              <img
                src={url}
                alt=""
                loading="lazy"
                className="bg-page aspect-square w-full rounded-lg object-contain"
              />
              <Text isSmall className="truncate" title={name}>
                {name}
              </Text>
              {isEditor && (
                <div className="flex gap-1">
                  <Button
                    disabled={index === 0 || isRunning}
                    aria-label={t("productPage.moveBefore", { name })}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowLeft size={14} aria-hidden />
                  </Button>
                  <Button
                    disabled={index === ids.length - 1 || isRunning}
                    aria-label={t("productPage.moveAfter", { name })}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowRight size={14} aria-hidden />
                  </Button>
                  <Button
                    disabled={isRunning}
                    aria-label={t("common.removeOne", { name })}
                    onClick={() => void change(ids.filter((one) => one !== id))}
                  >
                    <X size={14} aria-hidden />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
