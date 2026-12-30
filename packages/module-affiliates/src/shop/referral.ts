import { consent, writeCookie } from "@moduler/sdk/storefront";

/** Remembers an affiliate link, only with the consent to marketing. */
const REFERRAL_COOKIE = "moduler_ref";

/** @param value A handle from an address or a cookie. @returns It, when it is well formed. */
export function parseHandle(value: string | undefined): string | null {
  const handle = value?.toLowerCase();
  return handle && /^[a-z0-9-]{1,64}$/.test(handle) ? handle : null;
}

/** @returns The handle of the last affiliate link that this visitor followed, if any. */
export function readReferral(): string | null {
  const cookie = document.cookie.split("; ").find((pair) => pair.startsWith(`${REFERRAL_COOKIE}=`));
  return parseHandle(cookie?.slice(REFERRAL_COOKIE.length + 1));
}

/** Forget the affiliate link, for a visitor who refuses marketing. */
export const forgetReferral = (): void => writeCookie(REFERRAL_COOKIE, "", 0);

/**
 * Remember which affiliate sent the visitor, as soon as marketing is accepted. Nothing is
 * kept for a visitor who refuses: they can still use the affiliate's code.
 *
 * @param handle The affiliate's handle.
 * @param days The store's attribution window.
 * @returns A function that stops waiting for the choice.
 */
export function rememberReferral(handle: string, days: number): () => void {
  const save = () => {
    if (consent.allows("marketing")) writeCookie(REFERRAL_COOKIE, handle, days);
  };
  save();
  return consent.subscribe(save);
}
