"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import { Rosette } from "@/components/Guilloche";

export interface ComingNextProps {
  kicker: string;
  title: string;
  accent: string;
  sub: string;
  /** what the product does, one card each */
  features: { t: string; d: string; icon: string }[];
  /** how it will work, in order */
  steps: string[];
  /** which on-chain pieces it builds on and whether they are live */
  rails: { name: string; state: "live" | "next"; href?: string }[];
  /** something real the user can do today */
  live?: { title: string; body: string; href: string; cta: string; stats?: [string, string][] };
  aside?: React.ReactNode;
}

export default function ComingNext(p: ComingNextProps) {
  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-3xl border border-line bg-surface/60 px-5 py-8 sm:px-10 sm:py-12">
        <Rosette size={520} className="pointer-events-none absolute -right-40 -top-40 text-lime" opacity={0.05} spin />
        <div className="relative max-w-2xl">
          <div className="flex items-center gap-2">
            <span className="micro !text-[10px] text-lime">{p.kicker}</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-share/30 bg-share/10 px-2.5 py-0.5 text-[10px] font-semibold text-share">
              <span className="h-1.5 w-1.5 rounded-full bg-share" /> Coming next
            </span>
          </div>
          <h1 className="display mt-3 text-[30px] leading-[1.02] sm:text-[clamp(2.4rem,5vw,3.8rem)]">
            {p.title} <em className="text-lime">{p.accent}</em>
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-dim sm:text-base">{p.sub}</p>
          <p className="mt-4 text-[11px] text-faint">Not live yet. Nothing on this page takes deposits or signs transactions.</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {p.features.map((f, i) => (
          <motion.div key={f.t} initial={{ y: 14, opacity: 0 }} whileInView={{ y: 0, opacity: 1 }} viewport={{ once: true }} transition={{ delay: i * 0.06 }} className="rounded-2xl border border-line bg-surface/60 p-5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-lime/25 bg-lime/10 text-lime">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={f.icon} /></svg>
            </span>
            <div className="mt-3 text-sm font-semibold text-ink">{f.t}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-dim">{f.d}</p>
          </motion.div>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-[1.2fr_1fr]">
        <div className="rounded-2xl border border-line bg-surface/60 p-5 sm:p-6">
          <div className="micro !text-[9px] text-dim">How it will work</div>
          <ol className="mt-3 space-y-3">
            {p.steps.map((s, i) => (
              <li key={i} className="flex gap-3 text-sm text-ink">
                <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line-2 text-[11px] text-lime">{i + 1}</span>
                <span className="leading-relaxed text-dim">{s}</span>
              </li>
            ))}
          </ol>
          {p.aside}
        </div>
        <div className="space-y-3">
          <div className="rounded-2xl border border-line bg-surface/60 p-5">
            <div className="micro !text-[9px] text-dim">Built on</div>
            <div className="mt-3 space-y-2">
              {p.rails.map((r) => {
                const inner = (
                  <>
                    <span className="text-sm text-ink">{r.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.state === "live" ? "bg-lime/15 text-lime" : "bg-surface-2 text-dim"}`}>{r.state === "live" ? "Live" : "Next"}</span>
                  </>
                );
                return r.href ? (
                  <Link key={r.name} href={r.href} className="flex items-center justify-between rounded-xl border border-line bg-bg/40 px-3 py-2.5 hover:border-lime/40">{inner}</Link>
                ) : (
                  <div key={r.name} className="flex items-center justify-between rounded-xl border border-line bg-bg/40 px-3 py-2.5">{inner}</div>
                );
              })}
            </div>
          </div>
          {p.live && (
            <div className="rounded-2xl border border-lime/25 bg-lime/[0.05] p-5">
              <div className="micro !text-[9px] text-lime">Live today</div>
              <div className="mt-2 text-sm font-semibold text-ink">{p.live.title}</div>
              <p className="mt-1 text-xs leading-relaxed text-dim">{p.live.body}</p>
              {p.live.stats && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {p.live.stats.map(([k, v]) => (
                    <div key={k} className="rounded-lg border border-line bg-bg/50 px-2.5 py-2"><div className="text-[10px] text-faint">{k}</div><div className="num mt-0.5 text-sm text-ink">{v}</div></div>
                  ))}
                </div>
              )}
              <Link href={p.live.href} className="btn btn-lime mt-4 inline-flex h-10 w-full items-center justify-center text-sm">{p.live.cta}</Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
