import type { Default, Json } from "../platform/database.js";

/** Who works in the admin. */
export interface OperatorTable {
  id: string;
  email: string;
  name: string;
  email_verified: Default<boolean>;
  image: string | null;
  two_factor_enabled: Default<boolean>;
  role: "OWNER" | "MANAGER" | "SUPPORT" | null;
  phone: string | null;
  updated_by: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** An open session of the admin. */
export interface OperatorSessionTable {
  id: string;
  operator_id: string;
  token: string;
  expires_at: Date;
  ip_address: string | null;
  user_agent: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** The password of an operator. */
export interface OperatorCredentialTable {
  id: string;
  operator_id: string;
  account_id: string;
  provider_id: string;
  password: string | null;
  access_token: string | null;
  refresh_token: string | null;
  id_token: string | null;
  access_token_expires_at: Date | null;
  refresh_token_expires_at: Date | null;
  scope: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** The second factor of an operator. */
export interface OperatorTwoFactorTable {
  id: string;
  operator_id: string;
  secret: string;
  backup_codes: string;
  verified: Default<boolean>;
  failed_verification_count: Default<number>;
  locked_until: Date | null;
}

/** A code or a link that better-auth sent. */
export interface OperatorVerificationTable {
  id: string;
  identifier: string;
  value: string;
  expires_at: Date;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** The failed sign-ins of an address or of an account. */
export interface SignInThrottleTable {
  key: string;
  failures: number;
  last_attempt_at: Date;
}

/** What an operator did, or was refused. A row is never changed. */
export interface AuditLogTable {
  id: string;
  actor_type: "user" | "system";
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  resource_id: string | null;
  changes: Json<string[]>;
  outcome: "DONE" | "REFUSED" | "FAILED";
  occurred_at: Date;
}

/** A sign-in, or one that failed. A row is never changed. */
export interface AuthLogTable {
  id: string;
  /** `user`, `customer`, or who a module signs in. */
  actor_type: string;
  email: string | null;
  method: "PASSWORD" | "SECOND_FACTOR" | "EMAIL_LINK" | "PASSWORD_RESET" | "PASSWORD_CHANGE";
  outcome: "SUCCEEDED" | "FAILED" | "DELAYED";
  ip_address: string | null;
  device: string | null;
  occurred_at: Date;
}
