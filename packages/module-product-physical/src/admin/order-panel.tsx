import {
  type AdminSlots,
  CheckField,
  ConfirmButton,
  DataTable,
  FormDrawer,
  Panel,
  post,
  Ready,
  remove,
  Status,
  useAction,
  useApi,
} from "@moduler/sdk/admin";
import physicalModule from "../index.ts";
import type { PhysicalOrder, ReturnedParcel } from "./answers.ts";
import { QuantityFields, readQuantities } from "./quantity-fields.tsx";
import { OrderActions, Progress, StageHistory } from "./supplier-order.tsx";
import { useText } from "./text.ts";

type Props = AdminSlots["order"];

/** Who prepares the order, and where it is. */
function DeliveryPanel({ order, row, onDone }: Props & { row: PhysicalOrder | null }) {
  const { t, day } = useText();
  const [shipping] = order.shippings;
  const { estimated_from: from, estimated_to: to } = shipping ?? {};
  return (
    <Panel
      title={t("orderPage.delivery")}
      actions={
        row &&
        order.status === "OPEN" && <OrderActions orderId={order.id} order={row} onDone={onDone} />
      }
    >
      <DataTable
        rows={row ? [row] : []}
        empty={t("parcels.notSent")}
        columns={[
          { label: t("parcels.progress"), cell: (one) => <Progress order={one} onDone={onDone} /> },
          {
            label: t("supplierPage.method"),
            cell: ({ shipping_method_name }) => shipping_method_name ?? shipping?.name ?? "–",
          },
          {
            label: t("common.reference"),
            cell: ({ supplier_name, supplier_ref }) =>
              [supplier_name, supplier_ref].filter(Boolean).join(" · ") || "–",
          },
          { label: t("parcels.history"), cell: (one) => <StageHistory order={one} /> },
          {
            label: t("parcels.expected"),
            cell: () =>
              from ? t("parcels.expectedDates", { from: day(from), to: day(to!) }) : "–",
          },
        ]}
      />
    </Panel>
  );
}

/** Opens a return: the customer gets an email that says how to send the goods. */
function ReturnButton({ order, returns, onDone }: Props & { returns: ReturnedParcel[] }) {
  const { t } = useText();
  const { run } = useAction(onDone);
  const coming = (id: string) =>
    returns
      .filter(({ status }) => status === "REQUESTED")
      .flatMap(({ lines }) => lines)
      .reduce((sum, line) => sum + (line.order_line_id === id ? line.quantity : 0), 0);
  const lines = order.lines
    .filter(({ kind }) => kind === physicalModule.name)
    .map(({ id, title, current_quantity }) => ({
      ...{ id, title, most: current_quantity - coming(id) },
    }))
    .filter(({ most }) => most > 0);
  if (lines.length === 0) return null;
  return (
    <FormDrawer
      button={t("returns.open")}
      title={t("returns.open")}
      submit={t("returns.open")}
      description={t("returns.openText")}
      onSubmit={(values) =>
        run(
          () =>
            post(`product-physical/orders/${order.id}/returns`, { items: readQuantities(values) }),
          t("returns.opened"),
        )
      }
    >
      <QuantityFields lines={lines} />
    </FormDrawer>
  );
}

/** What comes back, or came back. */
function ReturnsPanel({ order, returns, onDone }: Props & { returns: ReturnedParcel[] }) {
  const { t, dateTime } = useText();
  const { isRunning, run } = useAction(onDone);
  const titleOf = (id: string) => order.lines.find((line) => line.id === id)?.title ?? "–";
  return (
    <Panel
      title={t("returns.title")}
      actions={<ReturnButton order={order} returns={returns} onDone={onDone} />}
    >
      <DataTable
        rows={returns}
        empty={t("returns.none")}
        columns={[
          { label: t("common.date"), cell: (row) => dateTime(row.created_at) },
          { label: t("common.status"), cell: ({ status }) => <Status code={status} /> },
          {
            label: t("orderPage.items"),
            cell: ({ lines, status }) => (
              <ul>
                {lines.map((line) => (
                  <li key={line.order_line_id}>
                    {status === "RECEIVED" ? line.received_quantity : line.quantity} ×{" "}
                    {titleOf(line.order_line_id)}
                  </li>
                ))}
              </ul>
            ),
          },
          {
            label: t("common.actions"),
            cell: ({ id, status, lines }) =>
              status === "REQUESTED" && (
                <div className="flex flex-wrap gap-2">
                  <FormDrawer
                    button={t("returns.receive")}
                    title={t("returns.receive")}
                    submit={t("returns.receive")}
                    description={t("returns.receiveText")}
                    onSubmit={(values) =>
                      run(
                        () =>
                          post(`product-physical/orders/${order.id}/returns/${id}/receive`, {
                            items: readQuantities(values),
                            is_sellable: "is_sellable" in values,
                          }),
                        t("returns.received"),
                      )
                    }
                  >
                    <QuantityFields
                      isAll
                      lines={lines.map((line) => ({
                        id: line.order_line_id,
                        title: titleOf(line.order_line_id),
                        most: line.quantity,
                      }))}
                    />
                    <CheckField
                      name="is_sellable"
                      label={t("returns.isSellable")}
                      hint={t("returns.isSellableHint")}
                      isChecked
                    />
                  </FormDrawer>
                  <ConfirmButton
                    button={t("returns.cancel")}
                    title={t("returns.cancel")}
                    description={t("returns.cancelText")}
                    disabled={isRunning}
                    onConfirm={() =>
                      run(
                        () => remove(`product-physical/orders/${order.id}/returns/${id}`),
                        t("returns.cancelled"),
                      )
                    }
                  />
                </div>
              ),
          },
        ]}
      />
    </Panel>
  );
}

/** The parcels of an order, those that leave and those that come back. */
export default function OrderPanel({ order, onDone }: Props) {
  const isOurs = order.lines.some(({ kind }) => kind === physicalModule.name);
  const loaded = useApi<{ order: PhysicalOrder | null; returns: ReturnedParcel[] }>(
    isOurs ? `product-physical/orders/${order.id}` : null,
  );
  if (!isOurs) return null;
  const reload = () => {
    loaded.reload();
    onDone();
  };
  return (
    <Ready of={loaded}>
      {({ order: row, returns }) => {
        const hasLeft = row?.stage === "SHIPPED" || row?.stage === "DELIVERED";
        return (
          <>
            <DeliveryPanel order={order} row={row} onDone={reload} />
            {(hasLeft || returns.length > 0) && (
              <ReturnsPanel order={order} returns={returns} onDone={reload} />
            )}
          </>
        );
      }}
    </Ready>
  );
}
