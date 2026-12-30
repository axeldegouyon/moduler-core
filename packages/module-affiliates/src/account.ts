/** What an affiliate sees of what they earn. */
export interface AffiliateAccount {
  name: string;
  status: string;
  commission_rate: number;
  link: string;
  codes: string[];
  payout_method: {
    /** What the store can pay with; some ask for the email to pay. */
    available: { name: string; title: string; asks_email: boolean }[];
    /** The name for people of the one the affiliate chose. */
    provider: string | null;
    ready: boolean;
    account: string | null;
  };
  totals: { currency_code: string; status: string; amount: number }[];
  commissions: { date: string; amount: number; currency_code: string; status: string }[];
  payouts: {
    date: string;
    amount: number;
    currency_code: string;
    status: string;
    paid_at: string | null;
  }[];
}
