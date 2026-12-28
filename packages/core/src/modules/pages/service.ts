import type { Context, InferTypeOf } from "@medusajs/framework/types";
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from "@medusajs/framework/utils";
import { languageOf } from "@moduler/languages";
import { lockKey, sql } from "../../lib/sql";
import { Page, PageMedia, PageText } from "./models";

export type PageRecord = InferTypeOf<typeof Page>;
type PageTextRecord = InferTypeOf<typeof PageText>;
type PageType = PageRecord["type"];

/** A page in one language, as an operator writes it. */
export interface PageTextInput {
  path: string;
  title: string;
  description: string;
  content: string;
  seo_title: string | null;
  seo_description: string | null;
}

/** A whole page, as an operator saves it. */
export interface PageInput {
  type: PageType;
  status: PageRecord["status"];
  role: string | null;
  tags: string[];
  hero_media_id: string | null;
  /** When it was first shown, for a page that comes from another store; now by default. */
  published_at?: Date;
  /** By language. */
  texts: Readonly<Record<string, PageTextInput>>;
  /** Every picture it shows. */
  mediaIds: string[];
}

/** The pages that operators write in the admin. */
export default class PagesModuleService extends MedusaService({ Page, PageMedia, PageText }) {
  /**
   * Create a page, or replace it with all its languages.
   *
   * @param input The whole page.
   * @param operatorId Who saves it.
   * @param known The page to replace, and when the operator opened it.
   * @param sharedContext Medusa's transaction context.
   * @returns The id of the page. Read it after the transaction, which still sees the old texts.
   * @throws {MedusaError} If someone else saved the page meanwhile, or an address is taken.
   */
  @InjectTransactionManager()
  async savePage(
    input: PageInput,
    operatorId: string,
    known?: { id: string; updatedAt: string },
    @MedusaContext() sharedContext: Context = {},
  ): Promise<string> {
    // One page at a time: roles and addresses are shared by all of them.
    await lockKey(sharedContext, "pages");
    const { texts, mediaIds, ...values } = input;
    const current = known && (await this.retrievePage(known.id, WITH_TEXTS, sharedContext));
    if (current && current.updated_at.getTime() !== new Date(known.updatedAt).getTime()) {
      throw new MedusaError(
        MedusaError.Types.CONFLICT,
        "Someone else changed this page: reload it first",
      );
    }
    await this.assertFree(texts, known?.id, sharedContext);
    if (
      current &&
      isNeeded(current) &&
      (input.status !== "PUBLISHED" || input.role !== current.role)
    ) {
      throw needed();
    }
    if (input.role) {
      const [holder] = await this.listPages({ role: input.role }, {}, sharedContext);
      if (holder && holder.id !== known?.id && input.status !== "PUBLISHED" && isNeeded(holder)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "A published page has this use: publish this one to replace it",
        );
      }
      // Written at once: the ORM would give the role to the new page before it frees it.
      await sql(
        sharedContext,
        "update page set role = null, updated_at = now() where role = ? and id <> ?",
        [input.role, known?.id ?? ""],
      );
    }
    const isShown = input.status === "PUBLISHED";
    const row = {
      ...values,
      updated_by: operatorId,
      published_at: input.published_at ?? current?.published_at ?? (isShown ? new Date() : null),
    };
    const page = current
      ? // Written even when only a text changed, so that `updated_at` follows the whole page.
        await this.updatePages(
          { id: current.id, ...row, updated_at: new Date() } as never,
          sharedContext,
        )
      : await this.createPages({ ...row, created_by: operatorId }, sharedContext);
    const { id } = page as unknown as PageRecord;
    await this.replaceTexts(id, current?.texts ?? [], texts, sharedContext);
    await this.deletePageMedias({ page_id: id }, sharedContext);
    if (mediaIds.length > 0) {
      await this.createPageMedias(
        mediaIds.map((media_id) => ({ page_id: id, media_id })),
        sharedContext,
      );
    }
    return id;
  }

  /**
   * Delete a page with its texts.
   *
   * @param id The page.
   * @param sharedContext Medusa's transaction context.
   * @throws {MedusaError} If the store needs it.
   */
  @InjectTransactionManager()
  async removePage(id: string, @MedusaContext() sharedContext: Context = {}): Promise<void> {
    await lockKey(sharedContext, "pages");
    if (isNeeded(await this.retrievePage(id, {}, sharedContext))) throw needed();
    await this.deletePages(id, sharedContext);
  }

  /** Refuse an address that another page has in the same language, whatever the country. */
  private async assertFree(
    texts: PageInput["texts"],
    pageId: string | undefined,
    sharedContext: Context,
  ): Promise<void> {
    for (const [locale, { path }] of Object.entries(texts)) {
      const language = languageOf(locale);
      const same = await this.listPageTexts({ path }, {}, sharedContext);
      if (same.some((row) => row.page_id !== pageId && languageOf(row.locale) === language)) {
        throw new MedusaError(
          MedusaError.Types.DUPLICATE_ERROR,
          `Another page (${locale}) has the address "${path}"`,
        );
      }
    }
  }

  /** Write each language, and count the versions of what customers agree to. */
  private async replaceTexts(
    pageId: string,
    before: readonly PageTextRecord[],
    texts: PageInput["texts"],
    sharedContext: Context,
  ): Promise<void> {
    const removed = before.filter(({ locale }) => !texts[locale]).map(({ id }) => id);
    if (removed.length > 0) await this.deletePageTexts(removed, sharedContext);
    for (const [locale, text] of Object.entries(texts)) {
      const known = before.find((row) => row.locale === locale);
      if (!known) {
        await this.createPageTexts(
          { ...text, page_id: pageId, locale, written_at: new Date() },
          sharedContext,
        );
        continue;
      }
      const isRewritten = known.title !== text.title || known.content !== text.content;
      await this.updatePageTexts(
        {
          id: known.id,
          ...text,
          ...(isRewritten && { version: known.version + 1, written_at: new Date() }),
        },
        sharedContext,
      );
    }
  }
}

const WITH_TEXTS = { relations: ["texts"] };

/** @param page A page. @returns Whether the store has nothing else for what it uses it for. */
function isNeeded({ role, status }: Pick<PageRecord, "role" | "status">): boolean {
  return role !== null && status === "PUBLISHED";
}

/** @returns The refusal of what would leave the store without one of its pages. */
function needed(): MedusaError {
  return new MedusaError(
    MedusaError.Types.INVALID_DATA,
    "The store needs this page: publish another one with the same use first",
  );
}
