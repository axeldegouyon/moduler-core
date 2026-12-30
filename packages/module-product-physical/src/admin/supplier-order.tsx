import type { ReactNode } from "react";
import {
  Address,
  Button,
  type Field,
  FormDrawer,
  post,
  Status,
  Text,
  useAction,
} from "@moduler/sdk/admin";
import type { PhysicalOrder } from "./answers.ts";
import { useText, type Write } from "./text.ts";

/** An order is cancelled at the top of its page: its money goes back too. */
const STAGES = ["RECEIVED", "PREPARING", "SHIPPED", "DELIVERED"] as const;

/** Whether no supplier has the order: the store prepares and ships it. */
const isOwn = (order: Pick<PhysicalOrder, "handoff_status">) => order.handoff_status === "BY_HAND";

/** What is in an order and where it goes: what a supplier's portal asks for, or what to pack. */
export function OrderContent({ order }: { order: PhysicalOrder }) {
  const rows = isOwn(order)
    ? order.items.map(({ id, title, sku, quantity }) => ({
        ...{ id, quantity },
        name: sku ? `${title} (${sku})` : title,
      }))
    : order.lines.map(({ id, quantity, supplier_sku }) => ({ id, quantity, name: supplier_sku }));
  return (
    <div className="flex flex-col gap-2">
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            {row.quantity} × {row.name}
          </li>
        ))}
      </ul>
      <Text>{order.shipping_method_name}</Text>
      {order.recipient && <Address address={order.recipient} />}
    </div>
  );
}

/** @param order An order. @returns The codes that say where it is. */
export function statusOf(order: PhysicalOrder): string[] {
  const { handoff_status, stage, on_hold } = order;
  if (isOwn(order)) return [stage === "RECEIVED" ? "TO_PREPARE" : stage!];
  // Both are the same word once it is cancelled.
  const codes = [handoff_status, ...(stage && stage !== handoff_status ? [stage] : [])];
  return on_hold ? [...codes, "ON_HOLD"] : codes;
}

/** Where an order is, with the parcels, which can be corrected. */
export function Progress({ order, onDone }: { order: PhysicalOrder; onDone: () => void }) {
  const { run } = useAction(onDone);
  const { t } = useText();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-1">
        {statusOf(order).map((code) => (
          <Status key={code} code={code} />
        ))}
      </div>
      {(order.hold_reason ?? order.last_error) && (
        <Text>{order.hold_reason ?? order.last_error}</Text>
      )}
      {order.shipments.map((shipment) => (
        <div key={shipment.id} className="flex flex-wrap items-center gap-2">
          <Text>
            {shipment.carrier}{" "}
            {shipment.tracking_url ? (
              <a href={shipment.tracking_url} target="_blank" rel="noreferrer" className="link">
                {shipment.tracking_number}
              </a>
            ) : (
              shipment.tracking_number
            )}
          </Text>
          <FormDrawer
            button={t("supplierOrder.correct")}
            title={t("supplierOrder.correctTitle")}
            fields={parcelFields(t, shipment)}
            onSubmit={(body) =>
              run(
                () =>
                  post(`product-physical/orders/${order.order_id}/parcels/${shipment.id}`, body),
                t("supplierOrder.corrected"),
              )
            }
          />
        </div>
      ))}
    </div>
  );
}

/** The dates of each stage, and who or what reported it. */
export function StageHistory({ order }: { order: PhysicalOrder }) {
  const { dateTime, words } = useText();
  return (
    <ol>
      {[...order.stage_events]
        .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
        .map((event) => (
          <li key={event.id}>
            {words(event.stage)}: {dateTime(event.occurred_at)} ({words(event.source)})
          </li>
        ))}
    </ol>
  );
}

/**
 * List the fields of a parcel.
 *
 * @param t Writes the texts.
 * @param parcel The parcel to correct; a new one is optional.
 * @returns The fields.
 */
function parcelFields(t: Write, parcel?: PhysicalOrder["shipments"][number]): Field[] {
  const required = parcel !== undefined;
  return [
    { name: "carrier", label: t("supplierOrder.carrier"), value: parcel?.carrier, required },
    {
      name: "tracking_number",
      label: t("supplierOrder.trackingNumber"),
      value: parcel?.tracking_number,
      required,
      ...(!required && { hint: t("supplierOrder.parcelHint") }),
    },
    {
      name: "tracking_url",
      label: t("supplierOrder.trackingLink"),
      type: "url",
      value: parcel?.tracking_url,
      required: false,
    },
  ];
}

/** What an operator can do with an order, whoever delivers it. */
export function OrderActions(props: {
  orderId: string;
  /** Undefined while nobody prepares it. */
  order?: PhysicalOrder;
  /** What to copy when it is placed by hand. */
  children?: ReactNode;
  onDone: () => void;
}) {
  const { orderId, order, onDone } = props;
  const { run } = useAction(onDone);
  const { t, words } = useText();
  const isOurs = order !== undefined && isOwn(order);
  return (
    <div className="flex flex-wrap gap-2">
      {order?.handoff_status === "IN_MANUAL_QUEUE" && (
        <FormDrawer
          button={t("supplierOrder.placed")}
          title={t("supplierOrder.placedTitle")}
          fields={[{ name: "supplier_ref", label: t("supplierOrder.placedRef") }]}
          onSubmit={(body) =>
            run(
              () => post(`product-physical/to-ship/${order.id}/placed`, body),
              t("supplierOrder.placedDone"),
            )
          }
        >
          {props.children}
        </FormDrawer>
      )}
      <FormDrawer
        button={t("supplierOrder.update")}
        title={t("supplierOrder.updateTitle")}
        description={t(isOurs ? "supplierOrder.updateTextOwn" : "supplierOrder.updateText")}
        fields={[
          {
            name: "stage",
            label: t("supplierOrder.stage"),
            type: "select",
            options: STAGES,
            optionLabel: (stage) => words(stage === "RECEIVED" ? "TO_PREPARE" : stage),
            value: order?.stage,
          },
          ...parcelFields(t),
        ]}
        onSubmit={({ stage, ...parcel }) => {
          const hasParcel = Object.keys(parcel).length > 0;
          const body = { stage, ...(hasParcel && { parcel }) };
          return run(
            () => post(`product-physical/orders/${orderId}/stage`, body),
            t("supplierOrder.updateDone"),
          );
        }}
      />
      <Button asChild>
        <a
          href={`/admin/product-physical/orders/${orderId}/packing-slip`}
          target="_blank"
          rel="noreferrer"
        >
          {t("supplierOrder.packingSlip")}
        </a>
      </Button>
    </div>
  );
}
