import { useText } from "../ui";

/** What is written on a parcel. */
interface PostalAddress {
  first_name: string;
  last_name: string;
  company?: string | null;
  address_1: string;
  address_2: string | null;
  postal_code: string;
  city: string;
  province: string | null;
  country_code: string;
  phone: string | null;
}

/** Where a parcel or an invoice goes, as it is written on it. */
export function Address(props: { address: PostalAddress }) {
  const { nameOf } = useText();
  const { address } = props;
  const lines = [
    `${address.first_name} ${address.last_name}`,
    address.company,
    address.address_1,
    address.address_2,
    `${address.postal_code} ${address.city}`,
    address.province,
    nameOf("region", address.country_code),
    address.phone,
  ];
  return (
    <address className="whitespace-pre-line not-italic">{lines.filter(Boolean).join("\n")}</address>
  );
}
