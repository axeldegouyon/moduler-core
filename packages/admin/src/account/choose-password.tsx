import { useState } from "react";
import { Link } from "react-router";
import { Front } from "./front";
import { FrontForm } from "./front-form";
import { Button, request, Text, useText } from "../ui";

/** Where the link of an invitation, or of a forgotten password, leads. */
export function ChoosePassword({ isInvite }: { isInvite?: boolean }) {
  const { t } = useText();
  const [isDone, setDone] = useState(false);
  // After the #, so that no server and no log ever sees it.
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get("token"));
  const title = t(isInvite ? "session.welcome" : "session.newPassword");
  if (isDone || !token) {
    return (
      <Front title={title}>
        <Text role="status">{t(isDone ? "session.passwordSaved" : "session.badLink")}</Text>
        <Button variant="primary" asChild>
          <Link to="/">{t("session.signIn")}</Link>
        </Button>
      </Front>
    );
  }
  return (
    <Front title={title} intro={isInvite ? t("session.welcomeText") : undefined}>
      <FrontForm
        fields={[
          {
            name: "newPassword",
            label: t("session.newPassword"),
            type: "password",
            autoComplete: "new-password",
          },
        ]}
        submit={t("common.save")}
        onSubmit={async ({ newPassword }) => {
          await request("/auth/reset-password", { method: "POST", body: { newPassword, token } });
          setDone(true);
        }}
      />
    </Front>
  );
}
