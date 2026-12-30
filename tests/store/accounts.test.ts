import { afterEach, beforeEach, expect, it } from "vitest";
import { Client, cookiesOf, expectOk, secondFactorCode, TestStore } from "../support/index.js";

const PASSWORD = "a long password";

let store: TestStore;
let guest: Client;
beforeEach(async () => {
  store = await TestStore.open();
  guest = new Client(store.core.app);
});
afterEach(() => store?.close());

/** Signs in with a password only. */
const signIn = (email: string, password = PASSWORD) =>
  guest.post("/auth/sign-in/email", { email, password });
const status = async (who: Client, path: string) => (await who.get(`/admin/${path}`)).status;

it("invites someone, who chooses a password and gets the role that was chosen", async () => {
  const owner = await store.operator();
  const invited = { email: "new@example.com", name: "New", role: "MANAGER", phone: "+33 6 12" };
  expect((await owner.post("/admin/accounts", invited)).status).toBe(201);
  expect((await owner.post("/admin/accounts", invited)).status).toBe(409);
  const [invitation] = await store.sent("operator_invite");
  const token = String(invitation!.invite_url).split("#token=")[1];
  expect((await signIn(invited.email)).status).toBe(401);
  const choose = (newPassword: string) =>
    guest.post("/auth/reset-password", { token, newPassword });
  expect((await choose("short")).status).toBe(400);
  expect((await choose(PASSWORD)).status).toBe(200);
  expect((await choose("another long password")).status).toBe(400);
  expect((await signIn(invited.email)).status).toBe(200);
  const { accounts } = (await owner.get("/admin/accounts")).data;
  expect(accounts.find(({ email }: { email: string }) => email === invited.email)).toMatchObject({
    ...invited,
    status: "ACTIVE",
  });
});

it("closes the admin by role, and at once when a role changes", async () => {
  const owner = await store.operator();
  const manager = await store.operator("MANAGER");
  const support = await store.operator("SUPPORT");
  expect(await status(guest, "orders")).toBe(401);
  expect(await status(manager, "products")).toBe(200);
  expect(await status(manager, "reporting/economics")).toBe(200);
  expect(await status(manager, "settings")).toBe(403);
  expect(await status(manager, "product-physical/suppliers")).toBe(403);
  expect(await status(manager, "accounts")).toBe(403);
  expect(await status(support, "orders")).toBe(200);
  expect(await status(support, "customers")).toBe(200);
  expect(await status(support, "reporting/economics")).toBe(403);
  // However the path is written, the guard and the routes read the same one.
  for (const path of ["SETTINGS", "Settings", "/settings", "settings/", "%73ettings"]) {
    expect([path, await status(support, path)]).not.toEqual([path, 200]);
  }
  expect((await support.get("/ADMIN/settings")).status).toBe(404);

  const path = `/admin/accounts/${manager.id}`;
  expectOk(await owner.post(path, { role: "SUPPORT" }));
  expect(await status(manager, "affiliates")).toBe(403);
  expectOk(await owner.delete(path));
  expect(await status(manager, "orders")).toBe(401);
});

it("asks for a second factor before it shows anything", async () => {
  const operator = await store.operator("OWNER", false);
  expect(await status(operator, "orders")).toBe(403);
  expect((await operator.get("/admin/accounts/me")).data).toMatchObject({
    has_second_factor: false,
  });
  // Another site cannot use the session of an operator.
  const owner = await store.operator();
  const elsewhere = { origin: "https://evil.example.com" };
  const asked = await owner.post("/admin/accounts/me", { name: "Other" }, elsewhere);
  expect(asked.status).toBe(403);
});

it("changes the email used to sign in, and always keeps an owner", async () => {
  const { operators } = store.features;
  expect(await operators.hasOwner()).toBe(false);
  const first = { email: "first@example.com", password: PASSWORD };
  expect(await operators.createOwner(first)).toBe(true);
  expect(await operators.createOwner({ ...first, password: "a changed password" })).toBe(false);
  const { id } = (await operators.list())[0]!;
  const self = await store.operator();
  const change = (who: string, body: object) => self.post(`/admin/accounts/${who}`, body);
  expect((await change(id, { email: "renamed@example.com" })).status).toBe(204);
  expect((await change(id, { email: self.email })).status).toBe(409);
  expect((await signIn("renamed@example.com")).status).toBe(200);
  expect((await self.delete(`/admin/accounts/${self.id}`)).status).toBe(400);
  expect((await self.delete(`/admin/accounts/${id}`)).status).toBe(204);
  expect((await change(self.id, { role: "SUPPORT" })).status).toBe(400);
});

it("records who changed what, without the values", async () => {
  const owner = await store.operator();
  const support = await store.operator("SUPPORT");
  const values = { "returns.windowDays": 30, "identity.supportEmail": "secret@example.com" };
  expectOk(await owner.post("/admin/settings", { values }));
  const { products } = (await owner.get("/admin/products?limit=1")).data;
  const productId = products[0].id;
  const texts = { en: { subtitle: "Private" } };
  expectOk(await owner.post(`/admin/products/${productId}`, { texts }));
  expect((await support.post(`/admin/products/${productId}`, { texts })).status).toBe(403);
  const read = async (query = "") => (await owner.get(`/admin/logs/changes?${query}`)).data;
  const { changes } = await read();
  const byAction = (outcome: string, action: string) =>
    changes.find((row: Record<string, string>) => row.action === action && row.outcome === outcome);
  expect(byAction("DONE", "settings.update")).toMatchObject({
    actor_email: owner.email,
    changes: ["returns.windowDays: 14 → 30", "identity.supportEmail"],
  });
  expect(byAction("DONE", "products.update")).toMatchObject({
    ...{ resource_id: productId, changes: ["texts"] },
  });
  expect(byAction("REFUSED", "products.update")).toMatchObject({ actor_email: support.email });
  expect(JSON.stringify(changes)).not.toMatch(/Private|secret@/);
  expect((await read(`q=${encodeURIComponent(support.email)}`)).count).toBe(1);
  expect(await status(support, "logs/changes")).toBe(403);
  await expect(
    store.db.updateTable("audit_log").set({ actor_email: "other@example.com" }).execute(),
  ).rejects.toThrow("cannot be changed");
});

