"use client";
/* eslint-disable @next/next/no-img-element */
import { AVATARS, avatarSrc } from "@/lib/avatars";

/** pick one of the COUPON avatars. value is "preset:<id>" or anything else (nothing selected) */
export default function AvatarGrid({ value, onPick, className = "grid-cols-5 gap-3" }: { value: string | null; onPick: (id: string) => void; className?: string }) {
  return (
    <div role="radiogroup" aria-label="Avatars" className={`grid ${className}`}>
      {AVATARS.map((a) => {
        const on = value === `preset:${a.id}`;
        return (
          <button key={a.id} type="button" role="radio" aria-checked={on} aria-label={`Avatar ${a.label}`} onClick={() => onPick(a.id)}
            className={`relative aspect-square min-h-[44px] w-full rounded-full p-[3px] outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-lime/60 ${on ? "bg-lime" : "bg-transparent hover:bg-line-2"}`}>
            <img src={avatarSrc(a.id)} alt="" draggable={false} className="h-full w-full rounded-full object-cover ring-2 ring-bg" />
          </button>
        );
      })}
    </div>
  );
}
