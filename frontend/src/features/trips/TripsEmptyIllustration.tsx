interface TripsEmptyIllustrationProps {
  className?: string;
}

export function TripsEmptyIllustration({
  className = '',
}: TripsEmptyIllustrationProps) {
  return (
    <svg
      viewBox="0 0 200 130"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <circle cx="100" cy="66" r="52" fill="var(--color-brand-soft)" />
      <circle
        cx="100"
        cy="66"
        r="40"
        stroke="var(--color-brand)"
        strokeOpacity="0.14"
        strokeDasharray="4 7"
      />
      <circle cx="158" cy="36" r="5" fill="#fde68a" />
      <circle
        cx="42"
        cy="90"
        r="4"
        fill="var(--color-brand)"
        fillOpacity="0.18"
      />

      <path
        d="M42 82c25 12 53 12 80 2 19-7 35-18 46-34"
        stroke="var(--color-brand)"
        strokeOpacity="0.32"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="2 8"
      />

      <g>
        <rect
          x="52"
          y="45"
          width="78"
          height="44"
          rx="13"
          fill="var(--color-brand)"
        />
        <rect x="62" y="54" width="24" height="15" rx="4.5" fill="#d9f3ee" />
        <rect x="92" y="54" width="28" height="15" rx="4.5" fill="#d9f3ee" />
        <circle cx="68" cy="90" r="8" fill="#0a2f2b" />
        <circle cx="68" cy="90" r="3.5" fill="#d9f3ee" />
        <circle cx="114" cy="90" r="8" fill="#0a2f2b" />
        <circle cx="114" cy="90" r="3.5" fill="#d9f3ee" />
        <rect x="56" y="74" width="12" height="4" rx="2" fill="#fbbf24" />
      </g>

      <g>
        <circle cx="146" cy="55" r="15" fill="#ffffff" stroke="#d6ebe6" />
        <path
          d="M140 55h12M146 49v12"
          stroke="var(--color-brand)"
          strokeOpacity="0.45"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </g>

      <path
        d="M145 92c1.3 7 5 10.7 12 12-7 1.3-10.7 5-12 12-1.3-7-5-10.7-12-12 7-1.3 10.7-5 12-12Z"
        fill="#fbbf24"
        fillOpacity="0.75"
      />
    </svg>
  );
}
