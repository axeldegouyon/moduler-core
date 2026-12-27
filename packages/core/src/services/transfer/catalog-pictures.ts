import { createHash } from "node:crypto";
import { basename, extname } from "node:path";
import { uploadFilesWorkflow } from "@medusajs/medusa/core-flows";
import type { MedusaContainer } from "@medusajs/framework/types";
import { PICTURE_TYPES, readPicture } from "./picture-files";

/** The address each uploaded picture has, by the digest of its content. */
export type UploadedPictures = Readonly<Record<string, string>>;

/** Uploads the pictures of the products that a file names. */
export class CatalogPictures {
  /** @param container Medusa's container. @param folder The folder of the file. */
  constructor(
    private readonly container: MedusaContainer,
    private readonly folder: string,
  ) {}

  /**
   * Find the address of each picture of a product, uploading those that are new.
   *
   * @param images Addresses, or paths inside this folder.
   * @param known The pictures this product already uploaded.
   * @returns The addresses in the same order, and the uploads to remember.
   * @throws {MedusaError} If a file is missing or outside the folder.
   */
  async publish(
    images: readonly string[],
    known: UploadedPictures = {},
  ): Promise<{ urls: string[]; uploaded: UploadedPictures }> {
    const urls: string[] = [];
    const uploaded: Record<string, string> = {};
    for (const image of images) {
      if (URL.canParse(image)) {
        urls.push(image);
        continue;
      }
      const content = await readPicture(this.folder, image);
      const digest = createHash("sha256").update(content).digest("hex");
      const url = known[digest] ?? uploaded[digest] ?? (await this.upload(image, content));
      uploaded[digest] = url;
      urls.push(url);
    }
    return { urls, uploaded };
  }

  /** @param image Its path. @param content The file. @returns Its public address. */
  private async upload(image: string, content: Buffer): Promise<string> {
    const { result } = await uploadFilesWorkflow(this.container).run({
      input: {
        files: [
          {
            filename: basename(image),
            mimeType: PICTURE_TYPES[extname(image).toLowerCase()]!,
            content: content.toString("base64"),
            access: "public",
          },
        ],
      },
    });
    return result[0].url;
  }
}
