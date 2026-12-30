/** The first emails of the campaigns, in English. */
export const campaigns = {
  cart_abandoned: [
    {
      subject: "Your cart is waiting",
      text: ["You left items in your cart. They are still there if you want them."],
      action: "Back to my cart",
    },
    {
      subject: "Still thinking about it?",
      text: [
        "Your cart is still open. If you have a question before you order, reply to this email.",
      ],
      action: "Back to my cart",
    },
    {
      subject: "An offer for your cart",
      text: ["Use the code {coupon_code} on your cart. It works once."],
      action: "Use my code",
    },
  ],
  browse_abandoned: {
    subject: "Did you find what you were looking for?",
    text: [
      "You looked at our products recently. If you are not sure, reply to this email: we can help.",
    ],
    action: "Visit the store",
  },
  how_to_use: {
    subject: "Getting started with your order",
    text: ["Write here how to use the products of the store."],
    action: "Visit the store",
  },
  review_request: {
    subject: "What do you think of your order?",
    text: [
      "You have had your order for a while. Your opinion, good or bad, helps other customers choose.",
    ],
    action: "Write a review",
  },
  cross_sell: {
    subject: "Time to order again?",
    text: ["Your last order may be running out. You can order the same items in a few clicks."],
    action: "Visit the store",
  },
  customer_inactive: [
    {
      subject: "It has been a while",
      text: ["We have not seen you for some time. Here is what is new in the store."],
      action: "Visit the store",
    },
    {
      subject: "A code for your next order",
      text: ["Use the code {coupon_code} on your next order. It works once."],
      action: "Use my code",
    },
  ],
};

/** What the admin shows, in English. */
export const admin = {
  "setting.adminKey": "Admin key",
  "setting.marketingGroupId": "ID of the subscription group (a new UUID)",
  "setting.url": "Address",
  "setting.workspaceId": "Workspace ID",
  "setting.writeKey": "Write key",
};

/** The end of each campaign. */
export const labels = { unsubscribe: "Unsubscribe" };
