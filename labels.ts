import type { Lang } from "./config.ts";
import { MESSAGES, t, type MsgKey } from "./messages.ts";

const has = (k: string) => k in MESSAGES.en;
export const roleLabel = (lang: Lang, role: string): string => (has(`role.${role}`) ? t(lang, `role.${role}` as MsgKey) : role);
/** Position names are data (Position.nameEn) with a translated label per known code. */
export const positionLabel = (lang: Lang, code: string, nameEn: string): string => (has(`pos.${code}`) ? t(lang, `pos.${code}` as MsgKey) : nameEn);
