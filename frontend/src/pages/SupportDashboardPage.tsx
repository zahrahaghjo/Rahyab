import { Filter, LoaderCircle, RefreshCw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';

import { getApiErrorMessage } from '../api/apiError';
import {
  useClaimCaseMutation,
  useGetAgentCasesQuery,
} from '../api/supportCasesApi';
import { Card } from '../components/common/Card';
import { PageHeader } from '../components/common/PageHeader';
import { AgentCaseQueue } from '../features/cases/components/AgentCaseQueue';
import type { AgentQueue } from '../features/cases/components/AgentCaseQueue';
import {
  agentItemTypeLabels,
  agentQueueLabels,
} from '../features/cases/agentFixtures';
import type { ItemType } from '../features/cases/types';
import { useRealtimeEvent, useRealtimeResync } from '../features/realtime';

const queueOrder: AgentQueue[] = ['waiting', 'assigned', 'closed'];

const queueDescriptions: Record<AgentQueue, string> = {
  waiting: 'پرونده‌هایی که هنوز به کارشناس ارجاع نشده‌اند.',
  assigned: 'پرونده‌های باز که به شما ارجاع شده‌اند.',
  closed: 'پرونده‌هایی که رسیدگی به آن‌ها پایان یافته است.',
};

const apiQueue: Record<AgentQueue, 'waiting' | 'mine' | 'closed'> = {
  waiting: 'waiting',
  assigned: 'mine',
  closed: 'closed',
};

export function SupportDashboardPage() {
  const [trackingSearch, setTrackingSearch] = useState('');
  const [itemType, setItemType] = useState<ItemType | 'all'>('all');
  const [claimError, setClaimError] = useState('');
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [claimCase] = useClaimCaseMutation();

  const queryBase = {
    q: trackingSearch.trim() || undefined,
    item_type: itemType === 'all' ? undefined : itemType,
    page: 1,
    page_size: 100,
  };

  const waitingQuery = useGetAgentCasesQuery(
    { ...queryBase, queue: apiQueue.waiting },
    { pollingInterval: 1500 },
  );
  const assignedQuery = useGetAgentCasesQuery(
    { ...queryBase, queue: apiQueue.assigned },
    { pollingInterval: 1500 },
  );
  const closedQuery = useGetAgentCasesQuery(
    { ...queryBase, queue: apiQueue.closed },
    { pollingInterval: 1500 },
  );
  const queues = useMemo(
    () => ({
      waiting: waitingQuery,
      assigned: assignedQuery,
      closed: closedQuery,
    }),
    [waitingQuery, assignedQuery, closedQuery],
  );

  useRealtimeEvent((event) => {
    if (
      event.event_type === 'case.created' ||
      event.event_type === 'case.assignment_changed' ||
      event.event_type === 'case.status_changed'
    ) {
      void waitingQuery.refetch();
      void assignedQuery.refetch();
      void closedQuery.refetch();
    }
  });

  useRealtimeResync(() => {
    void waitingQuery.refetch();
    void assignedQuery.refetch();
    void closedQuery.refetch();
  });

  async function handleClaim(caseId: string) {
    setClaimError('');
    setClaimingId(caseId);
    try {
      await claimCase({
        caseId,
        idempotency_key: crypto.randomUUID(),
      }).unwrap();
    } catch (caught) {
      setClaimError(getApiErrorMessage(caught));
    } finally {
      setClaimingId(null);
    }
  }

  return (
    <section className="space-y-6" data-testid="agent-dashboard">
      <PageHeader
        eyebrow="میز کار پشتیبانی"
        title="پیشخوان کارشناس"
        description="پرونده‌های مسافران را در صف‌های انتظار، ارجاع‌شده و بسته‌شده بررسی کنید."
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1.5 text-xs font-medium text-brand">
            <RefreshCw size={13} aria-hidden="true" />
            به‌روزرسانی خودکار
          </span>
        }
      />

      {claimError && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {claimError}
        </p>
      )}

      <Card className="p-4 sm:p-5">
        <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-ink">
          <Filter size={17} className="text-brand" aria-hidden="true" />
          جست‌وجو و فیلتر پرونده‌ها
        </div>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(13rem,0.6fr)]">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">
              جست‌وجو بر اساس کد پیگیری
            </span>
            <span className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15">
              <Search
                size={17}
                className="shrink-0 text-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                dir="ltr"
                value={trackingSearch}
                onChange={(event) => setTrackingSearch(event.target.value)}
                placeholder="برای نمونه: RY-240001"
                aria-label="جست‌وجو بر اساس کد پیگیری"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/70"
              />
            </span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">
              نوع وسیله
            </span>
            <select
              value={itemType}
              onChange={(event) =>
                setItemType(event.target.value as ItemType | 'all')
              }
              aria-label="فیلتر بر اساس نوع وسیله"
              className="min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
            >
              <option value="all">همه نوع‌ها</option>
              {Object.entries(agentItemTypeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Card>

      <div className="grid items-start gap-5 xl:grid-cols-3">
        {queueOrder.map((queue) => {
          const query = queues[queue];
          return (
            <AgentCaseQueue
              key={queue}
              queue={queue}
              title={agentQueueLabels[queue]}
              description={queueDescriptions[queue]}
              cases={query.data?.items ?? []}
              isLoading={query.isLoading}
              isFetching={query.isFetching}
              isError={query.isError}
              onRetry={() => void query.refetch()}
              onClaim={queue === 'waiting' ? handleClaim : undefined}
              claimingId={claimingId}
            />
          );
        })}
      </div>
      {Object.values(queues).some((query) => query.isFetching) && (
        <p
          role="status"
          className="inline-flex items-center gap-1.5 text-xs text-muted"
        >
          <LoaderCircle
            size={13}
            className="animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
          اطلاعات صف‌ها به‌روز می‌شود…
        </p>
      )}
    </section>
  );
}
