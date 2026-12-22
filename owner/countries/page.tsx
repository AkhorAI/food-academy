import { requirePage } from "../../../lib/page.ts";
import { listCountries } from "../../../modules/org/owner-service.ts";
import { CountryCreate, CountryRowActions } from "../../../components/owner-client.tsx";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { ctx, t } = await requirePage("owner");
  const countries = await listCountries(ctx);
  const l = { code: t("countries.code"), name: t("countries.name"), language: t("countries.language"), create: t("countries.create"), archive: t("countries.archive"), invite: t("countries.invite"), archived: t("countries.archived"), username: t("countries.username"), fullname: t("countries.fullname"), link: t("countries.link"), reason: t("common.reason"), confirm: t("common.yes"), error: t("common.error") };
  return (
    <>
      <h1 className="text-2xl font-bold">{t("countries.title")}</h1>
      <CountryCreate l={l} csrf={ctx.csrf} />
      {countries.length === 0 ? <p className="text-[var(--muted)]">{t("countries.empty")}</p> : (
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]">
          <table className="w-full text-sm"><tbody>
            {countries.map((c) => (
              <tr key={c.id} className="border-t border-[var(--line)] align-top first:border-t-0">
                <td className="p-3 font-mono">{c.code}</td><td className="p-3 font-medium">{c.name}</td>
                <td className="p-3 text-[var(--muted)]">{c.defaultLang} · {c._count.regions} / {c._count.restaurants}</td>
                <td className="p-3">{c.archivedAt ? t("countries.archived") : t("countries.active")}</td>
                <td className="p-3"><CountryRowActions csrf={ctx.csrf} l={l} c={{ id: c.id, code: c.code, name: c.name, defaultLang: c.defaultLang, archivedAt: c.archivedAt?.toISOString() ?? null, frozenAt: c.frozenAt?.toISOString() ?? null, regions: c._count.regions, restaurants: c._count.restaurants }} /></td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
    </>
  );
}
