export const LANGS = ["uz", "ru", "ko", "en", "tr", "kk", "ar"] as const;
export type Lang = (typeof LANGS)[number];
export const RTL_LANGS: ReadonlySet<Lang> = new Set(["ar"]);
export const isRtl = (l: Lang) => RTL_LANGS.has(l);

/** Resolve content language: user language -> country default -> course fallback -> en. */
export function resolveLang<T extends Partial<Record<Lang, unknown>>>(
  available: T,
  chain: Lang[],
): Lang | undefined {
  return [...chain, "en" as Lang].find((l) => available[l] != null);
}
