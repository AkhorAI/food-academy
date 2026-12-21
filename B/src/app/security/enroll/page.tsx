import QRCode from "qrcode";
import { AuthCard } from "../../../components/AuthCard.tsx";
import { EnrollForm } from "../../../components/forms.tsx";
import { requirePage } from "../../../lib/page.ts";
import { beginEnrollment } from "../../../modules/identity/service.ts";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { ctx, lang, t } = await requirePage("mfa_enroll");
  const { secret, uri } = await beginEnrollment(ctx); // new secret on each visit until confirmed
  const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 0 });
  return (
    <AuthCard title={t("enroll.title")} lang={lang} langLabel={t("common.language")} themeLabel={t("common.theme")}>
      <EnrollForm csrf={ctx.csrf} qrSvg={qrSvg} secret={secret} l={{ scan: t("enroll.scan"), secret: t("enroll.secret"), code: t("mfa.code"), submit: t("enroll.submit"), recovery: t("enroll.recovery"), continue: t("enroll.continue"), error: t("common.error") }} />
    </AuthCard>
  );
}
