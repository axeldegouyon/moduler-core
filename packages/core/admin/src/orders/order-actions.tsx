import { decimalsOf, roundMoney } from "@moduler/config/browser";
import { useRef, useState } from "react";
import type { Order } from "../server";
import { Button, ConfirmButton, FormDrawer, FormField, post, useAction, useText } from "../ui";

/** Whether the parcel has left: the order can then only come back. */
export const hasLeft = (order: Order): boolean =>
  order.supplier_orders.some(({ stage }) => stage === "SHIPPED" || stage === "DELIVERED");

/** @param order An order. @returns What the store has of its money, less what it gave back. */
export function keptOf({ payments, currency_code }: Order): number {
  const kept = payments
    .filter(({ paid_at }) => paid_at)
    .reduce((sum, { amount, refunded }) => sum + amount - refunded, 0);
  return roundMoney(kept, currency_code);
}

/** Asks how many units of each line, with a field for each. */
export function QuantityFields(props: {
  lines: readonly { id: string; title: string; most: number }[];
  /** Whether everything is chosen at first. */
  isAll?: boolean;
}) {
  return props.lines.map(({ id, title, most }) => (
    <FormField
      key={id}
      field={{
        ...{ name: `line.${id}`, label: `${title} (${most})`, type: "number" },
        ...{ min: 0, max: most, step: 1, value: props.isAll ? most : 0 },
      }}
    />
  ));
}

/** @param values The form. @returns The units of each line. */
export const readQuantities = (values: Readonly<Record<string, string>>) =>
  Object.entries(values).flatMap(([name, value]) =>
    name.startsWith("line.") ? [{ id: name.slice("line.".length), quantity: Number(value) }] : [],
  );

/** Gives money back without waiting for a return, such as a gesture. */
export function RefundButton({ order, onDone }: { order: Order; onDone: () => void }) {
  const { t, money } = useText();
  const { run } = useAction(onDone);
  // The same key for every attempt of one form, so that a second click gives the money back once.
  const key = useRef(crypto.randomUUID());
  const kept = keptOf(order);
  const smallest = Number((10 ** -decimalsOf(order.currency_code)).toFixed(3));
  if (kept <= 0) return null;
  return (
    <FormDrawer
      button={t("orderPage.refund")}
      title={t("orderPage.refund")}
      submit={t("orderPage.refund")}
      description={t("orderPage.refundText", { amount: money(kept, order.currency_code) })}
      fields={[
        {
          ...{ name: "amount", type: "number", min: smallest, max: kept, step: smallest },
          label: `${t("common.amount")} (${order.currency_code.toUpperCase()})`,
        },
        { name: "note", label: t("common.reason"), required: false, maxLength: 500 },
      ]}
      onSubmit={async ({ amount, note }) => {
        const body = { amount: Number(amount), key: key.current, ...(note && { note }) };
        const isDone = await run(
          () => post(`orders/${order.id}/refunds`, body),
          t("orderPage.refundAsked"),
        );
        if (isDone) key.current = crypto.randomUUID();
        return isDone;
      }}
    />
  );
}

/** Opens a return: the customer gets an email that says how to send the goods. */
export function ReturnButton({ order, onDone }: { order: Order; onDone: () => void }) {
  const { t } = useText();
  const { run } = useAction(onDone);
  const coming = (id: string) =>
    order.returns
      .filter(({ status }) => status === "REQUESTED")
      .flatMap(({ lines }) => lines)
      .reduce((sum, line) => sum + (line.order_line_id === id ? line.quantity : 0), 0);
  const lines = order.lines
    .map(({ id, title, current_quantity }) => ({
      ...{ id, title, most: current_quantity - coming(id) },
    }))
    .filter(({ most }) => most > 0);
  if (!hasLeft(order) || lines.length === 0) return null;
  return (
    <FormDrawer
      button={t("orderPage.openReturn")}
      title={t("orderPage.openReturn")}
      submit={t("orderPage.openReturn")}
      description={t("orderPage.openReturnText")}
      onSubmit={(values) =>
        run(
          () => post(`orders/${order.id}/returns`, { items: readQuantities(values) }),
          t("orderPage.returnOpened"),
        )
      }
    >
      <QuantityFields lines={lines} />
    </FormDrawer>
  );
}

/** What can be done with a whole order. */
export function OrderButtons({ order, onDone }: { order: Order; onDone: () => void }) {
  const { t } = useText();
  const { isRunning, run } = useAction(onDone);
  const [isAsked, setAsked] = useState(false);
  const isCancelled = order.status === "CANCELLED";
  const isWaiting = order.payments.some(({ status }) =>
    ["WAITING", "PENDING", "HELD"].includes(status),
  );
  return (
    <>
      {!isCancelled && isWaiting && (
        <Button
          disabled={isRunning || isAsked}
          onClick={async () => {
            setAsked(true);
            await run(() => post(`orders/${order.id}/settle`), t("orderPage.settled"));
            setAsked(false);
          }}
        >
          {t("orderPage.settle")}
        </Button>
      )}
      <RefundButton order={order} onDone={onDone} />
      <ReturnButton order={order} onDone={onDone} />
      {!isCancelled && !hasLeft(order) && (
        <ConfirmButton
          button={t("orderPage.cancel")}
          title={t("orderPage.cancelTitle", { number: order.number })}
          description={t("orderPage.cancelText")}
          disabled={isRunning}
          onConfirm={() => run(() => post(`orders/${order.id}/cancel`), t("orderPage.cancelled"))}
        />
      )}
    </>
  );
}
