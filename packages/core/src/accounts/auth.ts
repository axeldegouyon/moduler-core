import type { StoreConfig } from "@moduler/contracts";
import { type Auth, betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins/two-factor";
import type { Emails } from "../emails/index.js";
import type { Environment } from "../environment.js";
import { deriveKey, hashToken } from "../platform/crypto.js";
import type { Db } from "../platform/database.js";
import { newId } from "../platform/ids.js";

/** Where the admin signs in. */
export const AUTH_PATH = "/auth";
const RESET_SECONDS = 60 * 60;
/** Without any request for this long, an operator signs in again. */
const SESSION_SECONDS = 24 * 60 * 60;
const HOUR_SECONDS = 60 * 60;

export interface AuthDependencies {
  db: Db;
  emails: Emails;
  environment: Environment;
  config: Pick<StoreConfig, "identity" | "security" | "defaultLocale">;
}

/**
 * Set up the sign-in of the operators: a password, then a second factor. Nobody can register: an
 * owner invites them.
 *
 * @param deps The database, the emails and the settings.
 * @returns The library that does it, on our own tables.
 */
export function buildAuth({ db, emails, environment, config }: AuthDependencies): Auth {
  const { name } = config.identity;
  const owner = { userId: "operator_id" };
  const dates = { createdAt: "created_at", updatedAt: "updated_at" };
  const auth = betterAuth({
    appName: name,
    baseURL: environment.adminUrl,
    basePath: AUTH_PATH,
    secret: deriveKey(environment.keys.signing, "admin-session").toString("hex"),
    database: { db: db as never, type: "postgres" },
    telemetry: { enabled: false },
    // Our own limits also count the wrong passwords, on every server at once.
    rateLimit: { enabled: false },
    logger: { disabled: true },
    advanced: {
      cookiePrefix: "moduler",
      useSecureCookies: environment.adminUrl.startsWith("https:"),
      // The log of the sign-ins keeps them, and forgets them in time.
      ipAddress: { disableIpTracking: true },
      database: { generateId: () => newId("auth") },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: config.security.adminPasswordLength,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: RESET_SECONDS,
      sendResetPassword: async ({ user, token }) => {
        const url = new URL("/app/reset-password", environment.adminUrl);
        // After the #, so that the token is in no log.
        url.hash = `token=${token}`;
        await emails.send(db, {
          template: "operator_password_reset",
          to: user.email,
          locale: config.defaultLocale,
          idempotencyKey: `password-reset:${hashToken(token)}`,
          data: { store_name: name, reset_url: url.href },
        });
      },
    },
    user: {
      modelName: "operator",
      fields: { ...dates, emailVerified: "email_verified" },
      additionalFields: {
        role: { type: "string", required: false, input: false },
        phone: { type: "string", required: false, input: false },
      },
    },
    session: {
      modelName: "operator_session",
      fields: {
        ...{ ...owner, ...dates, expiresAt: "expires_at" },
        ...{ ipAddress: "ip_address", userAgent: "user_agent" },
      },
      expiresIn: SESSION_SECONDS,
      updateAge: HOUR_SECONDS,
    },
    account: {
      modelName: "operator_credential",
      fields: {
        ...{ ...owner, ...dates, accountId: "account_id", providerId: "provider_id" },
        ...{ accessToken: "access_token", refreshToken: "refresh_token", idToken: "id_token" },
        accessTokenExpiresAt: "access_token_expires_at",
        refreshTokenExpiresAt: "refresh_token_expires_at",
      },
    },
    verification: {
      modelName: "operator_verification",
      fields: { ...dates, expiresAt: "expires_at" },
    },
    plugins: [
      twoFactor({
        issuer: name,
        // A machine that was trusted once would skip the second factor for a month.
        trustDeviceMaxAge: 1,
        schema: {
          user: { fields: { twoFactorEnabled: "two_factor_enabled" } },
          twoFactor: {
            modelName: "operator_two_factor",
            fields: {
              ...{ ...owner, backupCodes: "backup_codes", lockedUntil: "locked_until" },
              failedVerificationCount: "failed_verification_count",
            },
          },
        },
      }),
    ],
  });
  return auth as unknown as Auth;
}
