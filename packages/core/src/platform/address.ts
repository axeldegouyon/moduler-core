/** Where an order goes, or who pays it. */
export interface Address {
  first_name: string;
  last_name: string;
  company?: string | null;
  address_1: string;
  address_2?: string | null;
  postal_code: string;
  city: string;
  province?: string | null;
  country_code: string;
  phone?: string | null;
}
