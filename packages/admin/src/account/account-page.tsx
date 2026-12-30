import { useState } from "react";
import { BackupCodes } from "./second-factor";
import { useSession } from "./session";
import {
  Button,
  Choice,
  Drawer,
  Facts,
  FormDrawer,
  LANGUAGES,
  Page,
  Panel,
  post,
  request,
  Status,
  useAction,
  useLanguage,
  useQuestion,
  useText,
} from "../ui";

/** What an operator changes about themselves. */
export function AccountPage() {
  const { t, nameOf } = useText();
  const { language, choose } = useLanguage();
  const { operator, reload, signOut } = useSession();
  const { run } = useAction();
  const ask = useQuestion();
  const [codes, setCodes] = useState<string[] | null>(null);
  const password = (name: string, label: string, autoComplete: string) =>
    ({ name, label, type: "password", autoComplete }) as const;
  const current = password("password", t("session.password"), "current-password");
  const send = <T,>(path: string, body: object) =>
    request<T>(`/auth/${path}`, { method: "POST", body });
  return (
    <Page title={t("account.title")}>
      <Panel
        title={t("account.profile")}
        actions={
          <FormDrawer
            button={t("common.edit")}
            title={t("account.profile")}
            fields={[{ name: "name", label: t("common.name"), value: operator.name }]}
            onSubmit={(body) =>
              run(async () => {
                await post("accounts/me", body);
                await reload();
              }, t("account.saved"))
            }
          />
        }
      >
        <Facts
          facts={[
            [t("common.name"), operator.name],
            [t("common.email"), operator.email],
            [t("accounts.role"), <Status key="role" code={operator.role} />],
            [
              t("common.language"),
              <Choice
                key="language"
                label={t("common.language")}
                value={language}
                options={LANGUAGES}
                optionLabel={(code) => nameOf("language", code)}
                onChange={choose}
              />,
            ],
          ]}
        />
      </Panel>
      <Panel title={t("account.security")}>
        <div className="flex flex-wrap gap-2 px-6 py-4">
          <FormDrawer
            button={t("account.changePassword")}
            title={t("account.changePassword")}
            description={t("account.changePasswordText")}
            fields={[
              password("currentPassword", t("session.password"), "current-password"),
              password("newPassword", t("session.newPassword"), "new-password"),
            ]}
            onSubmit={(values) =>
              run(
                () => send("change-password", { ...values, revokeOtherSessions: true }),
                t("session.passwordSaved"),
              )
            }
          />
          <FormDrawer
            button={t("account.newCodes")}
            title={t("account.newCodes")}
            description={t("account.newCodesText")}
            fields={[current]}
            submit={t("common.continue")}
            onSubmit={(values) =>
              run(async () => {
                const answer = await send<{ backupCodes: string[] }>(
                  "two-factor/generate-backup-codes",
                  values,
                );
                setCodes(answer.backupCodes);
              }, t("account.newCodesDone"))
            }
          />
          <FormDrawer
            button={t("account.newPhone")}
            title={t("account.newPhone")}
            description={t("account.newPhoneText")}
            fields={[current]}
            submit={t("common.continue")}
            onSubmit={(values) =>
              run(async () => {
                await send("two-factor/disable", values);
                await reload();
              }, t("account.newPhoneDone"))
            }
          />
          <Button
            onClick={async () => {
              const question = { title: t("session.signOut"), description: t("session.outText") };
              if (await ask({ ...question, confirm: t("session.signOut"), isDanger: false })) {
                await signOut();
              }
            }}
          >
            {t("session.signOut")}
          </Button>
        </div>
      </Panel>
      <Drawer
        isOpen={codes !== null}
        onOpenChange={() => setCodes(null)}
        title={t("secondFactor.codes")}
      >
        <div className="px-6 py-4">
          <BackupCodes codes={codes ?? []} onDone={() => setCodes(null)} />
        </div>
      </Drawer>
    </Page>
  );
}
