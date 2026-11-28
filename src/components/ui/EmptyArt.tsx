"use client";

/** a designed empty state: soft lime glow, a small ticket drawing, a title and one line, optional lime button */
export function EmptyArt({ title, line, cta, onCta }: { title: string; line: string; cta?: string; onCta?: () => void }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="relative grid h-28 w-28 place-items-center">
        <div className="absolute inset-0 rounded-full bg-lime/15 blur-2xl" />
        <svg width="84" height="84" viewBox="0 0 84 84" fill="none" className="relative">
          <rect x="10" y="22" width="64" height="40" rx="10" stroke="#c8f560" strokeOpacity=".7" strokeWidth="2" fill="rgba(200,245,96,0.07)" />
          <path d="M30 22v40" stroke="#c8f560" strokeOpacity=".5" strokeWidth="2" strokeDasharray="3 4" />
          <circle cx="30" cy="22" r="5" fill="#0a0d11" stroke="#c8f560" strokeOpacity=".7" strokeWidth="2" />
          <circle cx="30" cy="62" r="5" fill="#0a0d11" stroke="#c8f560" strokeOpacity=".7" strokeWidth="2" />
          <path d="M44 38h18M44 46h12" stroke="#c8f560" strokeOpacity=".8" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      </div>
      <div className="mt-3 text-[16px] font-semibold text-ink">{title}</div>
      <div className="mt-1 max-w-[260px] text-[13px] text-dim">{line}</div>
      {cta && <button onClick={onCta} className="btn btn-lime mt-5 h-11 px-8 text-[14px]">{cta}</button>}
    </div>
  );
}

