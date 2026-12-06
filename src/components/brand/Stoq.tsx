/** Stoq Finance mark: a solid Q ring with a rounded tail cutting through its lower right. */
export function StoqGlyph({ size = 28, className = "", tail = "#9945FF", fill = "#9945FF" }: { size?: number; className?: string; tail?: string; fill?: string }) {
  return (
    <svg width={size * 0.86} height={size * 0.84} viewBox="40 96 340 330" aria-hidden className={className}>
      <path d="M202,106 A150,150 0 1 1 202,406 A150,150 0 1 1 202,106 Z M202,174 A82,82 0 1 0 202,338 A82,82 0 1 0 202,174 Z" fill={fill} fillRule="evenodd" />
      <path d="M246 300 L336 390" stroke={tail} strokeWidth="60" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** App icon tile: the glyph on the deep purple base with a soft neon edge. */
export function StoqTile({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`stoq-tile inline-grid place-items-center ${className}`} style={{ width: size, height: size, borderRadius: size * 0.27 }}>
      <StoqGlyph size={size * 0.72} />
    </span>
  );
}

/** Wordmark: geometric Stoq with the q drawn in Solana purple. */
export function StoqWordmark({ height = 22, className = "", ink = "currentColor" }: { height?: number; className?: string; ink?: string }) {
  return (
    <svg height={height} width={height * (390 / 216)} viewBox="-14 -40 390 216" role="img" aria-label="Stoq" className={className}>
      <g fill="none" stroke={ink} strokeWidth="22" strokeLinejoin="miter">
        <path d="M60.90,-6.31 A27,27 0 1 0 38,35 A27,27 0 1 1 15.10,76.31" />
        <path transform="translate(82,0)" d="M30,-24 V66 A23,23 0 0 0 53,89 H66 M6,11 H62" />
        <path transform="translate(160,0)" d="M50,11 A39,39 0 1 1 50,89 A39,39 0 1 1 50,11 Z" />
        <g transform="translate(272,0)" stroke="#9945FF">
          <path d="M50,11 A39,39 0 1 0 50,89 A39,39 0 1 0 50,11 Z" />
          <path d="M89,0 V168" />
        </g>
      </g>
    </svg>
  );
}
