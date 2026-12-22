import { AuthCard } from "../../components/AuthCard.tsx";
import { InviteForm } from "../../components/forms.tsx";
import { getLang } from "../../lib/page.ts";
import { t } from "../../lib/i18n/messages.ts";

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const [{ token }, lang] = await Promise.all([searchParams, getLang()]);
  return (
    <AuthCard title={t(lang, "invite.title")} lang={lang} langLabel={t(lang, "common.language")} themeLabel={t(lang, "common.theme")}>
      <InviteForm token={token ?? ""} l={{ new: t(lang, "password.new"), rules: t(lang, "password.rules"), submit: t(lang, "password.submit"), done: t(lang, "invite.done"), error: t(lang, "common.error") }} />
    </AuthCard>
  );
}
