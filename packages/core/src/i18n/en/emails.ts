/** The default emails in English, also used for a language that has none of its own. */
export const emails = {
  order_placed: {
    subject: "Your order {order_number} is confirmed",
    text: [
      "Hello {first_name},",
      "Thank you for your order {order_number}. The total is {total_text}.",
      "We will write to you again when it ships.",
    ],
    action: "Follow my order",
  },
  order_preparing: {
    subject: "Your order {order_number} is being prepared",
    text: ["Hello {first_name},", "Your order {order_number} is being prepared."],
    action: "Follow my order",
  },
  order_shipped: {
    subject: "Your order {order_number} is on its way",
    text: ["Hello {first_name},", "Your order {order_number} has left our warehouse."],
    action: "Follow my order",
  },
  order_delivered: {
    subject: "Your order {order_number} has been delivered",
    text: [
      "Hello {first_name},",
      "Your order {order_number} has been delivered. If something is wrong, reply to this email.",
    ],
    action: "See my order",
  },
  order_cancelled: {
    subject: "Your order {order_number} has been cancelled",
    text: [
      "Hello {first_name},",
      "Your order {order_number} has been cancelled. If you paid, the money goes back to the payment method you used.",
    ],
    action: "See my order",
  },
  order_refunded: {
    subject: "Your refund for order {order_number}",
    text: [
      "Hello {first_name},",
      "We refunded {refunded_text} to the payment method you used. Your bank may take a few days to show it.",
    ],
    action: "See my order",
  },
  withdrawal_acknowledged: {
    subject: "We received your withdrawal from order {order_number}",
    text: [
      "Hello {withdrawn_by},",
      "On {withdrawn_at}, you told us that you are withdrawing from order {order_number}, for the items below.",
      "{return_instructions}",
      "We will refund you within 14 days. The refund may wait until we receive the items, or proof that you have sent them.",
    ],
    action: "See my order",
  },
  privacy_confirm: {
    subject: "Confirm your request about your personal data",
    text: [
      "We received a request about the personal data linked to this email address.",
      "To confirm it, open the link below. If you did not ask for anything, ignore this email.",
    ],
    action: "Confirm my request",
  },
  customer_sign_in: {
    subject: "Your sign-in link",
    text: [
      "Open this link to sign in to {store_name}. It works once, for {valid_minutes} minutes.",
      "If you did not ask for it, ignore this email.",
    ],
    action: "Sign in",
  },
  contact_message: {
    subject: "Message from {name}",
    text: ["{name} ({reply_to}) wrote through the contact form:", "{message}"],
  },
  operator_alert: { subject: "{title}", text: ["{title}", "{description}"] },
  operator_password_reset: {
    subject: "Choose a new password for the admin",
    text: [
      "Open this link to choose a new password for the admin of {store_name}.",
      "If you did not ask for it, ignore this email: your password stays the same.",
    ],
    action: "Choose a password",
  },
  operator_invite: {
    subject: "You are invited to the admin of {store_name}",
    text: [
      "Open this link to create your account in the admin of {store_name}. It works for 24 hours.",
      "If you do not know this store, ignore this email.",
    ],
    action: "Create my account",
  },
};

/** What is written around the emails. */
export const labels = { withdraw: "Withdraw from contract here" };
