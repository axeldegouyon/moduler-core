import { defineStoreConfig } from "@modulerjs/config";
import { cdnContract } from "@modulerjs/cdn-testkit";
import { describe, expect, it } from "vitest";
import { cloudfront } from "./index.js";
import { CloudFrontCdn } from "./server.js";

const SECRET = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
const config = defineStoreConfig(
  {
    id: "sample",
    theme: "linen",
    defaultRegion: "fr",
    defaultLocale: "fr",
    locales: ["fr"],
    regions: [
      {
        id: "fr",
        name: "France",
        currency: "eur",
        countries: ["fr"],
        defaultLocale: "fr",
        vatRates: { fr: 20 },
      },
    ],
  },
  [cloudfront],
  {
    STORE_DOMAIN: "shop.test",
    STORE_CDN_ADAPTER_KEY: "cloudfront",
    STORE_CDN_CLOUDFRONT_DISTRIBUTION_ID: "EDFDVBD6EXAMPLE",
  },
);

/** A CloudFront that keeps the requests it accepts. */
class FakeCloudFront {
  readonly requests: { request: Request; body: string }[] = [];
  answer: () => Promise<Response> = async () => new Response("<Invalidation/>", { status: 201 });

  http = async (request: Request): Promise<Response> => {
    const response = await this.answer();
    if (response.ok) this.requests.push({ request, body: await request.text() });
    return response;
  };

  readonly cdn = new CloudFrontCdn(
    {
      config,
      env: { CLOUDFRONT_ACCESS_KEY_ID: "AKIDEXAMPLE", CLOUDFRONT_SECRET_ACCESS_KEY: SECRET },
    },
    this.http as unknown as typeof fetch,
  );
}

const refusal = (status: number, code: string) => async () =>
  new Response(`<ErrorResponse><Error><Code>${code}</Code></Error></ErrorResponse>`, { status });
const ANSWERS = {
  // CloudFront says "wait" with the status of a wrong request.
  busy: refusal(400, "TooManyInvalidationsInProgress"),
  refused: refusal(403, "AccessDenied"),
  silent: () => Promise.reject(new Error(`no route, key ${SECRET}`)),
};

describe("CloudFrontCdn", () => {
  const contract = cdnContract(() => {
    const service = new FakeCloudFront();
    return {
      cdn: service.cdn,
      hasForgotten: () => service.requests.some(({ body }) => body.includes("<Path>/*</Path>")),
      fail: (how) => {
        service.answer = ANSWERS[how];
      },
      secrets: [SECRET, "AKIDEXAMPLE"],
    };
  });
  for (const { name, run } of contract) it(name, run);

  it("signs one path for everything, each time with a new reference", async () => {
    const service = new FakeCloudFront();
    await service.cdn.purge();
    await service.cdn.purge();
    const [first, second] = service.requests as [
      (typeof service.requests)[0],
      (typeof service.requests)[0],
    ];
    expect(first.request.url).toBe(
      "https://cloudfront.amazonaws.com/2020-05-31/distribution/EDFDVBD6EXAMPLE/invalidation",
    );
    expect(first.request.method).toBe("POST");
    expect(first.request.headers.get("authorization")).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/us-east-1\/cloudfront\/aws4_request, /,
    );
    expect(first.body).toContain("<Quantity>1</Quantity>");
    const referenceOf = (body: string) => /<CallerReference>(.+)<\/CallerReference>/.exec(body)![1];
    // CloudFront ignores a request whose reference it has already seen.
    expect(referenceOf(first.body)).not.toBe(referenceOf(second.body));
  });
});
