/** US equity session (NYSE / Nasdaq), computed from the clock in America/New_York. Crypto trades 24/7. */
const HOLIDAYS = new Set([
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]);
const EARLY = new Set(["2026-11-27", "2026-12-24", "2027-11-26"]);

export type Session = "open" | "pre" | "post" | "closed";

function nyParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, wd: p.weekday as string, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

export function usSession(now = new Date()): { session: Session; label: string; nextChange: number | null } {
  const { date, wd, min } = nyParts(now);
  const tradingDay = !["Sat", "Sun"].includes(wd) && !HOLIDAYS.has(date);
  const close = EARLY.has(date) ? 13 * 60 : 16 * 60;
  let session: Session = "closed";
  if (tradingDay) {
    if (min >= 570 && min < close) session = "open";
    else if (min >= 240 && min < 570) session = "pre";
    else if (min >= close && min < 20 * 60) session = "post";
  }
  // minutes until the next regular open or close
  let nextChange: number | null = null;
  if (session === "open") nextChange = now.getTime() + (close - min) * 60_000;
  else {
    for (let i = 0; i < 8; i++) {
      const probe = new Date(now.getTime() + i * 86_400_000);
      const q = nyParts(probe);
      const ok = !["Sat", "Sun"].includes(q.wd) && !HOLIDAYS.has(q.date);
      if (!ok) continue;
      const delta = 570 - q.min;
      if (i === 0 && delta <= 0) continue;
      nextChange = probe.getTime() + delta * 60_000;
      break;
    }
  }
  const label = session === "open" ? "US market open" : session === "pre" ? "US pre-market" : session === "post" ? "US after-hours" : "US market closed";
  return { session, label, nextChange };
}

/** Stock perps may not be liquidated while the US cash session is closed. Crypto stays open. */
export function liquidationAllowed(kind: "xstock" | "crypto" | "stock", now = new Date()): { allowed: boolean; label: string; nextChange: number | null } {
  if (kind === "crypto") return { allowed: true, label: "Crypto trades around the clock", nextChange: null };
  const s = usSession(now);
  return { allowed: s.session === "open", label: s.label, nextChange: s.nextChange };
}

const ZONES: Record<string, string> = {
  "Africa/Lagos": "WAT", "Africa/Kinshasa": "WAT", "Africa/Luanda": "WAT", "Africa/Douala": "WAT", "Africa/Algiers": "CET", "Africa/Tunis": "CET",
  "Africa/Nairobi": "EAT", "Africa/Addis_Ababa": "EAT", "Africa/Kampala": "EAT", "Africa/Dar_es_Salaam": "EAT",
  "Africa/Johannesburg": "SAST", "Africa/Harare": "CAT", "Africa/Maputo": "CAT", "Africa/Lusaka": "CAT", "Africa/Cairo": "EET",
  "Africa/Accra": "GMT", "Africa/Abidjan": "GMT", "Africa/Dakar": "GMT",
};

/** A moment in the viewer's own time zone with a zone label, for example "Mon 3:30 PM WAT". */
export function localWhen(ms: number, locale = "en-US"): string {
  const d = new Date(ms);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const f = new Intl.DateTimeFormat(locale, { weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const parts = f.formatToParts(d);
  const zone = ZONES[tz] ?? parts.find((p) => p.type === "timeZoneName")?.value ?? "";
  const body = parts.filter((p) => p.type !== "timeZoneName").map((p) => p.value).join("").replace(/,\s*/g, " ").replace(/\s+/g, " ").trim();
  return `${body} ${zone}`.trim();
}
