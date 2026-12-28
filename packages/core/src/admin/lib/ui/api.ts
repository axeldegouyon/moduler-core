import { toast } from "@medusajs/ui";
import { useCallback, useEffect, useState } from "react";
import { getI18n } from "react-i18next";
import { textsIn } from "./text";

/**
 * Call an admin route with the operator's session.
 *
 * @param path What follows `/admin/moduler/`, or the whole path of a route of Medusa.
 * @param options The method, `GET` by default, and the JSON body.
 * @returns The answer, or null when there is none.
 * @throws {Error} If the request is refused; the message can be shown to the operator.
 */
export async function api<T>(
  path: string,
  options: { method?: "GET" | "POST" | "DELETE"; body?: unknown } = {},
): Promise<T> {
  const { method = "GET", body } = options;
  const response = await fetch(path.startsWith("/") ? path : `/admin/moduler/${path}`, {
    method,
    credentials: "include",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const isJson = response.headers.get("content-type")?.includes("json");
  const data = isJson && text ? JSON.parse(text) : null;
  if (!response.ok) {
    const { t } = textsIn(getI18n().language);
    throw new Error(data?.message ?? t("common.failed", { status: response.status }));
  }
  return data as T;
}

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  reload: () => void;
}

/**
 * Load an admin route, again whenever its path changes.
 *
 * @param path What follows `/admin/moduler/`, or the whole path of a route of Medusa.
 * @returns The answer, the error if any, and a function that loads again.
 */
export function useApi<T>(path: string): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({
    data: null,
    error: null,
  });
  const [version, setVersion] = useState(0);
  useEffect(() => {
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
