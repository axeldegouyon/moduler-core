import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize, sep } from "node:path";
import { AwsClient } from "aws4fetch";
import { defineJob } from "./queue.js";

/** Deletes files once what named them is gone. The storage can be another server, so it is a job. */
export const deleteFiles = defineJob<{ keys: string[] }>("delete-files", { tries: 30 });

/** Where the pictures of the store are. */
export interface FileStore {
  /** Where the browsers read the files. */
  readonly url: string;
  /**
   * Keep a file.
   *
   * @param key Its name, such as `media/abc.webp`.
   * @param content What it holds.
   * @param contentType What it is.
   * @returns Its address, for everyone.
   */
  save(key: string, content: Buffer, contentType: string): Promise<string>;
  /** @throws If the file is not there. */
  read(key: string): Promise<Buffer>;
  /** Delete files. One that is not there is not an error. */
  remove(keys: readonly string[]): Promise<void>;
}

/** Keeps the files in a folder, which the server serves itself. */
export class LocalFiles implements FileStore {
  /** @param folder The folder. @param url Its address. */
  constructor(
    readonly folder: string,
    readonly url: string,
  ) {}

  /** @inheritdoc */
  async save(key: string, content: Buffer): Promise<string> {
    const path = this.#pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
    return `${this.url}/${key}`;
  }

  /** @inheritdoc */
  read(key: string): Promise<Buffer> {
    return readFile(this.#pathOf(key));
  }

  /** @inheritdoc */
  async remove(keys: readonly string[]): Promise<void> {
    await Promise.all(keys.map((key) => rm(this.#pathOf(key), { force: true })));
  }

  /** @param key The name of a file. @returns Its path, which never leaves the folder. */
  #pathOf(key: string): string {
    const path = normalize(join(this.folder, key));
    if (!path.startsWith(normalize(this.folder) + sep)) throw new Error("This is not a file name");
    return path;
  }
}

/** The bucket of a store. */
export interface BucketOptions {
  bucket: string;
  region: string;
  endpoint: string;
  /** The address that the visitors read. */
  publicUrl: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Keeps the files in a bucket that speaks the language of Amazon S3. */
export class BucketFiles implements FileStore {
  readonly #client: AwsClient;
  readonly #address: string;
  readonly url: string;

  /** @param options The bucket and its keys. */
  constructor(options: BucketOptions) {
    const { accessKeyId, secretAccessKey, region, endpoint, bucket } = options;
    this.#client = new AwsClient({ accessKeyId, secretAccessKey, region, service: "s3" });
    this.url = options.publicUrl.replace(/\/$/, "");
    this.#address = `${endpoint.replace(/\/$/, "")}/${bucket}`;
  }

  /** @inheritdoc */
  async save(key: string, content: Buffer, contentType: string): Promise<string> {
    await this.#call(key, {
      method: "PUT",
      body: new Uint8Array(content),
      headers: {
        "content-type": contentType,
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
    return `${this.url}/${key}`;
  }

  /** @inheritdoc */
  async read(key: string): Promise<Buffer> {
    const response = await this.#call(key, { method: "GET" });
    return Buffer.from(await response.arrayBuffer());
  }

  /** @inheritdoc */
  async remove(keys: readonly string[]): Promise<void> {
    await Promise.all(keys.map((key) => this.#call(key, { method: "DELETE" })));
  }

  /** @param key The name of a file. @param init What to do with it. @returns The answer. */
  async #call(key: string, init: RequestInit): Promise<Response> {
    const response = await this.#client.fetch(`${this.#address}/${key}`, {
      ...init,
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok || (init.method === "DELETE" && response.status === 404)) return response;
    throw new Error(`The bucket refused a file (${response.status})`);
  }
}
