import {
  type AffiliatePayoutGateway,
  PayoutRefusedError,
  type PayoutRequest,
  type PayoutState,
  type PayoutWebhook,
} from "@moduler/sdk/service";
import { type StripeClient, StripeError } from "./client.ts";
import { toMinorUnits } from "./units.ts";
import { isSignedByStripe } from "./webhooks.ts";

interface ConnectAccount {
  id: string;
  payouts_enabled?: boolean;
  capabilities?: { transfers?: string };
}

/**
 * Tell whether an account can be paid: the store may transfer to it, and it may pay out.
 *
 * @param account The account at Stripe.
 * @returns True when both are allowed.
 */
function isReady({ payouts_enabled, capabilities }: ConnectAccount): boolean {
  return payouts_enabled === true && capabilities?.transfers === "active";
}

/** Pays affiliates on their own Stripe account. Stripe checks their identity, not the store. */
export class StripeConnectGateway implements AffiliatePayoutGateway {
  readonly #client: StripeClient;
  readonly #webhookSecret: string;

  /** @param client Stripe's API. @param webhookSecret Of the webhook of Stripe Connect. */
  constructor(client: StripeClient, webhookSecret: string) {
    this.#client = client;
    this.#webhookSecret = webhookSecret;
  }

  /** @inheritdoc */
  async onboard(
    affiliate: { id: string; email: string; account: string | null },
    returnUrl: string,
  ) {
    const account = affiliate.account
      ? await this.#client.get<ConnectAccount>(
          `/v1/accounts/${encodeURIComponent(affiliate.account)}`,
        )
      : await this.#client.post<ConnectAccount>(
          "/v1/accounts",
          {
            type: "express",
            email: affiliate.email,
            capabilities: { transfers: { requested: true } },
            metadata: { affiliate_id: affiliate.id },
          },
          `connect-account-${affiliate.id}`,
        );
    if (isReady(account)) return { account: account.id, ready: true, url: null };
    const link = await this.#client.post<{ url: string }>("/v1/account_links", {
      account: account.id,
      refresh_url: returnUrl,
      return_url: returnUrl,
      type: "account_onboarding",
    });
    return { account: account.id, ready: false, url: link.url };
  }

  /** @inheritdoc */
  async send(payout: PayoutRequest): Promise<{ providerRef: string; result: PayoutState }> {
    // A transfer to a connected account is done as soon as Stripe accepts it.
    const currency = payout.currencyCode.toLowerCase();
    try {
      const { id } = await this.#client.post<{ id: string }>(
        "/v1/transfers",
        {
          amount: toMinorUnits(payout.amount, currency),
          currency,
          destination: payout.account,
          metadata: { payout_id: payout.payoutId },
        },
        payout.idempotencyKey,
      );
      return { providerRef: id, result: { state: "PAID" } };
    } catch (error) {
      if (!(error instanceof StripeError) || error.retryable) throw error;
      throw new PayoutRefusedError(error.reason);
    }
  }

  /** @inheritdoc */
  async getStatus(providerRef: string): Promise<PayoutState> {
    const transfer = await this.#client.get<{ reversed: boolean }>(
      `/v1/transfers/${encodeURIComponent(providerRef)}`,
    );
    return transfer.reversed ? { state: "FAILED", reason: "REVERSED" } : { state: "PAID" };
  }

  /** @inheritdoc */
  async verifyWebhook(
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<PayoutWebhook | null> {
    if (!isSignedByStripe(rawBody, headers["stripe-signature"], this.#webhookSecret)) {
      return null;
    }
    const event = JSON.parse(rawBody) as {
      id: string;
      type: string;
      data: { object: ConnectAccount & { reversed?: boolean } };
    };
    const { object } = event.data;
    if (event.type === "account.updated") {
      return {
        externalEventId: event.id,
        kind: "account",
        account: object.id,
        ready: isReady(object),
      };
    }
    // Stripe also sends this for a part of a transfer. The affiliate keeps the rest, so the
    // commissions of the payout are not owed again.
    if (event.type === "transfer.reversed" && object.reversed) {
      return {
        externalEventId: event.id,
        kind: "payout",
        providerRef: object.id,
        result: { state: "FAILED", reason: "REVERSED" },
      };
    }
    return { externalEventId: event.id, kind: "ignored" };
  }
}
