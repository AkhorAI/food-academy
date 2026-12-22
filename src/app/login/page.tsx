import { redirect } from "next/navigation";
import { AuthCard } from "../../components/AuthCard.tsx";
import { LoginForm } from "../../components/forms.tsx";
import { canUseOrg, getAuth, getLang, isOwnerCtx, pathForGate } from "../../lib/page.ts";
import { t } from "../../lib/i18n/messages.ts";

export default async function Page() {
  const [ctx, lang] = await Promise.all([getAuth(), getLang()]);
  if (ctx) redirect(pathForGate(ctx.gate, isOwnerCtx(ctx), canUseOrg(ctx)));
  return (
    <AuthCard title={t(lang, "login.title")} lang={lang} langLabel={t(lang, "common.language")} themeLabel={t(lang, "common.theme")}>
      <LoginForm l={{ username: t(lang, "login.username"), password: t(lang, "login.password"), submit: t(lang, "login.submit"), loading: t(lang, "common.loading"), error: t(lang, "common.error") }} />
    </AuthCard>
  );
}
