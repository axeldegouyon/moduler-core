import { useState } from "react";
import { renderSVG } from "uqr";
import { Front } from "./front";
import { FrontForm } from "./front-form";
import { Button, Checkbox, Label, request, Text, useText } from "../ui";

/** What the server gives to set up a second factor. */
interface Enabled {
  totpURI: string;
  backupCodes: string[];
}

/** The codes that open the account once each, when the phone is lost. */
export function BackupCodes(props: { codes: string[]; onDone: () => void }) {
  const { codes, onDone } = props;
  const { t } = useText();
  const [isKept, setKept] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <Text>{t("secondFactor.codesText")}</Text>
      <ul className="bg-page grid grid-cols-2 gap-2 rounded-lg p-4 font-mono">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button onClick={() => void navigator.clipboard.writeText(codes.join("\n"))}>
        {t("common.copy")}
      </Button>
      <Label className="flex items-center gap-2">
        <Checkbox checked={isKept} onChange={({ target }) => setKept(target.checked)} />
        {t("secondFactor.kept")}
      </Label>
      <Button variant="primary" disabled={!isKept} onClick={onDone}>
        {t("common.continue")}
      </Button>
    </div>
  );
}

/** Sets up the second factor, which every account of the admin needs. */
export function SecondFactorSetup(props: {
  /** What they have just typed in to sign in; it is asked when the page was opened again. */
  password: string | null;
  onDone: () => void;
  onSignOut: () => void;
}) {
  const { password, onDone, onSignOut } = props;
  const { t } = useText();
  const [enabled, setEnabled] = useState<Enabled | null>(null);
  const [isVerified, setVerified] = useState(false);
  const enable = async (typed: string) =>
    setEnabled(
      await request<Enabled>("/auth/two-factor/enable", {
        method: "POST",
        body: { password: typed },
      }),
    );
  const signOut = (
    <Button variant="transparent" onClick={onSignOut}>
      {t("session.signOut")}
    </Button>
  );
  if (!enabled) {
    return (
      <Front title={t("secondFactor.title")} intro={t("secondFactor.intro")}>
        <FrontForm
          fields={
            password
              ? []
              : [
                  {
                    name: "password",
                    label: t("session.password"),
                    type: "password",
                    autoComplete: "current-password",
                  },
                ]
          }
          submit={t("secondFactor.start")}
          onSubmit={(values) => enable(password ?? values.password!)}
        >
          {signOut}
        </FrontForm>
      </Front>
    );
  }
  if (isVerified) {
    return (
      <Front title={t("secondFactor.codes")}>
        <BackupCodes codes={enabled.backupCodes} onDone={onDone} />
      </Front>
    );
  }
  const { totpURI } = enabled;
  return (
    <Front title={t("secondFactor.title")} intro={t("secondFactor.scan")}>
      <img
        alt={t("secondFactor.qr")}
        src={`data:image/svg+xml,${encodeURIComponent(renderSVG(totpURI, { border: 2 }))}`}
        className="mx-auto size-48 rounded-lg bg-white"
      />
      <Text isSmall isSubtle className="text-center break-all">
        {t("secondFactor.byHand")} <code>{new URL(totpURI).searchParams.get("secret")}</code>
      </Text>
      <FrontForm
        fields={[{ name: "code", label: t("secondFactor.code"), autoComplete: "one-time-code" }]}
        submit={t("common.continue")}
        onSubmit={async ({ code = "" }) => {
          const body = { code: code.replaceAll(" ", "") };
          await request("/auth/two-factor/verify-totp", { method: "POST", body });
          setVerified(true);
        }}
      >
        {signOut}
      </FrontForm>
    </Front>
  );
}
