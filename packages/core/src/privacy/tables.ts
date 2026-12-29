/** What someone accepted or refused, and when. */
export interface ConsentRecordTable {
  id: string;
  subject_id: string;
  customer_id: string | null;
  purpose: "ANALYTICS" | "MARKETING";
  granted: boolean;
  policy_version: string;
  recorded_at: Date;
}

/** An export or an erasure that someone asked for. */
export interface PrivacyRequestTable {
  id: string;
  email_hash: string;
  kind: "EXPORT" | "ERASE";
  requested_at: Date;
  verified_at: Date | null;
  completed_at: Date | null;
}