it("records sign-ins, and slows an address that guesses", async () => {
  await store.features.operators.createOwner({ email: "first@example.com", password: PASSWORD });
  expect((await signIn("first@example.com")).status).toBe(200);
  const statuses: number[] = [];
  for (let index = 0; index < 7; index++) {
    statuses.push((await signIn("first@example.com", "wrong password")).status);
  }
  expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429]);
  // Even the right password waits, whatever the way the path is written.
  expect((await signIn("first@example.com")).status).toBe(429);
  const body = { email: "first@example.com", password: PASSWORD };
  for (const path of ["/AUTH/sign-in/email", "/auth/Sign-in/email", "/auth/sign-in/email/"]) {
    expect((await guest.post(path, body)).status).toBe(404);
  }
  expect((await guest.post("/auth/sign-up/email", { ...body, name: "Me" })).status).toBe(404);

  await store.signIn("shopper@example.com");
  // Another address is not slowed down.
  const owner = await store.operator();
  const { data } = await owner.get("/admin/logs/sign-ins?limit=100");
  const count = (outcome: string, method = "PASSWORD") =>
    data.sign_ins.filter(
      (row: Record<string, string>) => row.outcome === outcome && row.method === method,
    ).length;
  expect(count("FAILED")).toBe(5);
  expect(count("DELAYED")).toBeGreaterThanOrEqual(3);
  expect(count("SUCCEEDED", "EMAIL_LINK")).toBe(1);
  expect(JSON.stringify(data)).not.toContain(PASSWORD);
});

it("slows whoever took a session and guesses its password", async () => {
  const operator = await store.operator();
  const guess = (path: string) => operator.post(`/auth/${path}`, { password: "wrong password" });
  const statuses = [];
  for (let index = 0; index < 6; index++) {
    statuses.push((await guess("two-factor/disable")).status);
  }
  expect(statuses.slice(0, 5).every((one) => one >= 400 && one < 429)).toBe(true);
  expect(statuses[5]).toBe(429);
  expect((await guess("two-factor/generate-backup-codes")).status).toBe(429);
  expect(await status(operator, "orders")).toBe(200);
});

it("exports and erases the sign-ins of a customer, not those of an operator", async () => {
  const { logs, privacy } = store.features;
  const email = "shopper@example.com";
  await store.signIn(email);
  await logs.recordSignIn({ actor_type: "user", method: "PASSWORD", outcome: "FAILED", email });
  expect((await privacy.export(email)).sign_ins).toHaveLength(1);
  await privacy.eraseNow(email);
  const { sign_ins: rows } = await logs.findSignIns({ limit: 10, offset: 0 });
  expect(rows.map(({ actor_type }) => actor_type)).toEqual(["user"]);
});

it("stops sending links to an email after a few, and says nothing", async () => {
  const answers = [];
  for (let index = 0; index < 5; index++) {
    answers.push(await store.shopper.post("/store/sign-in", { email: "a@example.com" }));
  }
  expect(new Set(answers.map((answer) => answer.status))).toEqual(new Set([202]));
  expect((await store.sent("customer_sign_in")).length).toBeLessThanOrEqual(3);
  expect(await store.features.guard.mayEmail("a@example.com")).toBe(false);
  // The same silence for the password of an operator who does not exist.
  const asked = await guest.post("/auth/request-password-reset", { email: "no@example.com" });
  expect(asked.status).toBe(202);
  await store.work();
  expect(await store.emails("no@example.com")).toEqual([]);
});

it("sets up a second factor, and ends the sessions opened without it", async () => {
  const operator = await store.operator("OWNER", false);
  const { email, password } = operator;
  const other = await signIn(email, password);
  const elsewhere = new Client(store.core.app, { cookie: cookiesOf(other) });
  expect((await elsewhere.get("/admin/accounts/me")).status).toBe(200);
  const { data } = await operator.post("/auth/two-factor/enable", { password });
  const verify = (who: Client, code: string) => who.post("/auth/two-factor/verify-totp", { code });
  expect((await verify(operator, "000000")).status).toBe(401);
  const code = secondFactorCode(data.totpURI);
  const verified = await verify(operator, code);
  expect(verified.status).toBe(200);
  const safe = new Client(store.core.app, { cookie: cookiesOf(verified) });
  expect(await status(safe, "orders")).toBe(200);
  expect((await elsewhere.get("/admin/accounts/me")).status).toBe(401);

  // The password alone opens nothing any more; a code of rescue works once.
  const waiting = await signIn(email, password);
  expect(waiting.data).toMatchObject({ twoFactorRedirect: true });
  const half = new Client(store.core.app, { cookie: cookiesOf(waiting) });
  expect(await status(half, "orders")).toBe(401);
  const rescue = { code: data.backupCodes[0] };
  const rescued = await half.post("/auth/two-factor/verify-backup-code", rescue);
  expect(rescued.status).toBe(200);
  const back = new Client(store.core.app, { cookie: cookiesOf(rescued) });
  expect(await status(back, "orders")).toBe(200);
  const again = new Client(store.core.app, { cookie: cookiesOf(await signIn(email, password)) });
  expect((await again.post("/auth/two-factor/verify-backup-code", rescue)).status).toBe(401);
});
