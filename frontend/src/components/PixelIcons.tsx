interface PixelIconProps {
  className?: string;
}

/** 10x10 pixel HR/IT Guardrail Shield & Checkmark logo */
export function HelpdeskShieldIcon({ className = 'w-9 h-9' }: PixelIconProps) {
  return (
    <svg
      viewBox="0 0 10 10"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      <rect width="10" height="10" fill="#2d2219" />
      {/* Shield crest */}
      <rect x="2" y="1" width="6" height="1" fill="#74c365" />
      <rect x="1" y="2" width="8" height="4" fill="#4e9f3d" />
      <rect x="1" y="2" width="1" height="4" fill="#74c365" />
      <rect x="8" y="2" width="1" height="4" fill="#2e6e22" />
      <rect x="2" y="6" width="6" height="1" fill="#2e6e22" />
      <rect x="3" y="7" width="4" height="1" fill="#2e6e22" />
      <rect x="4" y="8" width="2" height="1" fill="#1f4f16" />
      {/* Crisp gold checkmark */}
      <rect x="2" y="4" width="1" height="1" fill="#ffe27a" />
      <rect x="3" y="5" width="1" height="1" fill="#ffe27a" />
      <rect x="4" y="6" width="1" height="1" fill="#ffe27a" />
      <rect x="5" y="5" width="1" height="1" fill="#ffe27a" />
      <rect x="6" y="4" width="1" height="1" fill="#ffe27a" />
      <rect x="7" y="3" width="1" height="1" fill="#ffe27a" />
    </svg>
  );
}

/** 8x8 pixel avatar for the Helpdesk bot (emerald & gold visor) */
export function BotBlockAvatar({
  variant = 'normal',
  className = 'w-9 h-9',
}: PixelIconProps & { variant?: 'normal' | 'blocked' | 'refused' }) {
  const skin = variant === 'blocked' ? '#d93838' : variant === 'refused' ? '#d97724' : '#4e9f3d';
  const hi = variant === 'blocked' ? '#ff7070' : variant === 'refused' ? '#f5a55b' : '#74c365';
  const dark = variant === 'blocked' ? '#7a1616' : variant === 'refused' ? '#8c4410' : '#2e6e22';
  return (
    <svg
      viewBox="0 0 8 8"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      <rect x="0" y="0" width="8" height="8" fill={skin} />
      <rect x="0" y="0" width="8" height="1" fill={hi} />
      <rect x="0" y="7" width="8" height="1" fill={dark} />
      {/* Eyes */}
      <rect x="1" y="2" width="2" height="2" fill="#2d2219" />
      <rect x="5" y="2" width="2" height="2" fill="#2d2219" />
      <rect x="1" y="2" width="1" height="1" fill="#fffaf0" />
      <rect x="5" y="2" width="1" height="1" fill="#fffaf0" />
      {/* Mouth / badge */}
      <rect x="3" y="4" width="2" height="1" fill="#2d2219" />
      <rect x="2" y="5" width="4" height="1" fill="#2d2219" />
      <rect x="2" y="6" width="1" height="1" fill={dark} />
      <rect x="5" y="6" width="1" height="1" fill={dark} />
    </svg>
  );
}

/** 8x8 pixel avatar for the Employee (Steve-inspired blue/tan block) */
export function PlayerBlockAvatar({ className = 'w-9 h-9' }: PixelIconProps) {
  return (
    <svg
      viewBox="0 0 8 8"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      <rect x="0" y="0" width="8" height="2" fill="#4f3524" />
      <rect x="0" y="2" width="1" height="1" fill="#4f3524" />
      <rect x="7" y="2" width="1" height="1" fill="#4f3524" />
      <rect x="1" y="2" width="6" height="4" fill="#d9a679" />
      <rect x="0" y="3" width="1" height="3" fill="#c99364" />
      <rect x="7" y="3" width="1" height="3" fill="#c99364" />
      <rect x="1" y="3" width="1" height="1" fill="#fffaf0" />
      <rect x="2" y="3" width="1" height="1" fill="#2d4c8c" />
      <rect x="5" y="3" width="1" height="1" fill="#2d4c8c" />
      <rect x="6" y="3" width="1" height="1" fill="#fffaf0" />
      <rect x="3" y="4" width="2" height="1" fill="#a8734d" />
      <rect x="2" y="5" width="4" height="1" fill="#825335" />
      <rect x="0" y="6" width="8" height="2" fill="#2ea9c9" />
      <rect x="3" y="6" width="2" height="1" fill="#6ad8f5" />
    </svg>
  );
}

/** Small 6x6 pixel status square */
export function PixelDot({ color }: { color: string }) {
  return (
    <span
      className="inline-block w-2.5 h-2.5 border border-[#2d2219] shrink-0"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  );
}
