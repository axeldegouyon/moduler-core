/** What the operators are alerted about, in English. */
export const alerts = {
  "eventsLost.title": "Events were not delivered",
  "eventsLost.text": "To {sink}, after 24 hours of attempts: {count}. The first is {first}",
  "webhookDisabled.title": "A webhook endpoint was turned off",
  "webhookDisabled.text": "Endpoint {id} failed too many times in a row",
  "paymentFailed.title": "The payment of an order could not be taken",
  "paymentFailed.text": "Order {number}: check its payment, then capture or cancel the order",
  "refundFailed.title": "A refund could not be sent",
  "refundFailed.text":
    "Order {number}, {amount}: {reason}. Send it from the page of the payment provider",
  "withdrawalToSettle.title": "A withdrawal needs an operator",
  "withdrawalToSettle.text": "Order {number}: settle the withdrawal and refund it within 14 days",
  "invoiceNotIssued.title": "An invoice could not be issued",
  "invoiceNotIssued.text":
    "Order {number}: its invoice or a credit note is missing. The log says why",
  "disputeOpened.title": "A customer disputes a payment",
  "disputeOpened.text":
    "Order {number}, {amount} (reference {reference}): answer before {date}, or the money is lost",
  "disputeDue.title": "The deadline of a dispute is near",
  "disputeDue.text":
    "Order {number}, {amount} (reference {reference}): nobody answered yet, and the deadline is {date}",
  "disputeWon.title": "A dispute was won",
  "disputeWon.text": "Order {number}: the store keeps {amount} (reference {reference})",
  "disputeLost.title": "A dispute was lost",
  "disputeLost.text":
    "Order {number}: {amount} went back to the customer (reference {reference}). Correct the invoice if your accountant asks for it",
  "moduleUpdateFailed.title": "An automatic update failed",
  "moduleUpdateFailed.text": "The store runs on its previous version. {names}: {reason}",
};
