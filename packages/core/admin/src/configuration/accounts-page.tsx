import type { Operator, SignInLog } from "../server";
import {
  Button,
  ConfirmButton,
  DataTable,
  type Field,
  FormDrawer,
  ListSearch,
  Page,
  Pager,
  Panel,
  post,
  Ready,
  remove,
  Status,
  useAction,
  useApi,
  useList,
  useText,
} from "../ui";

const ROLES = ["OWNER", "MANAGER", "SUPPORT"] as const;

/** Who signed in to the store, and who tried to. */
function SignIns() {
  const { t, words, dateTime } = useText();
  const list = useList();
  const log = useApi<SignInLog>(`logs/sign-ins?${list.query}`);
  return (
    <Panel title={t("accounts.signIns")}>
      <ListSearch
        hasDays
        list={list}
        label={t("accounts.signInsSearch")}
        choices={[
          {
            ...{ name: "outcome", label: t("common.status") },
            options: ["SUCCEEDED", "FAILED", "DELAYED"],
          },
        ]}
      />
      <Ready of={log}>
        {({ sign_ins, count }) => (
          <>
            <DataTable
              rows={sign_ins}
              empty={t("accounts.noSignIns")}
              columns={[
                { label: t("common.date"), cell: (row) => dateTime(row.occurred_at) },
                {
                  label: t("accounts.who"),
                  cell: (row) => `${row.email ?? "–"} (${words(row.actor_type)})`,
                },
                { label: t("accounts.method"), cell: (row) => words(row.method) },
                { label: t("common.status"), cell: (row) => <Status code={row.outcome} /> },
                { label: t("accounts.ip"), cell: (row) => row.ip_address ?? "–" },
                {
                  label: t("accounts.device"),
                  cell: (row) => <span className="break-words text-xs">{row.device ?? "–"}</span>,
                },
              ]}
            />
            <Pager list={list} count={count} />
          </>
        )}
      </Ready>
    </Panel>
  );
}

/** The people who use the admin, what they may do, and their sign-ins. */
export function AccountsPage() {
  const { t } = useText();
  const loaded = useApi<{ accounts: Operator[] }>("accounts");
  const { isRunning, run } = useAction(loaded.reload);
  const fields = (row?: Operator): Field[] => [
    { name: "name", label: t("common.name"), value: row?.name, maxLength: 200 },
    { name: "email", label: t("common.email"), type: "email", value: row?.email },
    { name: "phone", label: t("common.phone"), value: row?.phone, required: false },
    {
      name: "role",
      label: t("accounts.role"),
      type: "select",
      options: ROLES,
      value: row?.role ?? "SUPPORT",
    },
  ];
  /** Send only what changed; a field that was emptied becomes null. */
  const change = (row: Operator, values: Record<string, string>) => {
    const changes = Object.fromEntries(
      fields(row).flatMap(({ name }) => {
        const value = values[name] ?? null;
        return value === (row[name as keyof Operator] ?? null) ? [] : [[name, value]];
      }),
    );
    if (Object.keys(changes).length === 0) return Promise.resolve(true);
    return run(() => post(`accounts/${row.id}`, changes), t("accounts.saved"));
  };
  return (
    <Page
      title={t("menu.accounts")}
      intro={t("accounts.intro")}
      actions={
        loaded.data && (
          <FormDrawer
            isPrimary
            button={t("accounts.invite")}
            title={t("accounts.invite")}
            description={t("accounts.inviteText")}
            fields={fields()}
            onSubmit={(body) => run(() => post("accounts", body), t("accounts.invited"))}
          />
        )
      }
    >
      <Panel>
        <Ready of={loaded}>
          {({ accounts }) => (
            <DataTable
              rows={accounts}
              empty={t("accounts.none")}
              columns={[
                {
                  label: t("common.name"),
                  cell: (row) => row.name || "–",
                },
                { label: t("common.email"), cell: (row) => row.email },
                { label: t("common.phone"), cell: (row) => row.phone ?? "–" },
                {
                  label: t("accounts.role"),
                  cell: (row) => <Status code={row.role ?? "NO_ACCESS"} />,
                },
                { label: t("common.status"), cell: (row) => <Status code={row.status} /> },
                {
                  label: t("common.actions"),
                  cell: (row) => (
                    <div className="flex flex-wrap gap-2">
                      <FormDrawer
                        button={t("common.edit")}
                        title={t("accounts.edit")}
                        fields={fields(row)}
                        onSubmit={(values) => change(row, values)}
                      />
                      {row.status === "INVITED" && (
                        <Button
                          disabled={isRunning}
                          onClick={() =>
                            run(() => post(`accounts/${row.id}/resend`), t("accounts.invited"))
                          }
                        >
                          {t("accounts.resend")}
                        </Button>
                      )}
                      <ConfirmButton
                        button={t("accounts.remove")}
                        title={t("accounts.removeTitle", { email: row.email ?? row.name })}
                        description={t("accounts.removeText")}
                        disabled={isRunning}
                        onConfirm={() =>
                          run(() => remove(`accounts/${row.id}`), t("accounts.removed"))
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
      <SignIns />
    </Page>
  );
}
