import { Ticket } from 'lucide-react';

interface TrackingCodeProps {
  code: string;
  label?: string;
  className?: string;
}

export function TrackingCode({
  code,
  label,
  className = '',
}: TrackingCodeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-xl border border-brand/20 bg-gradient-to-l from-brand-tint via-surface to-brand-tint px-2.5 py-1.5 shadow-sm ${className}`}
    >
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-brand text-white shadow-sm">
        <Ticket size={13} aria-hidden="true" />
      </span>
      {label && <span className="text-[11px] text-muted">{label}</span>}
      <span
        dir="ltr"
        className="font-mono text-xs font-bold tracking-[0.14em] text-brand"
      >
        {code}
      </span>
    </span>
  );
}
