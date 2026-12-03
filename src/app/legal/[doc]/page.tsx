import Link from "next/link";
import { notFound } from "next/navigation";
import { LEGAL } from "@/lib/legal";
import SiteNav from "@/components/landing/SiteNav";

export function generateStaticParams() { return Object.keys(LEGAL).map((doc) => ({ doc })); }
export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }) { const { doc } = await params; return { title: `${LEGAL[doc]?.title ?? "Legal"} | COUPON` }; }

export default async function LegalPage({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  const d = LEGAL[doc];
  if (!d) notFound();
  return (
    <main className="min-h-screen bg-bg pb-24 pt-24 text-ink">
      <SiteNav />
      <div className="mx-auto max-w-[720px] px-5 sm:px-8">
        <h1 className="display text-[34px] leading-[1.1] tracking-[-0.04em]">{d.title}</h1>
        <p className="mt-2 text-[13px] text-faint">Updated {d.updated}</p>
        <div className="mt-8 space-y-8">
          {d.sections.map((s) => (
            <section key={s.h}>
              <h2 className="text-[18px] font-semibold tracking-[-0.02em]">{s.h}</h2>
              {s.p.map((t, i) => <p key={i} className="mt-2 text-[15px] leading-7 text-dim">{t}</p>)}
            </section>
          ))}
        </div>
        <nav className="mt-14 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-6 text-[13px] text-dim">
          {Object.entries(LEGAL).map(([k, v]) => <Link key={k} href={`/legal/${k}`} className={k === doc ? "font-semibold text-ink" : "hover:text-ink"}>{v.title}</Link>)}
        </nav>
      </div>
    </main>
  );
}
