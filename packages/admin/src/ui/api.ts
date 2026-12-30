import { useCallback, useEffect, useState } from "react";
import { currentLanguage } from "./language";
import { textsIn } from "./text";
import { useToast } from "./toast";

/** What a request asks. */
interface Asked {
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
}

/** An answer that is not the one a page hoped for. Its message can be shown to the operator. */
export class RequestError extends Error {
  /** @param message What happened. @param status The HTTP status. */
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let onSignedOut = () => undefined as void;

/** @param listener Called when the server no longer knows the operator. */
export function whenSignedOut(listener: () => void): void {
  onSignedOut = listener;
}

/**
 * Send a request to the store, with the session of the operator.
 *
 * @param path The whole path.
 * @param asked The method, `GET` by default, and the JSON body.
 * @returns The answer, or null when there is none.
 * @throws {RequestError} If the request is refused.
 */
export async function request<T>(path: string, asked: Asked = {}): Promise<T> {
  const { method = "GET", body } = asked;
  const response = await fetch(path, {
    method,
    ...(body !== undefined && {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const text = await response.text();
  const isJson = response.headers.get("content-type")?.includes("json");
  const data = isJson && text ? JSON.parse(text) : null;
  if (!response.ok) {
    const { t } = textsIn(currentLanguage());
    const message = data?.message || t("common.failed", { status: response.status });
    throw new RequestError(message, response.status);
  }
  return data as T;
}

/**
 * Call a route of the admin.
 *
 * @param path What follows `/admin/`.
 * @param asked The method, `GET` by default, and the JSON body.
 * @returns The answer, or null when there is none.
 * @throws {RequestError} If the request is refused.
 */
export async function api<T>(path: string, asked?: Asked): Promise<T> {
  try {
    return await request<T>(`/admin/${path}`, asked);
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) onSignedOut();
    throw error;
  }
}

/** @param path What follows `/admin/`. @param body What is sent. @returns The answer. */
export const post = <T = null>(path: string, body?: unknown): Promise<T> =>
  api<T>(path, { method: "POST", body });

/** @param path What follows `/admin/`. @returns The answer. */
export const remove = <T = null>(path: string, body?: unknown): Promise<T> =>
  api<T>(path, { method: "DELETE", body });

/** What a page asked for: the answer, or why there is none. */
export interface Loaded<T> {
  data: T | null;
  error: string | null;
  reload: () => void;
}

/**
 * Load a route of the admin, again whenever its path changes. The last answer stays until the
 * next one comes, so that a list does not blink while someone searches it.
 *
 * @param path What follows `/admin/`; null for nothing yet.
 * @returns The answer, the error if any, and a function that loads again.
 */
export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<Pick<Loaded<T>, "data" | "error">>({
    data: null,
    error: null,
  });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (path === null) return;
    // An answer that comes after the operator moved on must not replace the newer one.
    let isCurrent = true;
    api<T>(path)
      .then((data) => isCurrent && setState({ data, error: null }))
      .catch((error: Error) => isCurrent && setState({ data: null, error: error.message }));
    return () => {
      isCurrent = false;
    };
  }, [path, version]);
  return { ...state, reload: useCallback(() => setVersion((value) => value + 1), []) };
}

/**
 * Run changes one at a time and tell the operator how each one ended.
 *
 * @param onDone Called after a change that worked.
 * @returns Whether a change is running, and the function that runs one.
 */
export function useAction(onDone?: () => void) {
  const toast = useToast();
  const [isRunning, setRunning] = useState(false);
  const run = async (
    action: () => Promise<unknown>,
    success: string | (() => string),
  ): Promise<boolean> => {
    setRunning(true);
    try {
      await action();
      toast.success(typeof success === "string" ? success : success());
      onDone?.();
      return true;
    } catch (error) {
      toast.error((error as Error).message);
      return false;
    } finally {
      setRunning(false);
    }
  };
  return { isRunning, run };
}
