export default function HeroIllustration({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 480 320" fill="none" className={`w-full h-auto ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id="hg-bag" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" className="text-primary" stopColor="currentColor" />
          <stop offset="100%" className="text-accent" stopColor="currentColor" />
        </linearGradient>
        <linearGradient id="hg-card" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.25" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.05" />
        </linearGradient>
      </defs>

      <rect x="40" y="36" width="400" height="248" rx="28" className="text-primary" fill="url(#hg-card)" />
      <circle cx="80" cy="72" r="3" className="fill-primary/30" />
      <circle cx="420" cy="96" r="5" className="fill-accent/30" />
      <circle cx="408" cy="250" r="4" className="fill-primary/30" />

      {/* Person left */}
      <g className="text-primary/80">
        <circle cx="130" cy="120" r="26" fill="currentColor" />
        <circle cx="130" cy="66" r="22" fill="currentColor" />
      </g>
      {/* Person right */}
      <g className="text-accent/70">
        <circle cx="350" cy="126" r="24" fill="currentColor" />
        <circle cx="350" cy="74" r="20" fill="currentColor" />
      </g>
      {/* Person back-center */}
      <g className="text-primary/40">
        <circle cx="240" cy="104" r="18" fill="currentColor" />
        <circle cx="240" cy="60" r="15" fill="currentColor" />
      </g>

      {/* Shopping bag */}
      <g className="text-primary" fill="url(#hg-bag)">
        <path d="M216 168h48l8 76h-64l8-76Z" />
        <path d="M228 180a12 12 0 0 1 24 0" stroke="currentColor" strokeWidth="5" fill="none" className="text-foreground/70" />
      </g>

      {/* Coin badges */}
      <g className="text-amber-500">
        <circle cx="298" cy="196" r="16" fill="currentColor" fillOpacity="0.9" />
        <text x="298" y="201" textAnchor="middle" fontSize="16" fontWeight="700" fill="#7c2d12">¢</text>
      </g>
      <circle cx="180" cy="212" r="12" className="fill-accent/60" />
      <circle cx="338" cy="238" r="10" className="fill-primary/40" />

      {/* Count pill */}
      <rect x="252" y="130" width="78" height="26" rx="13" fill="currentColor" className="text-foreground" fillOpacity="0.08" />
      <circle cx="268" cy="143" r="6" className="fill-emerald-500" />
      <text x="282" y="147" fontSize="11" fontWeight="600" className="fill-foreground/80">32 joined</text>

      <circle cx="380" cy="60" r="7" className="fill-emerald-500" />
      <circle cx="120" cy="240" r="6" className="fill-accent" />
    </svg>
  )
}
