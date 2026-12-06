/** Stoq's flat line icons: one 24px grid, 1.8 stroke, soft purple fills for duotone accents */
export type FlatName = "deposit" | "convert" | "split" | "perps" | "more" | "calendar" | "predict" | "gift" | "earn" | "share" | "shield" | "bell" | "withdraw" | "transfer" | "lock" | "list" | "pulse" | "spark" | "layers" | "trophy" | "copy" | "grid";

const P: Record<FlatName, { line: string; fill?: string; dash?: string }> = {
  deposit: { line: "M12 3.5v10M7.5 9.5 12 14l4.5-4.5M4 14.5v3A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5v-3", fill: "M4 14.5h16v3a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z" },
  convert: { line: "M4.5 10a7.5 7.5 0 0 1 13.2-3.6L19.5 8.5M19.5 4v4.5H15M19.5 14a7.5 7.5 0 0 1-13.2 3.6L4.5 15.5M4.5 20v-4.5H9" },
  split: { line: "M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 9V6A1.5 1.5 0 0 1 5 4.5zM5 14h14a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-3A1.5 1.5 0 0 1 5 14z", fill: "M5 14h14a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-3A1.5 1.5 0 0 1 5 14z" },
  perps: { line: "M7 4.5v15M5.5 8h3v7h-3zM3 20.5h18M12 13.5l3-3 2 2 4-4.5", fill: "M5.5 8h3v7h-3z", dash: undefined },
  more: { line: "M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z", fill: "M13.5 4.5h6v6h-6z" },
  calendar: { line: "M4 6.5a1.5 1.5 0 0 1 1.5-1.5h13A1.5 1.5 0 0 1 20 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19zM4 10h16M8.5 3v4M15.5 3v4M8 14h3", fill: "M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5V10H4z" },
  predict: { line: "M12 20.5a8.5 8.5 0 1 1 0-17 8.5 8.5 0 0 1 0 17zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM12 12h.01", fill: "M12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8z" },
  gift: { line: "M4 9.5h16v3H4zM5.5 12.5V20h13v-7.5M12 9.5V20M12 9.5S10.5 4 8 5.2 9 9.5 12 9.5zM12 9.5s1.5-5.5 4-4.3-1 4.3-4 4.3z", fill: "M4 9.5h16v3H4z" },
  earn: { line: "M12 20.5V11M12 11c0-4 3-6.5 7-6.5 0 4-3 6.5-7 6.5zM12 14c0-3-2.3-5-5.5-5 0 3 2.3 5 5.5 5z", fill: "M12 11c0-4 3-6.5 7-6.5 0 4-3 6.5-7 6.5z" },
  share: { line: "M12 15V3.5M8 7.5l4-4 4 4M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12" },
  shield: { line: "M12 3.5 19 6v5.5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6zM9 12l2 2 4-4", fill: "M12 3.5 19 6v5.5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z" },
  withdraw: { line: "M12 14.5v-10M7.5 8.5 12 4l4.5 4.5M4 14.5v3A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5v-3", fill: "M4 14.5h16v3a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z" },
  transfer: { line: "M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" },
  bell: { line: "M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" },
  lock: { line: "M8 11V8a4 4 0 1 1 8 0v3M7 11h10a1.5 1.5 0 0 1 1.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19v-6.5A1.5 1.5 0 0 1 7 11z", fill: "M7 11h10a1.5 1.5 0 0 1 1.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19v-6.5A1.5 1.5 0 0 1 7 11z" },
  list: { line: "M8 7h12M8 12h12M8 17h12M5 7h.01M5 12h.01M5 17h.01" },
  pulse: { line: "M3 12h4l2.5-6 5 12 2.5-6H21" },
  spark: { line: "M12 3.5 13.2 9 18.5 10.2 13.2 11.5 12 17 10.8 11.5 5.5 10.2 10.8 9zM18 15.5l.6 2.2 2.2.6-2.2.6L18 21l-.6-2.1-2.2-.6 2.2-.6z", fill: "M12 3.5 13.2 9 18.5 10.2 13.2 11.5 12 17 10.8 11.5 5.5 10.2 10.8 9z" },
  layers: { line: "M12 4.5 20 9l-8 4.5L4 9zM20 15l-8 4.5L4 15", fill: "M12 4.5 20 9l-8 4.5L4 9z" },
  trophy: { line: "M8 5h8v3a4 4 0 0 1-8 0V5zM8 5H5.5v2.5A2.5 2.5 0 0 0 8 10M16 5h2.5v2.5A2.5 2.5 0 0 1 16 10M10 16.5h4M12 12v4.5M8.5 20h7", fill: "M8 5h8v3a4 4 0 0 1-8 0V5z" },
  copy: { line: "M9 9.5H6.5A1.5 1.5 0 0 0 5 11v7.5A1.5 1.5 0 0 0 6.5 20H14a1.5 1.5 0 0 0 1.5-1.5V17M9 7.5A1.5 1.5 0 0 1 10.5 6H18A1.5 1.5 0 0 1 19.5 7.5V15A1.5 1.5 0 0 1 18 16.5h-7.5A1.5 1.5 0 0 1 9 15z", fill: "M9 7.5A1.5 1.5 0 0 1 10.5 6H18A1.5 1.5 0 0 1 19.5 7.5V15A1.5 1.5 0 0 1 18 16.5h-7.5A1.5 1.5 0 0 1 9 15z" },
  grid: { line: "M5 5h6v6H5zM13 5h6v6h-6zM5 13h6v6H5zM13 13h6v6h-6z", fill: "M13 5h6v6h-6z" },
};

export default function FlatIcon({ name, size = 22, className = "" }: { name: FlatName; size?: number; className?: string }) {
  const p = P[name];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      {p.fill && <path d={p.fill} fill="currentColor" fillOpacity={0.16} stroke="none" />}
      <path d={p.line} />
      {p.dash && <path d={p.dash} strokeDasharray="2 2.5" strokeWidth={1.5} />}
    </svg>
  );
}
