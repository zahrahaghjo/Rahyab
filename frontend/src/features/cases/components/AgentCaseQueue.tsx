import { ArrowUpRight, Clock3, LoaderCircle, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Badge } from '../../../components/common/Badge';
import { Button } from '../../../components/common/Button';
import { Card } from '../../../components/common/Card';
import { EmptyState } from '../../../components/common/EmptyState';
import { ErrorState } from '../../../components/common/ErrorState';
import { LoadingState } from '../../../components/common/LoadingState';
import { agentItemTypeLabels } from '../agentFixtures';
import type { AgentCaseSummary } from '../types';

export type AgentQueue = 'waiting' | 'assigned' | 'closed';

interface AgentCaseQueueProps {
  queue: AgentQueue;
  title: string;
  description: string;
  cases: AgentCaseSummary[];
  isLoading?: boolean;
  isFetching?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  onClaim?: (caseId: string) => void;
  claimingId?: string | null;
}

const statusLabels = {
  ai_handling: 'در حال بررسی هوشمند',
  waiting_agent: 'در انتظار کارشناس',
  in_progress: 'در حال پیگیری',
  closed: 'بسته‌شده',
} as const;

const statusTones = {
  ai_handling: 'info',
  waiting_agent: 'warning',
  in_progress: 'brand',
  closed: 'neutral',
} as const;

const queueStyles: Record<
  AgentQueue,
  { strip: string; countTone: 'warning' | 'brand' | 'neutral' }
> = {
  waiting: { strip: 'bg-amber-400', countTone: 'warning' },
  assigned: { strip: 'bg-brand', countTone: 'brand' },
  closed: { strip: 'bg-muted/40', countTone: 'neutral' },
};

function formatUpdatedAt(value: string) {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function AgentCaseQueue({
  queue,
  title,
  description,
  cases,
  isLoading = false,
  isFetching = false,
  isError = false,
  onRetry,
  onClaim,
  claimingId = null,
}: AgentCaseQueueProps) {
  return (
    <Card className="min-w-0 overflow-hidden">
      <span
        className={`block h-1 ${queueStyles[queue].strip}`}
        aria-hidden="true"
      />
      <div className="flex items-start justify-between gap-3 border-b border-line/70 px-4 py-4 sm:px-5">
        <div>
          <h2 className="font-bold text-ink">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-muted">{description}</p>
        </div>
        <Badge
          tone={cases.length ? queueStyles[queue].countTone : 'neutral'}
          aria-label={`${cases.length} پرونده`}
        >
          {cases.length}
        </Badge>
      </div>

      {isLoading ? (
        <div className="p-4 sm:p-5">
          <LoadingState label="در حال دریافت پرونده‌ها..." />
        </div>
      ) : isError ? (
        <div className="p-4 sm:p-5">
          <ErrorState
            title="دریافت صف ناموفق بود"
            message="فهرست پرونده‌ها بارگذاری نشد."
            onRetry={onRetry}
            isRetrying={isFetching}
          />
        </div>
      ) : cases.length === 0 ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            title="پرونده‌ای پیدا نشد"
            description="کد پیگیری یا نوع وسیله را تغییر دهید و دوباره جست‌وجو کنید."
          />
        </div>
      ) : (
        <ul aria-label={`${title} list`} className="divide-y divide-line/70">
          {cases.map((caseItem) => (
            <li
              key={caseItem.id}
              className="p-4 transition-colors hover:bg-page/40 sm:p-5"
            >
              <Link
                to={`/agent/cases/${caseItem.id}`}
                aria-label={`باز کردن پرونده ${caseItem.tracking_code}`}
                className="group block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold tracking-wide text-brand">
                      {caseItem.tracking_code}
                    </p>
                    <h3 className="mt-1 truncate font-bold text-ink">
                      {caseItem.title}
                    </h3>
                  </div>
                  <Badge tone={statusTones[caseItem.status]}>
                    {statusLabels[caseItem.status]}
                  </Badge>
                </div>

                <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted">
                  {caseItem.latest_public_message ?? caseItem.description}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
                  <span>{agentItemTypeLabels[caseItem.item_type]}</span>
                  <span className="inline-flex items-center gap-1">
                    <UserRound size={14} aria-hidden="true" />
                    {caseItem.passenger.username}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock3 size={14} aria-hidden="true" />
                    {formatUpdatedAt(caseItem.updated_at)}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-line/60 pt-3">
                  <span className="text-xs text-muted">
                    {caseItem.assigned_operator
                      ? `کارشناس: ${caseItem.assigned_operator.username}`
                      : 'بدون کارشناس'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                    مشاهده پرونده
                    <ArrowUpRight
                      size={15}
                      aria-hidden="true"
                      className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                    />
                  </span>
                </div>
              </Link>
              {onClaim &&
                queue === 'waiting' &&
                caseItem.assigned_operator === null && (
                  <div className="mt-3">
                    <Button
                      className="w-full"
                      disabled={claimingId === caseItem.id}
                      onClick={() => onClaim(caseItem.id)}
                      aria-label={`ارجاع پرونده ${caseItem.tracking_code} به من`}
                    >
                      {claimingId === caseItem.id && (
                        <LoaderCircle
                          className="animate-spin motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                      )}
                      ارجاع به من
                    </Button>
                  </div>
                )}
            </li>
          ))}
        </ul>
      )}
      <span className="sr-only">صف: {queue}</span>
    </Card>
  );
}
