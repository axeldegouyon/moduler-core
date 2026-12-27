import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MedusaContainer } from "@medusajs/framework/types";
import { PictureFiles } from "../picture-files";

const BUCKET = "https://pictures.example.com/shop";

describe("PictureFiles", () => {
  const getAsBuffer = jest.fn((key: string) =>
    key.includes("lost") ? Promise.reject(new Error("no file")) : Promise.resolve(Buffer.from(key)),
  );
  const container = { resolve: () => ({ getAsBuffer }) } as unknown as MedusaContainer;
  let root: string;
  let pictures: PictureFiles;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "pictures-"));
    pictures = new PictureFiles(container, root, "shop-pictures", BUCKET);
  });
  afterEach(() => jest.restoreAllMocks());

  it("copies those of the server and of the bucket, and leaves the other addresses", async () => {
    const fetched = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("from the bucket"));
    const local = await pictures.fromUrl("http://localhost/static/1767000000000-red%20mug.png");
    expect(getAsBuffer).toHaveBeenLastCalledWith("1767000000000-red mug.png");
    expect(local).toMatch(/^shop-pictures\/red-mug-[0-9a-f]{12}\.png$/);
    const remote = await pictures.fromUrl(`${BUCKET}/mug.WEBP`);
    expect(remote).toMatch(/^shop-pictures\/mug-[0-9a-f]{12}\.webp$/);
    expect(await readFile(join(root, remote), "utf8")).toBe("from the bucket");
    const other = "https://example.com/mug.png";
    expect(await pictures.fromUrl(other)).toBe(other);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(pictures.missing).toEqual([]);
  });

  it("names those that it cannot read", async () => {
    jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("", { status: 404 }));
    const url = `${BUCKET}/gone.png`;
    expect(await pictures.fromUrl(url)).toBe(url);
    expect(await pictures.fromStorage("lost.webp")).toBeNull();
    expect(pictures.missing).toEqual(["gone.png", "lost.webp"]);
  });
});
