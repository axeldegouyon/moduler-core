import { useState } from "react";
import { Front } from "./front";
import { FrontForm } from "./front-form";
import { Button, request, Text, useText } from "../ui";

type Step = "PASSWORD" | "CODE" | "BACKUP_CODE" | "FORGOTTEN" | "SENT";

/** Asks for the password, then for the second factor. */
export function SignIn(props: {
  /** Called with the password: whoever has no second factor yet needs it to set one up. */
  onDone: (password: string) => void;
}) {
  const { t } = useText();
  const [step, setStep] = useState<Step>("PASSWORD");
  const [password, setPassword] = useState("");
  const send = <T,>(path: string, body: object) =>
    request<T>(`/auth/${path}`, { method: "POST", body });
  const go = (label: string, next: Step) => (
    <Button variant="transparent" onClick={() => setStep(next)}>
      {label}
    </Button>
  );
  const email = {
    ...{ name: "email", label: t("common.email"), autoComplete: "username" },
    type: "email",
  } as const;

  if (step === "SENT") {
    return (
      <Front title={t("session.forgotten")}>
        <Text role="status">{t("session.linkSent")}</Text>
        {go(t("session.back"), "PASSWORD")}
      </Front>
    );
  }
  if (step === "FORGOTTEN") {
    return (
      <Front title={t("session.forgotten")} intro={t("session.forgottenText")}>
        <FrontForm
          key={step}
          fields={[email]}
          submit={t("session.sendLink")}
          onSubmit={async (values) => {
            await send("request-password-reset", values);
            setStep("SENT");
          }}
        >
          {go(t("session.back"), "PASSWORD")}
        </FrontForm>
      </Front>
    );
  }
  if (step === "PASSWORD") {
    return (
      <Front title={t("session.signIn")}>
        <FrontForm
          key={step}
          fields={[
            email,
            {
              ...{ name: "password", label: t("session.password"), type: "password" },
              autoComplete: "current-password",
            },
          ]}
          submit={t("session.signIn")}
          onSubmit={async (values) => {
            const answer = await send<{ twoFactorRedirect?: boolean }>("sign-in/email", values);
            setPassword(values.password!);
            if (answer.twoFactorRedirect) setStep("CODE");
            else props.onDone(values.password!);
          }}
        >
          {go(t("session.forgotten"), "FORGOTTEN")}
        </FrontForm>
      </Front>
    );
  }
  const isBackup = step === "BACKUP_CODE";
  return (
    <Front title={t("session.signIn")}>
      <FrontForm
        key={step}
        fields={[
          {
            name: "code",
            label: t(isBackup ? "secondFactor.backupCode" : "secondFactor.code"),
            autoComplete: "one-time-code",
          },
        ]}
        submit={t("session.signIn")}
        onSubmit={async ({ code = "" }) => {
          await send(`two-factor/${isBackup ? "verify-backup-code" : "verify-totp"}`, {
            code: code.replaceAll(" ", ""),
          });
          props.onDone(password);
        }}
      >
        {isBackup
          ? go(t("secondFactor.useApp"), "CODE")
          : go(t("secondFactor.useBackup"), "BACKUP_CODE")}
        {go(t("session.back"), "PASSWORD")}
      </FrontForm>
    </Front>
  );
}
