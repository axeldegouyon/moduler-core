import { translationFor } from "@moduler/contracts";

/** A picture of the media library, in the language of the visitor. */
export interface Picture {
  url: string;
  width: number;
  height: number;
  /** What it shows; empty when nobody described it. */
  alt: string;
}

/** A picture as the backend gives it, with its description by language. */
export type RawPicture = Omit<Picture, "alt"> & { alt: Record<string, string> };

/** @param picture A picture. @param locale The language. @returns It in this language. */
export function inLanguage({ alt, ...picture }: RawPicture, locale: string): Picture {
  return { ...picture, alt: translationFor(alt, locale) ?? "" };
}
