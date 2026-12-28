import { randomUUID } from "node:crypto";
import type { CustomerDTO, MedusaContainer } from "@medusajs/framework/types";
import { Modules } from "@medusajs/framework/utils";
import type { MarketingGateway, StoreFileOf } from "@moduler/config";
import { hashEmail } from "../../lib/crypto";
import { SUBJECT_KEY } from "../../lib/subject";
import type EventsModuleService from "../../modules/events/service";
import type { Count } from "./catalog-import";

type FileCustomer = StoreFileOf<"account">["customers"][number];
type FileAddress = FileCustomer["addresses"][number];

interface Dependencies {
  container: MedusaContainer;
  eventStore: Pick<EventsModuleService, "listPrivacyRequests">;
  marketing: Pick<MarketingGateway, "identify">;
  signingSecret: string;
  /** The language of the customers whose file names none. */
  defaultLocale: string;
}

const PAGE = 200;
/** How many contacts the marketing tool receives at the same time. */
const CONTACTS = 5;

/**
 * Loads the customers of a file. Nobody needs a password: a customer gets an account by signing in
 * with a link sent to their email, and finds there what was imported.
 */
export class CustomersImport {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Import customers. The marketing choice of one that the store knows already is never changed:
   * they may have unsubscribed since the file was written.
   *
   * @param customers The customers.
   * @param leftOut Receives how many were left out.
   * @returns How many were created and updated.
   */
  async run(customers: readonly FileCustomer[], leftOut: string[]): Promise<Count> {
    const count: Count = { created: 0, updated: 0 };
    let erased = 0;
    let refused = 0;
    for (let start = 0; start < customers.length; start += PAGE) {
      const page = customers.slice(start, start + PAGE);
      const known = await this.known(page);
      const isErased = await this.erased(page.filter(({ email }) => !known.has(email)));
      const added: FileCustomer[] = [];
      for (const customer of page) {
        const current = known.get(customer.email);
        if (current) {
          await this.update(customer, current);
          count.updated += 1;
        } else if (isErased.has(customer.email)) {
          erased += 1;
        } else {
          added.push(customer);
        }
      }
      refused += await this.create(added);
      count.created += added.length;
    }
    if (erased > 0) leftOut.push(`${erased} customers asked this store to erase their data`);
    if (refused > 0) {
      leftOut.push(`${refused} customers who accept offers did not reach the marketing tool`);
    }
    return count;
  }

  /** @returns The customers of the store with these emails; the account, when there is one. */
  private async known(page: readonly FileCustomer[]): Promise<Map<string, CustomerDTO>> {
    const rows = await this.customers().listCustomers(
      { email: page.map(({ email }) => email) },
      { relations: ["addresses"], order: { has_account: "ASC" } },
    );
    return new Map(rows.map((row) => [row.email, row]));
  }

  /** @returns The emails whose owner asked this store to erase their data. */
  private async erased(page: readonly FileCustomer[]): Promise<Set<string>> {
    const { eventStore, signingSecret } = this.deps;
    if (page.length === 0) return new Set();
    const byHash = new Map(page.map(({ email }) => [hashEmail(email, signingSecret), email]));
    const requests = await eventStore.listPrivacyRequests({
      kind: "ERASE",
      email_hash: [...byHash.keys()],
      completed_at: { $ne: null },
    } as never);
    return new Set(requests.map(({ email_hash }) => byHash.get(email_hash)!));
  }

  /** @returns How many of those who accept offers did not reach the marketing tool. */
  private async create(customers: readonly FileCustomer[]): Promise<number> {
    if (customers.length === 0) return 0;
    await this.customers().createCustomers(customers.map((customer) => newCustomer(customer)));
    const contacts = customers.filter(({ marketing }) => marketing);
    let refused = 0;
    for (let start = 0; start < contacts.length; start += CONTACTS) {
      const sent = await Promise.allSettled(
        contacts.slice(start, start + CONTACTS).map(async ({ email, locale }) =>
          this.deps.marketing.identify({
            email,
            locale: locale ?? this.deps.defaultLocale,
            optIn: true,
          }),
        ),
      );
      refused += sent.filter(({ status }) => status === "rejected").length;
    }
    return refused;
  }

  /** Update what the file says of a customer, and add the addresses that they do not have. */
  private async update(customer: FileCustomer, current: CustomerDTO): Promise<void> {
    const service = this.customers();
    const { locale } = customer;
    await service.updateCustomers(current.id, {
      ...detailsOf(customer),
      ...(locale && { metadata: { ...current.metadata, locale } }),
    });
    const known = new Set(current.addresses.map((row) => keyOf(row)));
    const missing = customer.addresses
      .map((address) => rowOf(address))
      .filter((row) => !known.has(keyOf(row)));
    if (missing.length === 0) return;
    // The customer may have chosen other default addresses.
    const plain = { is_default_shipping: false, is_default_billing: false };
    await service.createCustomerAddresses(
      missing.map((row) => ({ ...row, ...plain, customer_id: current.id })),
    );
  }

  private customers() {
    return this.deps.container.resolve(Modules.CUSTOMER);
  }
}

/** @param customer A customer of a file. @returns Their account, as Medusa creates it. */
function newCustomer(customer: FileCustomer) {
  const { email, locale, marketing, addresses } = customer;
  return {
    email,
    ...detailsOf(customer),
    addresses: once(addresses).map((address) => rowOf(address)),
    metadata: {
      [SUBJECT_KEY]: randomUUID(),
      ...(locale && { locale }),
      ...(marketing && {
        marketing_opt_in: true,
        ...(marketing.agreedAt && { marketing_opt_in_at: marketing.agreedAt }),
        ...(marketing.policyVersion && { marketing_policy_version: marketing.policyVersion }),
      }),
    },
  };
}

/** @param customer A customer of a file. @returns What the file says of them. */
function detailsOf({ firstName, lastName, company, phone }: FileCustomer) {
  return {
    ...(firstName && { first_name: firstName }),
    ...(lastName && { last_name: lastName }),
    ...(company && { company_name: company }),
    ...(phone && { phone }),
  };
}

/** @param address An address of a file. @returns It, as Medusa keeps it. */
function rowOf(address: FileAddress) {
  return {
    first_name: address.firstName,
    last_name: address.lastName,
    company: address.company,
    address_1: address.address1,
    address_2: address.address2,
    postal_code: address.postalCode,
    city: address.city,
    province: address.province,
    country_code: address.country,
    phone: address.phone,
    is_default_shipping: address.isDefaultShipping,
    is_default_billing: address.isDefaultBilling,
  };
}

/** @param addresses Addresses. @returns Them, with one default of each kind at most. */
function once(addresses: readonly FileAddress[]): FileAddress[] {
  const shipping = addresses.findIndex(({ isDefaultShipping }) => isDefaultShipping);
  const billing = addresses.findIndex(({ isDefaultBilling }) => isDefaultBilling);
  return addresses.map((address, index) => ({
    ...address,
    isDefaultShipping: index === shipping,
    isDefaultBilling: index === billing,
  }));
}

/** The fields that tell two addresses apart. */
const KEY = [
  "first_name",
  "last_name",
  "address_1",
  "address_2",
  "postal_code",
  "city",
  "country_code",
] as const;

/** @param row An address. @returns What is the same for the same place and the same person. */
function keyOf(row: Partial<Record<(typeof KEY)[number], string | null>>): string {
  return KEY.map((field) => (row[field] ?? "").trim().toLowerCase()).join("|");
}
