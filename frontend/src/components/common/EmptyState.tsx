import { SearchX } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: LucideIcon;
  illustration?: ReactNode;
}

export function EmptyState({
  title,
  description,
  action,
  icon: Icon = SearchX,
  illustration,
}: EmptyStateProps) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-surface/80 px-6 py-12 text-center shadow-card">
      {illustration ? (
        <div className="mx-auto mb-4 flex max-w-[190px] justify-center">
          {illustration}
        </div>
      ) : (
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand ring-1 ring-inset ring-brand/10">
          <Icon size={26} aria-hidden="true" />
        </div>
      )}
      <p className="font-bold text-ink">{title}</p>
      {description && (
        <p className="mx-auto mt-1.5 max-w-sm text-sm leading-6 text-muted">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
