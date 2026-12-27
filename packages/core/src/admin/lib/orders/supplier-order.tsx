import { Button, Text } from "@medusajs/ui";
import type { SupplierRecipient } from "@modulerjs/config";
import { api, useAction } from "../ui/api";
import { useText } from "../ui/text";
import { type Field, FormDrawer, Status } from "../ui/components";

const STAGES = ["RECEIVED", "PREPARING", "SHIPPED", "DELIVERED", "CANCELLED"] as const;

export interface SupplierOrderRow {
  id: string;
  order_id: string;
  order_number?: number;
  handoff_status: string;
  stage: string | null;
  supplier_status: string | null;
  on_hold: boolean;
  hold_reason: string | null;
  supplier_ref: string | null;
  last_error: string | null;
  estimated_delivery_from: string;
  estimated_delivery_to: string;
  created_at: string;
  shipping_method: { name: string; supplier_code: string };
  lines: {
    id: string;
    quantity: number;
    supplier_product: { supplier_sku: string };
  }[];
  /** What the customer ordered. */
  items: { id: string; title: string; sku: string | null; quantity: number }[];
  shipments: {
    id: string;
    carrier: string;
    tracking_number: string;
    tracking_url: string | null;
  }[];
  stage_events: { id: string; stage: string; source: string; occurred_at: string }[];
  /** Only for the orders that the operators place or pack. */
  recipient?: SupplierRecipient;
}

/** Whether no supplier has the order: the store prepares and ships it. */
const isOwn = (order: SupplierOrderRow) => order.handoff_status === "BY_HAND";

/** @param recipient Who receives an order. @returns The lines of the address, as on a parcel. */
function linesOf(recipient: NonNullable<SupplierOrderRow["recipient"]>): string[] {
  const { firstName, lastName, postalCode, city, countryCode, ...others } = recipient;
  const { company, address1, address2, province, phone } = others;
  const town = [postalCode, city].filter(Boolean).join(" ");
  const name = [firstName, lastName].filter(Boolean).join(" ");
  const lines = [name, company, address1, address2, town, province, countryCode?.toUpperCase()];
  return [...lines, phone].flatMap((line) => line || []);
}

/** What is in an order and where it goes: what a supplier's portal asks for, or what to pack. */
export function OrderContent({ order }: { order: SupplierOrderRow }) {
  const rows = isOwn(order)
    ? order.items.map(({ id, title, sku, quantity }) => ({
        id,
        quantity,
        name: sku ? `${title} (${sku})` : title,
      }))
    : order.lines.map(({ id, quantity, supplier_product }) => ({
        id,
        quantity,
        name: supplier_product.supplier_sku,
      }));
  const { name, supplier_code } = order.shipping_method;
  return (
    <div className="flex flex-col gap-2">
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            {row.quantity} × {row.name}
          </li>
        ))}
      </ul>
      <Text size="small">{isOwn(order) ? name : `${name} (${supplier_code})`}</Text>
      {order.recipient && (
        <address className="whitespace-pre-line not-italic">
          {linesOf(order.recipient).join("\n")}
        </address>
      )}
    </div>
  );
}

/** @param order An order. @returns The codes that say where it is. */
function statusOf(order: SupplierOrderRow): string[] {
  const { handoff_status, stage, on_hold } = order;
  if (isOwn(order)) return [stage === "RECEIVED" ? "TO_PREPARE" : stage!];
  // Both are the same word once it is cancelled.
  const codes = [handoff_status, ...(stage && stage !== handoff_status ? [stage] : [])];
  return on_hold ? [...codes, "ON_HOLD"] : codes;
}

/** Where an order is, with the parcels, which can be corrected. */
export function Progress({ order, onDone }: { order: SupplierOrderRow; onDone: () => void }) {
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
        <Text size="small">{order.hold_reason ?? order.last_error}</Text>
      )}
      {order.shipments.map((shipment) => (
        <div key={shipment.id} className="flex flex-wrap items-center gap-2">
          <Text size="small">
            {shipment.carrier}{" "}
            {shipment.tracking_url ? (
              <a
                href={shipment.tracking_url}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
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
                  api(`orders/${order.order_id}/parcels/${shipment.id}`, { method: "POST", body }),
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
export function StageHistory({ order }: { order: SupplierOrderRow }) {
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
function parcelFields(
  t: ReturnType<typeof useText>["t"],
  parcel?: SupplierOrderRow["shipments"][number],
): Field[] {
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
  order?: SupplierOrderRow;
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
              () => api(`supplier-orders/${order.id}/placed`, { method: "POST", body }),
              t("supplierOrder.placedDone"),
            )
          }
        >
          <OrderContent order={order} />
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
            hint: t(isOurs ? "supplierOrder.cancelledHintOwn" : "supplierOrder.cancelledHint"),
          },
          ...parcelFields(t),
        ]}
        onSubmit={({ stage, ...parcel }) => {
          const hasParcel = Object.keys(parcel).length > 0;
          const body = { stage, ...(hasParcel && { parcel }) };
          return run(
            () => api(`orders/${orderId}/stage`, { method: "POST", body }),
            t("supplierOrder.updateDone"),
          );
        }}
      />
      <Button size="small" variant="secondary" asChild>
        <a href={`/admin/moduler/orders/${orderId}/packing-slip`} target="_blank" rel="noreferrer">
          {t("supplierOrder.packingSlip")}
        </a>
      </Button>
    </div>
  );
}
