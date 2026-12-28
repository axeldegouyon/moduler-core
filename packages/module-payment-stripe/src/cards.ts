import type { CardDetails, CardPort } from "@moduler/config";

/** What Medusa keeps of a payment: Stripe's payment intent. */
interface PaymentIntent {
  payment_method?: string | { id: string } | null;
  setup_future_usage?: string | null;
  client_secret?: string | null;
  last_payment_error?: { code?: string; decline_code?: string } | null;
}

/** The cards that Stripe keeps, in the words of its payment intents. */
export const stripeCards: CardPort = {
  describe(method) {
    const card = method.card as CardDetails | undefined;
    if (!card) return null;
    const { brand, last4, exp_month, exp_year } = card;
    return { brand, last4, exp_month, exp_year };
  },

  charge: (cardId, isCustomerAway) => ({
    payment_method: cardId,
    confirm: true,
    capture_method: "manual",
    automatic_payment_methods: { enabled: true, allow_redirects: "never" },
    ...(isCustomerAway && { off_session: true }),
  }),

  read(data) {
    const { payment_method, setup_future_usage, client_secret, last_payment_error } =
      data as PaymentIntent;
    const cardId = typeof payment_method === "object" ? payment_method?.id : payment_method;
    return {
      cardId: cardId ?? null,
      isSaved: setup_future_usage === "off_session",
      refusal: last_payment_error
        ? (last_payment_error.decline_code ?? last_payment_error.code ?? "card_declined")
        : null,
      clientSecret: client_secret ?? null,
    };
  },
};
