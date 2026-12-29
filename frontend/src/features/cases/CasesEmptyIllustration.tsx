interface CasesEmptyIllustrationProps {
  className?: string;
}

export function CasesEmptyIllustration({
  className = '',
}: CasesEmptyIllustrationProps) {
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
      <circle cx="156" cy="82" r="5" fill="#fde68a" />
      <circle
        cx="46"
        cy="44"
        r="4"
        fill="var(--color-brand)"
        fillOpacity="0.18"
      />

      <rect
        x="67"
        y="36"
        width="66"
        height="76"
        rx="12"
        fill="#ffffff"
        stroke="#d6ebe6"
        strokeWidth="2"
      />
      <rect
        x="86"
        y="29"
        width="28"
        height="13"
        rx="6.5"
        fill="var(--color-brand)"
      />
      <rect x="81" y="57" width="38" height="6" rx="3" fill="#d9eeea" />
      <rect x="81" y="72" width="28" height="6" rx="3" fill="#edf7f5" />
      <rect x="81" y="87" width="34" height="6" rx="3" fill="#edf7f5" />

      <g>
        <circle cx="140" cy="44" r="19" fill="#fbbf24" />
        <path
          d="M134.5 39.5c0-3.4 2.5-5.8 6-5.8 3.3 0 5.6 2.1 5.6 5.1 0 2.6-1.5 3.9-3.6 5.1-1.6.9-2.3 1.7-2.3 3.2"
          stroke="#ffffff"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="140.2" cy="53" r="2" fill="#ffffff" />
      </g>

      <path
        d="M47 87c1.3 7 5 10.7 12 12-7 1.3-10.7 5-12 12-1.3-7-5-10.7-12-12 7-1.3 10.7-5 12-12Z"
        fill="var(--color-brand)"
        fillOpacity="0.25"
      />
    </svg>
  );
}
