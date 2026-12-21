import { AuthCard } from "../../../components/AuthCard.tsx";
import { PasswordForm } from "../../../components/forms.tsx";
import { requirePage } from "../../../lib/page.ts";

export default async function Page() {
  const { ctx, lang, t } = await requirePage("password_change");
  return <AuthCard title={t("password.title")} lang={lang} langLabel={t("common.language")} themeLabel={t("common.theme")}><PasswordForm csrf={ctx.csrf} l={{ current: t("password.current"), new: t("password.new"), rules: t("password.rules"), submit: t("password.submit"), error: t("common.error") }} /></AuthCard>;
}
