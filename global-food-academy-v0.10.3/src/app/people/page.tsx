import Link from "next/link";
import { requirePage } from "../../lib/page.ts";
import { listPeople, peopleFormOptions } from "../../modules/people/people-service.ts";
import { AddPerson, PeopleFilters, Pager } from "../../components/people-client.tsx";
import { positionLabel, roleLabel } from "../../lib/i18n/labels.ts";
import { LANGS } from "../../lib/i18n/config.ts";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { ctx, lang, t } = await requirePage("org");
  const [list, opts] = await Promise.all([listPeople(ctx, sp), peopleFormOptions(ctx)]);
  const l = {
    search: t("people.search"), allRestaurants: t("people.all_restaurants"), stActive: t("people.st_active"), stSuspended: t("people.st_suspended"), stArchived: t("people.st_archived"),
    prev: t("people.prev"), next: t("people.next"), add: t("people.add"), employee: t("people.employee"), manager: t("people.manager"), fullname: t("people.fullname"), username: t("people.username"), phone: t("people.phone"),
    restaurant: t("people.restaurant"), position: t("people.position"), role: t("people.role"), hired: t("people.hired"), country: t("people.country"), region: t("people.region"), language: t("people.language"),
    inviteLink: t("people.invite_link"), error: t("common.error"),
  };
  const restOptions = opts.restaurants.map((r) => ({ id: r.id, label: `${r.code} — ${r.name}`, roles: r.roles.map((x) => ({ id: x, label: roleLabel(lang, x) })) }));
  const posOptions = opts.positions.map((p) => ({ id: p.id, label: positionLabel(lang, p.code, p.nameEn) }));
  const mgr = opts.managerTargets.map((m) => ({ key: `${m.countryId}:${m.regionId ?? ""}`, label: m.regionName ? `${m.countryName} / ${m.regionName}` : m.countryName, countryId: m.countryId, regionId: m.regionId, roles: m.roles.map((x) => ({ id: x, label: roleLabel(lang, x) })) }));
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  return (
    <>
      <h1 className="text-2xl font-bold">{t("people.title")} <span className="text-base font-normal text-[var(--muted)]">· {t("people.total")}: {list.total}</span></h1>
      <AddPerson l={l} csrf={ctx.csrf} restaurants={restOptions} managerTargets={mgr} positions={posOptions} languages={[...LANGS]} />
      <PeopleFilters l={l} restaurants={opts.restaurants.map((r) => ({ id: r.id, label: `${r.code} — ${r.name}` }))} />
      {list.items.length === 0 ? <p className="text-[var(--muted)]">{t("people.none")}</p> : (
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]">
          <table className="w-full text-sm"><tbody>
            {list.items.map((u) => (
              <tr key={u.id} className="border-t border-[var(--line)] first:border-t-0">
                <td className="p-3"><Link className="font-medium hover:underline" href={`/people/${u.id}`}>{u.fullName}</Link>{u.id === ctx.user.id && <span className="ms-1 text-xs text-[var(--muted)]">{t("people.you")}</span>}<div className="text-xs text-[var(--muted)]">{u.username}</div></td>
                <td className="p-3">{u.roles.map((r) => roleLabel(lang, r)).join(", ")}</td>
                <td className="p-3 text-[var(--muted)]">{u.employment ? `${u.employment.restaurant.code} · ${positionLabel(lang, u.employment.position.code, u.employment.position.nameEn)}` : "—"}</td>
                <td className="p-3 text-xs">{u.mustChangePassword ? t("people.pending") : ""}{u.lockedUntil && new Date(u.lockedUntil) > new Date() ? ` ${t("people.locked")}` : ""}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
      <Pager page={list.page} pages={pages} l={l} />
    </>
  );
}
