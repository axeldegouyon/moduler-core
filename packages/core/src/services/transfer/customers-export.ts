import type { CustomerAddressDTO, CustomerDTO, MedusaContainer } from "@medusajs/framework/types";
import { Modules } from "@medusajs/framework/utils";
import type { StoreFileInput } from "@modulerjs/config";

type FileCustomer = NonNullable<StoreFileInput["customers"]>[number];
type FileAddress = NonNullable<FileCustomer["addresses"]>[number];

const PAGE = 500;
/** The end of the emails that replace those of people whose data was erased. */
const ERASED = "@erased.invalid";

/**
 * Read the customers. Someone who bought as a guest before they had an account is there once.
 *
 * @param container Medusa's container.
 * @returns The customers, by email.
 */
export async function exportCustomers(container: MedusaContainer): Promise<FileCustomer[]> {
  const service = container.resolve(Modules.CUSTOMER);
  const byEmail = new Map<string, CustomerDTO[]>();
  for (let cursor = ""; ;) {
    const page = await service.listCustomers({ id: { $gt: cursor } } as never, {
      relations: ["addresses"],
      take: PAGE,
      order: { id: "ASC" },
    });
    if (page.length === 0) break;
    cursor = page.at(-1)!.id;
    for (const customer of page) {
      const email = customer.email?.toLowerCase();
      if (!email || email.endsWith(ERASED)) continue;
      byEmail.set(email, [...(byEmail.get(email) ?? []), customer]);
    }
  }
  return [...byEmail]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([email, records]) => customerOf(email, records));
}

/** @param email An email. @param records Its account and its guests. @returns One customer. */
function customerOf(email: string, records: readonly CustomerDTO[]): FileCustomer {
  const sorted = [...records].sort((a, b) => Number(b.has_account) - Number(a.has_account));
  const first = (read: (record: CustomerDTO) => unknown): string | undefined =>
    sorted.map(read).find((value): value is string => typeof value === "string" && value !== "");
  const choices = sorted.map(({ metadata }) => metadata?.marketing_opt_in);
  const agreed = sorted.find(({ metadata }) => metadata?.marketing_opt_in === true)?.metadata;
  const agreedAt = new Date(String(agreed?.marketing_opt_in_at));
  const policyVersion = agreed?.marketing_policy_version;
  const addresses = new Map(
    sorted.flatMap((record, index) =>
      record.addresses.flatMap((row) => {
        // Only the first record says which address is the default one.
        const address = addressOf(row, index === 0);
        return address ? [[JSON.stringify({ ...address, ...NO_DEFAULT }), address] as const] : [];
      }),
    ),
  );
  return {
    email,
    firstName: first((record) => record.first_name),
    lastName: first((record) => record.last_name),
    company: first((record) => record.company_name),
    phone: first((record) => record.phone),
    locale: first((record) => record.metadata?.locale),
    // Someone who said no once is never given as someone who agreed.
    ...(agreed &&
      !choices.includes(false) && {
        marketing: {
          ...(!Number.isNaN(agreedAt.getTime()) && { agreedAt: agreedAt.toISOString() }),
          ...(policyVersion ? { policyVersion: String(policyVersion) } : {}),
        },
      }),
    addresses: [...addresses.values()],
  };
}

const NO_DEFAULT = { isDefaultShipping: false, isDefaultBilling: false };

/** @returns An address of a file, or null when nothing can be sent there. */
function addressOf(row: CustomerAddressDTO, hasDefaults: boolean): FileAddress | null {
  if (!row.address_1 || !row.country_code) return null;
  return {
    firstName: row.first_name ?? "",
    lastName: row.last_name ?? "",
    company: row.company ?? "",
    address1: row.address_1,
    address2: row.address_2 ?? "",
    postalCode: row.postal_code ?? "",
    city: row.city ?? "",
    province: row.province ?? "",
    country: row.country_code.toLowerCase(),
    phone: row.phone ?? "",
    isDefaultShipping: hasDefaults && row.is_default_shipping,
    isDefaultBilling: hasDefaults && row.is_default_billing,
  };
}
