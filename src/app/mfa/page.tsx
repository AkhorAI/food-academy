import { AuthCard } from "../../components/AuthCard.tsx";
import { MfaForm } from "../../components/forms.tsx";
import { requirePage } from "../../lib/page.ts";

export default async function Page() {
  const { ctx, lang, t } = await requirePage("mfa_verify");
  return <AuthCard title={t("mfa.title")} lang={lang} langLabel={t("common.language")} themeLabel={t("common.theme")}><MfaForm csrf={ctx.csrf} l={{ hint: t("mfa.hint"), code: t("mfa.code"), submit: t("mfa.submit"), error: t("common.error") }} /></AuthCard>;
}
