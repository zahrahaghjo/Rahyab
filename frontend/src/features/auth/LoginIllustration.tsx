interface LoginIllustrationProps {
  className?: string;
}

export function LoginIllustration({ className = '' }: LoginIllustrationProps) {
  return (
    <svg
      viewBox="0 0 420 320"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <defs>
        <linearGradient id="login-bus" x1="52" y1="176" x2="152" y2="244">
          <stop stopColor="var(--color-brand)" />
          <stop offset="1" stopColor="var(--color-brand-strong)" />
        </linearGradient>
        <linearGradient id="login-bag" x1="166" y1="128" x2="292" y2="260">
          <stop stopColor="#148a7c" />
          <stop offset="1" stopColor="var(--color-brand-strong)" />
        </linearGradient>
        <linearGradient id="login-pin" x1="292" y1="38" x2="348" y2="142">
          <stop stopColor="#fcd34d" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
        <filter
          id="login-shadow"
          x="24"
          y="20"
          width="372"
          height="276"
          filterUnits="userSpaceOnUse"
        >
          <feDropShadow
            dx="0"
            dy="12"
            stdDeviation="12"
            floodColor="var(--color-brand)"
            floodOpacity="0.16"
          />
        </filter>
      </defs>

      <circle cx="210" cy="164" r="132" fill="var(--color-brand-soft)" />
      <circle
        cx="210"
        cy="164"
        r="110"
        stroke="#0b6b5f"
        strokeOpacity="0.12"
        strokeDasharray="5 9"
      />
      <circle cx="82" cy="76" r="10" fill="#fde68a" fillOpacity="0.8" />
      <circle cx="356" cy="228" r="8" fill="#0b6b5f" fillOpacity="0.14" />
      <circle cx="72" cy="250" r="5" fill="#0b6b5f" fillOpacity="0.16" />

      <path
        d="M52 226c56 30 118 30 176 4 36-16 62-42 78-76"
        stroke="#0b6b5f"
        strokeOpacity="0.28"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray="2 10"
      />

      <g filter="url(#login-shadow)">
        <g className="svg-float">
          <rect
            x="38"
            y="162"
            width="126"
            height="68"
            rx="20"
            fill="url(#login-bus)"
          />
          <rect x="52" y="176" width="38" height="24" rx="7" fill="#d9f3ee" />
          <rect x="98" y="176" width="50" height="24" rx="7" fill="#d9f3ee" />
          <circle cx="66" cy="232" r="14" fill="#0a2f2b" />
          <circle cx="66" cy="232" r="6" fill="#d9f3ee" />
          <circle cx="136" cy="232" r="14" fill="#0a2f2b" />
          <circle cx="136" cy="232" r="6" fill="#d9f3ee" />
          <rect x="44" y="208" width="20" height="7" rx="3.5" fill="#fbbf24" />
          <path
            d="M164 194h14"
            stroke="var(--color-brand)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeOpacity="0.35"
          />
          <path
            d="M164 210h20"
            stroke="var(--color-brand)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeOpacity="0.2"
          />
        </g>

        <g className="svg-float">
          <path
            d="M216 116c0-16 12-28 28-28s28 12 28 28v8c0 16-12 28-28 28h-28v-36Z"
            stroke="var(--color-brand)"
            strokeWidth="8"
            strokeLinecap="round"
          />
          <rect x="152" y="190" width="22" height="50" rx="11" fill="#0a6055" />
          <rect x="290" y="190" width="22" height="50" rx="11" fill="#0a6055" />
          <rect
            x="166"
            y="142"
            width="132"
            height="120"
            rx="28"
            fill="url(#login-bag)"
          />
          <path
            d="M170 181c40 13 82 13 124 0v-10c0-16-13-29-29-29h-66c-16 0-29 13-29 29v10Z"
            fill="#0b6b5f"
            fillOpacity="0.72"
          />
          <rect x="194" y="198" width="76" height="42" rx="14" fill="#d9f3ee" />
          <path
            d="M215 214h34"
            stroke="var(--color-brand)"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M215 226h22"
            stroke="var(--color-brand)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeOpacity="0.45"
          />
        </g>
      </g>

      <g className="soft-pulse">
        <path
          d="M307 38c-22 0-40 18-40 40 0 28 40 66 40 66s40-38 40-66c0-22-18-40-40-40Z"
          fill="url(#login-pin)"
        />
        <circle cx="307" cy="78" r="17" fill="#ffffff" />
        <path
          d="m299 78 5.5 5.5L316 72"
          stroke="var(--color-brand)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      <path
        d="M126 104c2 12 8 18 20 20-12 2-18 8-20 20-2-12-8-18-20-20 12-2 18-8 20-20Z"
        fill="#fbbf24"
        fillOpacity="0.85"
      />
      <path
        d="M352 272c1.5 8 5.5 12 13.5 13.5-8 1.5-12 5.5-13.5 13.5-1.5-8-5.5-12-13.5-13.5 8-1.5 12-5.5 13.5-13.5Z"
        fill="var(--color-brand)"
        fillOpacity="0.35"
      />
      <ellipse
        cx="236"
        cy="278"
        rx="92"
        ry="12"
        fill="#0b6b5f"
        fillOpacity="0.1"
      />
    </svg>
  );
}
