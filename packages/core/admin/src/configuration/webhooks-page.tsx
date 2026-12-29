import { useState } from "react";
import type { Delivery, Endpoint } from "../server";
import {
  Button,
  Checkbox,
  ConfirmButton,
  DataTable,
  FormDrawer,
  Label,
  Labelled,
  Page,
  Panel,
  post,
  Ready,
  remove,
  Select,
  Status,
  Text,
  useAction,
  useApi,
  useText,
} from "../ui";

/** The events that an endpoint may receive, by purpose. */
type EventNames = Record<Endpoint["purpose"], string[]>;

/** The form of an endpoint, new or not. */
function EndpointForm(props: {
  row?: Endpoint;
  eventNames: EventNames;
  onSubmit: (body: object) => Promise<boolean>;
}) {
  const { row, eventNames, onSubmit } = props;
  const { t, words } = useText();
  const [purpose, setPurpose] = useState<Endpoint["purpose"]>(row?.purpose ?? "OPERATIONS");
  const [chosen, setChosen] = useState<string[]>(row?.event_types ?? []);
  return (
    <FormDrawer
      isPrimary={!row}
      button={row ? t("common.edit") : t("webhooks.add")}
      title={row ? t("webhooks.edit") : t("webhooks.add")}
      fields={[{ name: "url", label: t("webhooks.url"), type: "url", value: row?.url }]}
      onSubmit={(values) => {
        const event_types = chosen.filter((name) => eventNames[purpose].includes(name));
        return onSubmit({ ...values, purpose, event_types });
      }}
    >
      <Labelled label={t("webhooks.purpose")} hint={t("webhooks.purposeHint")}>
        {(id) => (
          <Select
            id={id}
            value={purpose}
            onChange={({ target }) => setPurpose(target.value as Endpoint["purpose"])}
          >
            {(["OPERATIONS", "MARKETING"] as const).map((one) => (
              <option key={one} value={one}>
                {words(one)}
              </option>
            ))}
          </Select>
        )}
      </Labelled>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm">{t("webhooks.events")}</legend>
        {eventNames[purpose].map((name) => (
          <div key={name} className="flex items-center gap-2">
            <Checkbox
              id={`event-${name}`}
              checked={chosen.includes(name)}
              onChange={({ target }) =>
                setChosen(
                  target.checked ? [...chosen, name] : chosen.filter((other) => other !== name),
                )
              }
            />
            <Label htmlFor={`event-${name}`}>{name}</Label>
          </div>
        ))}
      </fieldset>
    </FormDrawer>
  );
}

/** What was sent to an endpoint, with a way to send it again. */
function Deliveries({ endpoint }: { endpoint: Endpoint }) {
  const { t, dateTime } = useText();
  const log = useApi<{ deliveries: Delivery[] }>(`webhooks/${endpoint.id}/deliveries`);
  const { isRunning, run } = useAction(log.reload);
  return (
    <Panel
      title={t("webhooks.deliveriesTo", { url: endpoint.url })}
      actions={<Button onClick={log.reload}>{t("webhooks.refresh")}</Button>}
    >
      <Ready of={log}>
        {(data) => (
          <>
            <DataTable
              rows={data.deliveries}
              empty={t("webhooks.noDeliveries")}
              columns={[
                { label: t("webhooks.event"), cell: (row) => row.name },
                { label: t("webhooks.happened"), cell: (row) => dateTime(row.created_at) },
                { label: t("common.status"), cell: (row) => <Status code={row.status} /> },
                { label: t("webhooks.attempts"), cell: (row) => row.attempts },
                { label: t("webhooks.answer"), cell: (row) => row.response_code ?? "–" },
                { label: t("webhooks.sent"), cell: (row) => dateTime(row.sent_at) },
                {
                  label: t("common.actions"),
                  cell: (row) =>
                    row.status !== "PENDING" && (
                      <Button
                        disabled={isRunning}
                        onClick={() =>
                          run(() => post(`deliveries/${row.id}/resend`), t("webhooks.resent"))
                        }
                      >
                        {t("webhooks.resend")}
                      </Button>
                    ),
                },
              ]}
            />
          </>
        )}
      </Ready>
    </Panel>
  );
}

