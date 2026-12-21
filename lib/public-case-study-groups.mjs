/**
 * Group only the already-published case studies supplied by the caller.
 * Do not derive districts from addresses or query other records.
 * @template {{ district?: string | null }} T
 * @param {readonly T[]} studies
 * @returns {{ key: string | null, district: string, studies: T[] }[]}
 */
export function groupPublicCaseStudies(studies) {
  /** @type {Map<string | null, {key: string | null, district: string, studies: T[]}>} */
  const groups = new Map();
  for (const study of studies) {
    const district = (study.district ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
    const normalized = district.toLowerCase();
    const isFeni = ["feni", "feni district", "ফেনী", "ফেনি", "ফেনী জেলা", "ফেনি জেলা"].includes(normalized);
    const missing = ["", "-", "—", "–", "0", "n/a", "na", "nil", "null", "undefined"].includes(normalized);
    const key = missing ? null : isFeni ? "feni" : normalized;
    let group = groups.get(key);
    if (!group) {
      group = { key, district: missing ? "" : isFeni ? "Feni" : district, studies: [] };
      groups.set(key, group);
    }
    group.studies.push(study);
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key === b.key) return 0;
    if (a.key === "feni" || b.key === null) return -1;
    if (b.key === "feni" || a.key === null) return 1;
    return a.district.localeCompare(b.district, "en", { sensitivity: "base" });
  });
}

/**
 * Retain other published district names exactly as supplied; never invent a translation.
 * @param {{ key: string | null, district: string }} group
 * @param {"en" | "bn"} locale
 */
export function districtLabel(group, locale) {
  if (group.key === "feni") return locale === "bn" ? "ফেনী" : "Feni";
  if (group.key === null) return locale === "bn" ? "অবস্থান প্রকাশিত নয়" : "Location not published";
  return group.district;
}
