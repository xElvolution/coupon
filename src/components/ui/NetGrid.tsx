/** Subtle netted grid, same language as the faint app backdrop, clipped to the right of a card. */
export function NetGrid({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`net-grid ${className}`} />;
}
