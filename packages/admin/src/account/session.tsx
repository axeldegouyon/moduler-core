import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { isAllowed } from "@moduler/core/permissions";
import type { Me, Store } from "../server";
import { Front } from "./front";
import { SecondFactorSetup } from "./second-factor";
import { SignIn } from "./sign-in";
import {
  Button,
  type Loaded,
  request,
  RequestError,
  Text,
  useApi,
  useText,
  whenSignedOut,
} from "../ui";

/** Who works in the admin, and for which store. */
export interface Session extends Me {
  /** Read again who it is, after they changed something about themselves. */
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
  /** @param area The first part of a path of the API. @returns Whether they may read it. */
  mayRead: (area: string) => boolean;
  /** @param area The first part of a path of the API. @returns Whether they may change it. */
  mayWrite: (area: string) => boolean;
}

const SessionContext = createContext<Session | null>(null);

/** @returns Who works in the admin. */
export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("Nobody is signed in here");
  return session;
}

type State =
  { is: "LOADING" } | { is: "OUT" } | { is: "AWAY"; message: string } | { is: "IN"; me: Me };

/** Lets in whoever signs in, with their second factor. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const { t } = useText();
  const [state, setState] = useState<State>({ is: "LOADING" });
  const [password, setPassword] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setState({ is: "IN", me: await request<Me>("/admin/accounts/me") });
    } catch (error) {
      const isOut = error instanceof RequestError && error.status === 401;
      setState(isOut ? { is: "OUT" } : { is: "AWAY", message: (error as Error).message });
    }
  }, []);
  useEffect(() => {
    whenSignedOut(() => setState({ is: "OUT" }));
    void reload();
  }, [reload]);
  const signOut = async () => {
    await request("/auth/sign-out", { method: "POST", body: {} }).catch(() => undefined);
    setPassword(null);
    setState({ is: "OUT" });
  };
  if (state.is === "LOADING") {
    return (
      <Text role="status" className="p-6">
        {t("common.loading")}
      </Text>
    );
  }
  if (state.is === "AWAY") {
    return (
      <Front title={t("session.away")}>
        <Text role="alert">{state.message}</Text>
        <Button variant="primary" onClick={() => void reload()}>
          {t("session.again")}
        </Button>
      </Front>
    );
  }
  if (state.is === "OUT") {
    return (
      <SignIn
        onDone={(typed) => {
          setPassword(typed);
          void reload();
        }}
      />
    );
  }
  const { me } = state;
  if (!me.has_second_factor) {
    return (
      <SecondFactorSetup
        password={password}
        onSignOut={() => void signOut()}
        onDone={() => {
          setPassword(null);
          void reload();
        }}
      />
    );
  }
  const access = new Map(Object.entries(me.access));
  const may = (method: string) => (area: string) =>
    isAllowed(me.operator.role, method, `/admin/${area}`, access);
  const session = { ...me, reload, signOut, mayRead: may("GET"), mayWrite: may("POST") };
  return <SessionContext value={session}>{children}</SessionContext>;
}

const StoreContext = createContext<(Store & { reload: () => void }) | null>(null);

/** @returns What the pages need to know of the store. */
export function useStore(): Store & { reload: () => void } {
  const store = useContext(StoreContext);
  if (!store) throw new Error("The store is not known here");
  return store;
}

/** Tells the pages about the store: its languages, its currencies and its regions. */
export function StoreProvider(props: { children: (store: Loaded<Store>) => ReactNode }) {
  const loaded = useApi<Store>("store");
  const store = loaded.data && { ...loaded.data, reload: loaded.reload };
  return <StoreContext value={store}>{props.children(loaded)}</StoreContext>;
}
