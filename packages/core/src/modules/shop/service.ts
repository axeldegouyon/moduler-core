import type { Context, InferTypeOf } from "@medusajs/framework/types";
import { InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils";
import { lockKey } from "../../lib/sql";
import { ShopPicture, ShopText } from "./models";

export type ShopTextRecord = InferTypeOf<typeof ShopText>;

/** What an operator changes in the shop. Null gives back what the theme shows. */
export interface ShopChanges {
  /** By language, then by name. */
  texts: Readonly<Record<string, Readonly<Record<string, string | null>>>>;
  /** The id of a picture of the library, by name. */
  pictures: Readonly<Record<string, string | null>>;
}

/** The words and the pictures that the store shows instead of those of its theme. */
export default class ShopModuleService extends MedusaService({ ShopPicture, ShopText }) {
  /**
   * Change texts and pictures, all of them or none. What is not named stays as it is.
   *
   * @param changes The changes.
   * @param operatorId Who makes them.
   * @param sharedContext Medusa's transaction context.
   */
  @InjectTransactionManager()
  async change(
    { texts, pictures }: ShopChanges,
    operatorId: string,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    await lockKey(sharedContext, "shop");
    for (const [locale, changes] of Object.entries(texts)) {
      const names = Object.keys(changes);
      if (names.length === 0) continue;
      await this.deleteShopTexts({ locale, name: names }, sharedContext);
      await this.createShopTexts(
        kept(changes).map(([name, text]) => ({ name, locale, text, updated_by: operatorId })),
        sharedContext,
      );
    }
    const names = Object.keys(pictures);
    if (names.length === 0) return;
    await this.deleteShopPictures({ name: names }, sharedContext);
    await this.createShopPictures(
      kept(pictures).map(([name, media_id]) => ({ name, media_id, updated_by: operatorId })),
      sharedContext,
    );
  }
}

/** @param changes Changes by name. @returns Those that have a value. */
function kept(changes: Readonly<Record<string, string | null>>): [string, string][] {
  return Object.entries(changes).filter((entry): entry is [string, string] => entry[1] !== null);
}
