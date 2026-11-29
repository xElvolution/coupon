import { Rosette } from "@/components/Guilloche";

/** COUPON's curved mesh: hairline hypotrochoid strokes around a dark circle, as on the old Referrals hero. */
export function NetGrid({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <div className="absolute -right-16 -top-20">
        <span className="absolute left-1/2 top-1/2 h-[7.5rem] w-[7.5rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/40" />
        <Rosette size={320} className="text-lime" opacity={0.15} rings={4} strokeWidth={0.45} spin />
      </div>
    </div>
  );
}