/** Addresses of other tools that receive the store's events. */
export function WebhooksPage() {
  const { t } = useText();
  const endpoints = useApi<{ endpoints: Endpoint[]; event_names: EventNames }>("webhooks");
  const { isRunning, run } = useAction(endpoints.reload);
  const [secret, setSecret] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = endpoints.data?.endpoints.find((endpoint) => endpoint.id === openId);
  const change = (id: string, body: object, success: string) =>
    run(() => post(`webhooks/${id}`, body), success);
  return (
    <Page
      title={t("menu.webhooks")}
      actions={
        endpoints.data && (
          <EndpointForm
            eventNames={endpoints.data.event_names}
            onSubmit={(body) =>
              run(async () => {
                const created = await post<{ secret: string }>("webhooks", body);
                setSecret(created.secret);
              }, t("webhooks.added"))
            }
          />
        )
      }
    >
      <Panel>
        {secret && (
          <div className="flex flex-wrap items-center gap-2 px-6 py-4" role="status">
            <Text>{t("webhooks.secret")}</Text>
            <code className="bg-page rounded-md px-2 py-1 break-all select-all">{secret}</code>
            <Button onClick={() => setSecret(null)}>{t("webhooks.done")}</Button>
          </div>
        )}
        <Ready of={endpoints}>
          {(data) => (
            <DataTable
              rows={data.endpoints}
              empty={t("webhooks.none")}
              columns={[
                { label: t("webhooks.address"), cell: (row) => row.url },
                { label: t("webhooks.events"), cell: (row) => row.event_types.join(", ") },
                { label: t("webhooks.purpose"), cell: (row) => <Status code={row.purpose} /> },
                {
                  label: t("webhooks.state"),
                  cell: (row) => (
                    <>
                      <Status code={row.is_active ? "ACTIVE" : "OFF"} />
                      {row.consecutive_failures > 0 &&
                        ` ${t("webhooks.failures", { count: row.consecutive_failures })}`}
                    </>
                  ),
                },
                {
                  label: t("common.actions"),
                  cell: (row) => (
                    <div className="flex flex-wrap gap-2">
                      <EndpointForm
                        row={row}
                        eventNames={data.event_names}
                        onSubmit={(body) => change(row.id, body, t("webhooks.saved"))}
                      />
                      <Button
                        disabled={isRunning}
                        onClick={() =>
                          change(
                            row.id,
                            { is_active: !row.is_active },
                            row.is_active ? t("webhooks.turnedOff") : t("webhooks.turnedOn"),
                          )
                        }
                      >
                        {row.is_active ? t("webhooks.turnOff") : t("webhooks.turnOn")}
                      </Button>
                      <Button
                        disabled={isRunning}
                        onClick={() =>
                          run(async () => {
                            const { is_accepted, response_code } = await post<{
                              is_accepted: boolean;
                              response_code: number | null;
                            }>(`webhooks/${row.id}/try`);
                            if (!is_accepted) {
                              throw new Error(
                                t("webhooks.testRefused", {
                                  answer: response_code ?? t("webhooks.noAnswer"),
                                }),
                              );
                            }
                          }, t("webhooks.testAccepted"))
                        }
                      >
                        {t("webhooks.test")}
                      </Button>
                      <Button onClick={() => setOpenId(row.id === openId ? null : row.id)}>
                        {t("webhooks.deliveries")}
                      </Button>
                      <ConfirmButton
                        button={t("webhooks.newSecret")}
                        title={t("webhooks.newSecretTitle")}
                        description={t("webhooks.newSecretText")}
                        disabled={isRunning}
                        onConfirm={() =>
                          run(async () => {
                            const answer = await post<{ secret: string }>(
                              `webhooks/${row.id}/secret`,
                            );
                            setSecret(answer.secret);
                          }, t("webhooks.newSecretDone"))
                        }
                      />
                      <ConfirmButton
                        button={t("common.delete")}
                        title={t("webhooks.deleteTitle")}
                        description={t("webhooks.deleteText")}
                        disabled={isRunning}
                        onConfirm={() =>
                          run(() => remove(`webhooks/${row.id}`), t("webhooks.deleted"))
                        }
                      />
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Ready>
      </Panel>
      {opened && <Deliveries key={opened.id} endpoint={opened} />}
    </Page>
  );
}
