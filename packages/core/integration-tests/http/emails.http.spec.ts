import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import catalog from "../app/catalog.json";
import { adminHeaders, APP, eventually, getRuntime, MODULES, seedStore, TEST_ENV } from "./helpers";

const folder = mkdtempSync(join(tmpdir(), "moduler-emails-"));

medusaIntegrationTestRunner({
  cwd: APP,
  medusaConfigFile: APP,
  env: TEST_ENV,
  testSuite: ({ api, getContainer }) => {
    let config: object;
    beforeEach(async () => {
      await seedStore(getContainer(), catalog, {
        modules: [...MODULES, { family: "email", name: "sandbox", settings: { folder } }],
      });
      ({ config } = await adminHeaders(getContainer(), true, "MANAGER"));
    });
    afterEach(() => rmSync(join(folder, "emails"), { recursive: true, force: true }));
    afterAll(() => rmSync(folder, { recursive: true, force: true }));

    const path = "/admin/moduler/emails";
    const words = {
      locale: "en",
      subject: "Thank you for order {order_number}",
      body: "Hi {first_name},\n\nOrder **{order_number}** costs {total_text}.",
      action: "See it",
    };
    const post = (rest: string, body: object, headers = config) =>
      api.post(`${path}/${rest}`, body, { ...headers, validateStatus: () => true });
    const read = async () => (await api.get(`${path}/order_placed`, config)).data.email;
    /** @returns The emails that left, as their readers see them without HTML. */
    const sent = () =>
      readdirSync(join(folder, "emails"))
        .filter((name) => name.endsWith(".txt"))
        .map((name) => readFileSync(join(folder, "emails", name), "utf8"));
    const order = async (locale: string, key: string) =>
      (await getRuntime(getContainer())).emails.send({
        template: "order_placed",
        to: "shopper@example.com",
        locale,
        idempotencyKey: key,
        data: { order_number: 7, first_name: "Anna", total_text: "10 €" },
      });

    it("sends the words of the operator, in their language only", async () => {
      expect((await post("order_placed", { ...words, updated_at: null })).status).toBe(200);
      await order("en", "one");
      await order("fr", "two");
      const [english, french] = sent().sort((a) => (a.includes("Thank you for order 7") ? -1 : 1));
      expect(english).toContain("Hi Anna,\n\nOrder 7 costs 10 €.");
      expect(french).toContain("Subject: Votre commande 7");

      const { emails } = (await api.get(path, config)).data;
      expect(emails).toHaveLength(22);
      expect(emails[0]).toMatchObject({ template: "order_placed", changed: ["en"] });
      expect(emails[0].subject).toBe(words.subject);
    });

    it("goes back to the default words", async () => {
      const usual = await read();
      expect(usual.texts.en).toMatchObject({
        updated_at: null,
        subject: usual.texts.en.default.subject,
      });
      await post("order_placed", { ...words, updated_at: null });
      const { updated_at } = (await read()).texts.en;
      await api.delete(`${path}/order_placed`, { ...config, data: { locale: "en", updated_at } });
      expect(await read()).toEqual(usual);
      await order("en", "three");
      expect(sent()[0]).toContain("Subject: Your order 7 is confirmed");
    });

    it("does not undo the work of someone else", async () => {
      await post("order_placed", { ...words, updated_at: null });
      expect((await post("order_placed", { ...words, updated_at: null })).status).toBe(409);
      const { updated_at } = (await read()).texts.en;
      const save = (subject: string) => post("order_placed", { ...words, subject, updated_at });
      expect((await save("First")).status).toBe(200);
      expect((await save("Second")).status).toBe(409);
      expect((await read()).texts.en.subject).toBe("First");
    });

    it.each([
      [{ body: "Thank you" }, "The text must show {order_number}"],
      [{ body: `${words.body} {coupon}` }, "This email has no value {coupon}"],
      [{ body: `${words.body} {first name}` }, "This email has no value {first name}"],
      [{ subject: "{first_name}, thank you" }, "{first_name} can be missing"],
      [{ action: null }, "Write the text of the button"],
      [{ action: "Order {order_number}" }, "The button cannot show a value"],
      [{ locale: "de" }, "The store has no language de"],
    ])("refuses an email that could not be sent well: %j", async (change, message) => {
      const answer = await post("order_placed", { ...words, ...change, updated_at: null });
      expect(answer.status).toBe(400);
      expect(answer.data.message).toContain(message);
      expect((await read()).texts.en.updated_at).toBeNull();
    });

    it("shows and tests an email without saving it", async () => {
      const { data } = await post("order_placed/preview", words);
      expect(data.subject).toBe("Thank you for order 1001");
      expect(data.html).toContain("<strong>1001</strong>");
      const { data: test } = await post("order_placed/try", words);
      expect(test).toEqual({ to: expect.stringMatching(/^operator-/) });
      const [email] = sent();
      expect(email).toContain(`To: ${test.to}`);
      expect(email).toContain("Subject: Thank you for order 1001");
      expect((await read()).texts.en.updated_at).toBeNull();
    });

    it("is for managers, and leaves a trace of each change", async () => {
      const support = await adminHeaders(getContainer(), true, "SUPPORT");
      expect((await post("order_placed", words, support.config)).status).toBe(403);
      await post("order_placed/preview", words);
      await post("order_placed", { ...words, updated_at: null });
      const owner = await adminHeaders(getContainer());
      const changes = await eventually(async () => {
        const { data } = await api.get("/admin/moduler/logs/audit?text=emails", owner.config);
        return data.changes.some(({ outcome }: any) => outcome === "DONE") && data.changes;
      });
      expect(changes.map((entry: any) => [entry.action, entry.resource_id, entry.outcome])).toEqual(
        [
          ["emails.update", "order_placed", "DONE"],
          ["emails.update", "order_placed", "REFUSED"],
        ],
      );
    });
  },
});
