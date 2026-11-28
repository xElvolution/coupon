import Link from "next/link";
import { notFound } from "next/navigation";
import { LEGAL } from "@/lib/legal";

export function generateStaticParams() { return Object.keys(LEGAL).map((doc) => ({ doc })); }
export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }) { const { doc } = await params; return { title: `${LEGAL[doc]?.title ?? "Legal"} | COUPON` }; }

export default async function LegalPage({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  const d = LEGAL[doc];
  if (!d) notFound();
  return (
    <main className="min-h-screen bg-bg px-6 pb-24 pt-8 text-ink">
      <div className="mx-auto max-w-[720px]">
        <div className="flex items-center justify-between">
          <Link href="/" className="text-[15px] font-semibold tracking-[0.2em] text-lime">COUPON</Link>
          <Link href="/app" className="btn btn-lime h-10 px-5 text-[13px]">Open app</Link>
        </div>
        <h1 className="mt-10 text-[34px] font-semibold leading-tight">{d.title}</h1>
        <p className="mt-2 text-[13px] text-faint">Updated {d.updated}</p>
        <div className="mt-8 space-y-8">
          {d.sections.map((s) => (
            <section key={s.h}>
              <h2 className="text-[18px] font-semibold">{s.h}</h2>
              {s.p.map((t, i) => <p key={i} className="mt-2 text-[15px] leading-7 text-dim">{t}</p>)}
            </section>
          ))}
        </div>
        <nav className="mt-14 flex flex-wrap gap-x-6 gap-y-2 border-t border-white/10 pt-6 text-[13px] text-dim">
          {Object.entries(LEGAL).map(([k, v]) => <Link key={k} href={`/legal/${k}`} className={k === doc ? "text-lime" : "hover:text-ink"}>{v.title}</Link>)}
        </nav>
      </div>
    </main>
  );
}
