import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { PictureFiles, readPicture } from "./pictures.js";

let root: string;
let pictures: PictureFiles;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pictures-"));
  const read = async (key: string) => {
    if (key.includes("lost")) throw new Error("no file");
    return Buffer.from(key);
  };
  pictures = new PictureFiles({ read } as never, root, "shop-pictures");
});
afterEach(() => rm(root, { recursive: true }));

it("copies the pictures of the store, and leaves the addresses of other sites", async () => {
  const copy = (file_key: string | null, name: string, url = "https://example.com/mug.png") =>
    pictures.copy({ file_key, name, url });
  const path = (await copy("media/1.webp", "red mug.png"))!;
  expect(path).toMatch(/^shop-pictures\/red-mug-[0-9a-f]{12}\.webp$/);
  expect((await readPicture(root, path)).toString()).toBe("media/1.webp");
  // A picture that was exported once does not get a second mark.
  expect(await copy("media/1.webp", path.slice(path.indexOf("/") + 1))).toBe(path);
  expect(await copy(null, "mug.png")).toBe("https://example.com/mug.png");
  expect(await copy("media/lost.webp", "lost.png")).toBeNull();
  expect(pictures.missing).toEqual(["lost.png"]);
  expect(await readFile(join(root, path), "utf8")).toBe("media/1.webp");
});

it("reads no picture outside of the folder of the file", async () => {
  for (const path of ["../secret.png", "/etc/hostname", "gone.png", "."]) {
    await expect(readPicture(root, path)).rejects.toThrow("not next to the file");
  }
});
