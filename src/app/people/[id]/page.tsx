import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { getPerson, peopleFormOptions } from "../../../modules/people/people-service.ts";
import { PersonActions } from "../../../components/people-client.tsx";
import { positionLabel, roleLabel } from "../../../lib/i18n/labels.ts";
import { RESTAURANT_ROLES, MANAGER_ROLES } from "../../../lib/rbac/roles.ts";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, lang, t } = await requirePage("org");
  const [p, opts] = await Promise.all([getPerson(ctx, id), peopleFormOptions(ctx)]);
  const cur = p.employments.find((e) => !e.endedAt) ?? null;
  const l = {
    error: t("common.error"), reason: t("common.reason"), effective: t("people.effective"), apply: t("people.apply"), inviteLink: t("people.invite_link"),
    setRole: t("people.set_role"), changePosition: t("people.change_position"), transfer: t("people.transfer"), terminate: t("people.terminate"), rehire: t("people.rehire"),
    suspend: t("people.suspend"), unsuspend: t("people.unsuspend"), grant: t("people.grant"), revoke: t("people.revoke"), resend: t("people.resend"), unlock: t("people.unlock"), resetMfa: t("people.reset_mfa"),
  };
  const restOptions = opts.restaurants.map((r) => ({ id: r.id, label: `${r.code} — ${r.name}`, roles: r.roles.map((x) => ({ id: x, label: roleLabel(lang, x) })) }));
  const posOptions = opts.positions.map((x) => ({ id: x.id, label: positionLabel(lang, x.code, x.nameEn) }));
  const mgr = opts.managerTargets.map((m) => ({ key: `${m.countryId}:${m.regionId ?? ""}`, label: m.regionName ? `${m.countryName} / ${m.regionName}` : m.countryName, countryId: m.countryId, regionId: m.regionId, roles: m.roles.map((x) => ({ id: x, label: roleLabel(lang, x) })) }));
  const restRole = p.roles.find((r) => (RESTAURANT_ROLES as readonly string[]).includes(r.role))?.role ?? null;
  const managerRoles = p.roles.filter((r) => (MANAGER_ROLES as readonly string[]).includes(r.role) && r.countryId).map((r) => ({ role: r.role, label: roleLabel(lang, r.role), countryId: r.countryId!, regionId: r.regionId, scopeLabel: r.scopeType === "REGION" ? t("people.region") : t("people.country") }));
  const stLabel = { ACTIVE: t("people.st_active"), SUSPENDED: t("people.st_suspended"), ARCHIVED: t("people.st_archived") }[p.user.status as "ACTIVE"];
  return (
    <>
      <p className="text-sm"><Link className="underline" href="/people">← {t("people.title")}</Link></p>
      <h1 className="text-2xl font-bold">{p.user.fullName} {p.self && <span className="text-base font-normal text-[var(--muted)]">{t("people.you")}</span>}</h1>
      <p className="text-sm text-[var(--muted)]">{p.user.username}{p.user.phone ? ` · ${p.user.phone}` : ""} · {p.user.preferredLang} · {stLabel} · {p.user.twoFactorEnabled ? t("people.mfa_on") : t("people.mfa_off")}{p.user.mustChangePassword ? ` · ${t("people.pending")}` : ""}</p>
      <section className="space-y-2"><h2 className="text-lg font-semibold">{t("people.roles")}</h2><p className="text-sm">{p.roles.length ? p.roles.map((r) => roleLabel(lang, r.role)).join(", ") : "—"}</p></section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("people.job_history")}</h2>
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]"><table className="w-full text-sm"><tbody>
          {p.employments.map((e) => <tr key={e.id} className="border-t border-[var(--line)] first:border-t-0"><td className="p-3 font-mono">{e.restaurant.code}</td><td className="p-3">{e.restaurant.name}</td><td className="p-3">{positionLabel(lang, e.position.code, e.position.nameEn)}</td><td className="p-3 whitespace-nowrap">{e.hiredAt.slice(0, 10)} → {e.endedAt ? e.endedAt.slice(0, 10) : t("people.current")}</td><td className="p-3 text-[var(--muted)]">{e.endReason ?? ""}</td></tr>)}
        </tbody></table></div>
      </section>
      {p.manageable && (
        <PersonActions l={l} csrf={ctx.csrf} userId={id} status={p.user.status} pending={p.user.mustChangePassword} locked={!!p.user.lockedUntil && new Date(p.user.lockedUntil) > new Date()} mfaOn={p.user.twoFactorEnabled}
          hasEmployment={!!cur} currentRestaurantId={cur?.restaurant.id ?? null} currentPositionId={cur?.position.id ?? null} currentRole={restRole}
          restaurants={restOptions} positions={posOptions} managerTargets={mgr} managerRoles={managerRoles} />
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("org.history")}</h2>
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]"><table className="w-full text-sm"><tbody>
          {p.history.map((h) => <tr key={h.id} className="border-t border-[var(--line)] first:border-t-0"><td className="p-3 whitespace-nowrap">{new Date(h.createdAt).toLocaleString()}</td><td className="p-3">{h.actor ?? "—"}</td><td className="p-3 font-mono text-xs">{h.action}</td></tr>)}
        </tbody></table></div>
      </section>
    </>
  );
}
