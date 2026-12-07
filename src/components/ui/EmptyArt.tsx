"use client";
import { MeshMark } from "@/components/ui/NetGrid";

/** A designed empty state: the moving mesh, a title and one line, optional primary button */
export function EmptyArt({ title, line, cta, onCta }: { title: string; line: string; cta?: string; onCta?: () => void }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="relative grid h-24 w-28 place-items-center">
        <div className="absolute inset-2 rounded-full bg-lime/10 blur-2xl" />
        <MeshMark size={96} opacity={0.55} className="relative" />
      </div>
      <div className="mt-3 text-[16px] font-semibold text-ink">{title}</div>
      <div className="mt-1 max-w-[260px] text-[13px] text-dim">{line}</div>
      {cta && <button onClick={onCta} className="btn btn-lime mt-5 h-11 px-8 text-[14px]">{cta}</button>}
    </div>
  );
}
