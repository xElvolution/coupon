/** Stoq Finance mark: a Q built from stacked bars, the tail stepping up like a rising order book. */
export function StoqGlyph({ size = 28, className = "", tail = "#C9A2FF", fill = "#9945FF" }: { size?: number; className?: string; tail?: string; fill?: string }) {
  return (
    <svg width={size} height={size * 0.72} viewBox="44 100 444 312" aria-hidden className={className}>
      <defs>
        <clipPath id="stoq-bars">
          <rect x="0" y="106" width="512" height="42" /><rect x="0" y="157.6" width="512" height="42" /><rect x="0" y="209.2" width="512" height="42" />
          <rect x="0" y="260.8" width="512" height="42" /><rect x="0" y="312.4" width="512" height="42" /><rect x="0" y="364" width="512" height="42" />
        </clipPath>
      </defs>
      <g clipPath="url(#stoq-bars)">
        <path d="M202,106 A150,150 0 1 1 202,406 A150,150 0 1 1 202,106 Z M202,174 A82,82 0 1 0 202,338 A82,82 0 1 0 202,174 Z" fill={fill} fillRule="evenodd" />
        <rect className="stoq-bar stoq-bar-1" x="312" y="260.8" width="88" height="42" fill={fill} />
        <rect className="stoq-bar stoq-bar-2" x="262" y="312.4" width="178" height="42" fill={fill} />
        <rect className="stoq-bar stoq-bar-3" x="202" y="364" width="278" height="42" fill={fill} />
        <rect className="stoq-bar stoq-bar-4" x="440" y="364" width="40" height="42" fill={tail} />
      </g>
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
