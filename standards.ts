export interface VersionLite { id: string; versionNo: number; status: string; effectiveFrom: Date | null; effectiveTo: Date | null }

/** The version in force at `now`: PUBLISHED, effective already, not superseded. Highest versionNo wins. */
export function currentVersion<T extends VersionLite>(versions: T[], now: Date): T | null {
  const ok = versions.filter((v) => v.status === "PUBLISHED" && (!v.effectiveFrom || v.effectiveFrom <= now) && (!v.effectiveTo || v.effectiveTo > now));
  return ok.sort((a, b) => b.versionNo - a.versionNo)[0] ?? null;
}
/** Next published-but-not-yet-effective version, so readers can be told what is coming. */
export function upcomingVersion<T extends VersionLite>(versions: T[], now: Date): T | null {
  return versions.filter((v) => v.status === "PUBLISHED" && v.effectiveFrom && v.effectiveFrom > now).sort((a, b) => a.effectiveFrom!.getTime() - b.effectiveFrom!.getTime())[0] ?? null;
}
/** Publishing a new version closes the previous one at the new version's start. */
export function supersede(prevEffectiveTo: Date | null, newEffectiveFrom: Date): Date { return prevEffectiveTo && prevEffectiveTo < newEffectiveFrom ? prevEffectiveTo : newEffectiveFrom; }
export function ackStats(totalPeople: number, acked: number) { return { total: totalPeople, acked, pending: Math.max(0, totalPeople - acked), pct: totalPeople ? Math.round((acked / totalPeople) * 100) : 0 }; }
