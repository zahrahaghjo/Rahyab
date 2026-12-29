interface CasesIllustrationProps {
  className?: string;
}

export function CasesIllustration({ className = '' }: CasesIllustrationProps) {
  return (
    <svg
      viewBox="0 0 320 220"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <defs>
        <linearGradient id="cases-bg" x1="20" y1="18" x2="300" y2="204">
          <stop stopColor="var(--color-brand-soft)" />
          <stop offset="1" stopColor="var(--color-brand-tint)" />
        </linearGradient>
        <linearGradient id="cases-folder" x1="92" y1="64" x2="234" y2="190">
          <stop stopColor="var(--color-brand)" />
          <stop offset="1" stopColor="var(--color-brand-strong)" />
        </linearGradient>
        <linearGradient id="cases-lens" x1="190" y1="112" x2="228" y2="160">
          <stop stopColor="#fbbf24" />
          <stop offset="1" stopColor="#d97706" />
        </linearGradient>
        <filter
          id="cases-shadow"
          x="52"
          y="42"
          width="222"
          height="178"
          filterUnits="userSpaceOnUse"
        >
          <feDropShadow
            dx="0"
            dy="10"
            stdDeviation="10"
            floodColor="var(--color-brand)"
            floodOpacity="0.16"
          />
        </filter>
      </defs>

      <circle cx="160" cy="112" r="98" fill="url(#cases-bg)" />
      <circle
        cx="160"
        cy="112"
        r="80"
        stroke="#0b6b5f"
        strokeOpacity="0.12"
        strokeDasharray="4 7"
      />
      <circle cx="255" cy="54" r="9" fill="#fde68a" fillOpacity="0.7" />
      <circle cx="67" cy="96" r="6" fill="#0b6b5f" fillOpacity="0.14" />

      <g filter="url(#cases-shadow)">
        <path
          d="M104 66h34c6 0 10 3 14 8l8 10h40c12 0 22 10 22 22v56c0 12-10 22-22 22H110c-12 0-22-10-22-22V88c0-12 10-22 22-22Z"
          fill="url(#cases-folder)"
        />
        <rect
          x="98"
          y="98"
          width="142"
          height="90"
          rx="18"
          fill="#ffffff"
          stroke="#d6ebe6"
        />
        <rect x="118" y="118" width="58" height="9" rx="4.5" fill="#0b6b5f" />
        <rect x="118" y="137" width="88" height="7" rx="3.5" fill="#d9eeea" />
        <rect x="118" y="153" width="68" height="7" rx="3.5" fill="#d9eeea" />
        <circle cx="206" cy="160" r="8" fill="#e6f4f1" />
        <circle cx="226" cy="160" r="8" fill="#e6f4f1" />
      </g>

      <g className="svg-float">
        <circle
          cx="204"
          cy="132"
          r="31"
          fill="#ffffff"
          stroke="url(#cases-lens)"
          strokeWidth="9"
        />
        <path
          d="M204 117v30M189 132h30"
          stroke="#fde68a"
          strokeWidth="4"
          strokeLinecap="round"
          opacity="0.85"
        />
        <path
          d="m227 156 23 23"
          stroke="#0b6b5f"
          strokeWidth="11"
          strokeLinecap="round"
        />
      </g>

      <g>
        <circle cx="92" cy="72" r="18" fill="#0b6b5f" />
        <path
          d="m84 72 5.5 5.5L101 66"
          stroke="#ffffff"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      <g>
        <path
          d="M58 140c0-9 7-16 16-16h36c9 0 16 7 16 16v10c0 9-7 16-16 16H78l-12 9v-9c-5-3-8-9-8-16v-10Z"
          fill="#0b6b5f"
        />
        <circle cx="76" cy="145" r="3" fill="#ffffff" />
        <circle cx="92" cy="145" r="3" fill="#ffffff" fillOpacity="0.75" />
        <circle cx="108" cy="145" r="3" fill="#ffffff" fillOpacity="0.5" />
      </g>

      <g className="soft-pulse">
        <path
          d="M252 76c2 12 8 18 20 20-12 2-18 8-20 20-2-12-8-18-20-20 12-2 18-8 20-20Z"
          fill="#fbbf24"
        />
      </g>
      <path
        d="M48 176c24 10 44 10 66 1"
        stroke="#0b6b5f"
        strokeOpacity="0.25"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="1 8"
      />
    </svg>
  );
}
