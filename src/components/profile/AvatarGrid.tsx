"use client";
import { AVATARS } from "@/lib/avatars";
import { AvatarArt } from "./AvatarArt";

/** pick one of the COUPON avatars. value is "preset:<id>" or anything else (nothing selected) */
export default function AvatarGrid({ value, onPick, className = "grid-cols-5 sm:grid-cols-6" }: { value: string | null; onPick: (id: string) => void; className?: string }) {
  return (
    <div role="radiogroup" aria-label="Avatars" data-avatar-grid className={`grid justify-items-center gap-2 ${className}`}>
      {AVATARS.map((a) => {
        const on = value === `preset:${a.id}`;
        return (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`Avatar ${a.label}`}
            onClick={() => onPick(a.id)}
            className={`relative box-border aspect-square h-14 w-14 min-h-14 min-w-14 max-h-14 max-w-14 shrink-0 overflow-hidden rounded-full p-[3px] outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-lime/60 sm:h-16 sm:w-16 sm:min-h-16 sm:min-w-16 sm:max-h-16 sm:max-w-16 ${on ? "bg-lime" : "bg-surface-3"}`}
          >
            <AvatarArt id={a.id} className="h-full w-full rounded-full" />
          </button>
        );
      })}
    </div>
  );
}
