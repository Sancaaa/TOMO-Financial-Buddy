// Warm gingham & tomato harvest crate backdrop (adapted from Discantus's fixed SVG layer
// to match TOMO's cozy farm/notebook identity). Uses CSS tokens only so palette changes
// in tokens.css flow through automatically.
export function Backdrop({ hasSidebar = false, hasRail = false }: { hasSidebar?: boolean; hasRail?: boolean }) {
  const cls = "tomo-backdrop" + (hasSidebar ? " has-sidebar" : "") + (hasRail ? " has-rail" : "");

  return (
    <div className={cls} aria-hidden="true">
      {/* Seamless warm gingham check fading softly at the center so cards & numbers stay calm */}
      <svg className="tomo-backdrop-gingham">
        <defs>
          <pattern id="tomo-gingham-tile" width="64" height="64" patternUnits="userSpaceOnUse">
            <rect x="0" y="0" width="32" height="64" fill="var(--accent-100)" fillOpacity={0.32} />
            <rect x="0" y="0" width="64" height="32" fill="var(--accent-100)" fillOpacity={0.32} />
            <rect x="0" y="0" width="32" height="32" fill="var(--border-strong)" fillOpacity={0.22} />
          </pattern>
          <radialGradient id="tomo-gingham-fade" cx="50%" cy="48%" r="60%">
            <stop offset="25%" stopColor="white" stopOpacity={0.35} />
            <stop offset="100%" stopColor="white" stopOpacity={1} />
          </radialGradient>
          <mask id="tomo-gingham-mask">
            <rect width="100%" height="100%" fill="url(#tomo-gingham-fade)" />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="url(#tomo-gingham-tile)" mask="url(#tomo-gingham-mask)" />
      </svg>

      {/* Wooden harvest crate overflowing with tomatoes in the bottom-right margin */}
      <svg className="tomo-backdrop-crate" viewBox="0 -26 146 144">
        <circle
          cx="48"
          cy="24"
          r="24"
          fill="var(--tomato-500)"
          fillOpacity={0.72}
          stroke="var(--tomato-700)"
          strokeWidth="1.6"
        />
        <circle
          cx="96"
          cy="26"
          r="22"
          fill="var(--blush-400)"
          fillOpacity={0.72}
          stroke="var(--tomato-700)"
          strokeWidth="1.6"
        />
        <circle
          cx="72"
          cy="10"
          r="23"
          fill="var(--tomato-500)"
          fillOpacity={0.8}
          stroke="var(--tomato-700)"
          strokeWidth="1.6"
        />
        <path
          d="M72 -12 L62 -20 L70 -10 L58 -8 L71 -5 L72 4 L75 -5 L86 -8 L75 -10 L82 -20 Z"
          fill="var(--leaf-500)"
          stroke="var(--leaf-700)"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path
          d="M12 36 L132 36 L120 112 L24 112 Z"
          fill="var(--surface-sunken)"
          stroke="var(--accent-500)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <line x1="16" y1="60" x2="128" y2="60" stroke="var(--accent-500)" strokeWidth="1.6" />
        <line x1="20" y1="86" x2="124" y2="86" stroke="var(--accent-500)" strokeWidth="1.6" />
        <rect
          x="44"
          y="67"
          width="56"
          height="14"
          rx="4"
          fill="var(--surface)"
          stroke="var(--accent-500)"
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
}
