import { useMemo, useState } from 'react';
import { Filter, Search } from 'lucide-react';

import { useGetCasesQuery } from '../api/casesApi';
import { Card } from '../components/common/Card';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { PageHeader } from '../components/common/PageHeader';
import { AgentCaseQueue } from '../features/cases/components/AgentCaseQueue';
import {
  agentItemTypeLabels,
  agentQueueLabels,
} from '../features/cases/agentFixtures';
import type { AgentCaseFixture, AgentQueue } from '../features/cases/agentFixtures';
import type { CaseSummary, ItemType } from '../features/cases/types';

const queueOrder: AgentQueue[] = ['waiting', 'assigned', 'closed'];

const queueDescriptions: Record<AgentQueue, string> = {
  waiting: 'پرونده‌هایی که هنوز به کارشناس ارجاع نشده‌اند.',
  assigned: 'پرونده‌هایی که به شما ارجاع شده‌اند.',
  closed: 'پرونده‌هایی که رسیدگی به آن‌ها پایان یافته است.',
};

function toAgentCase(item: CaseSummary, queue: AgentQueue): AgentCaseFixture {
  return {
    id: item.id,
    tracking_code: item.tracking_code,
    title: item.title,
    item_type: item.item_type,
    description: item.description,
    status: item.status,
    queue,
    passenger_name: item.passenger?.username ?? 'مسافر',
    assigned_operator: item.assigned_operator,
    latest_public_message: item.description,
    updated_at: item.updated_at,
  };
}

export function SupportDashboardPage() {
  const [trackingSearch, setTrackingSearch] = useState('');
  const [itemType, setItemType] = useState<ItemType | 'all'>('all');

  const waiting = useGetCasesQuery({ queue: 'waiting', page: 1, page_size: 100 });
  const assigned = useGetCasesQuery({ queue: 'assigned', page: 1, page_size: 100 });
  const closed = useGetCasesQuery({ queue: 'closed', page: 1, page_size: 100 });

  const queueCases = useMemo<Record<AgentQueue, AgentCaseFixture[]>>(() => {
    const byId = new Map<string, CaseSummary>();
    for (const page of [waiting.data, assigned.data, closed.data]) {
      for (const item of page?.items ?? []) {
        const existing = byId.get(item.id);
        if (!existing || item.revision >= existing.revision) {
          byId.set(item.id, item);
        }
      }
    }
    const grouped: Record<AgentQueue, AgentCaseFixture[]> = {
      waiting: [],
      assigned: [],
      closed: [],
    };
    for (const item of byId.values()) {
      const queue: AgentQueue =
        item.status === 'closed'
          ? 'closed'
          : item.status === 'in_progress'
            ? 'assigned'
            : 'waiting';
      grouped[queue].push(toAgentCase(item, queue));
    }
    return grouped;
  }, [waiting.data, assigned.data, closed.data]);

  const visibleCases = useMemo(() => {
    const normalizedSearch = trackingSearch.trim().toLocaleUpperCase();
    return [...queueCases.waiting, ...queueCases.assigned, ...queueCases.closed].filter(
      (caseItem) => {
        const matchesTrackingCode = caseItem.tracking_code
          .toLocaleUpperCase()
          .includes(normalizedSearch);
        const matchesItemType =
          itemType === 'all' || caseItem.item_type === itemType;
        return matchesTrackingCode && matchesItemType;
      },
    );
  }, [queueCases, trackingSearch, itemType]);

  const isLoading = waiting.isLoading || assigned.isLoading || closed.isLoading;
  const isError = waiting.isError || assigned.isError || closed.isError;
  const isFetching = waiting.isFetching || assigned.isFetching || closed.isFetching;

  function retryAll() {
    void waiting.refetch();
    void assigned.refetch();
    void closed.refetch();
  }

  return (
    <section className="space-y-6" data-testid="agent-dashboard">
      <PageHeader
        eyebrow="میز کار پشتیبانی"
        title="پیشخوان کارشناس"
        description="پرونده‌های مسافران را در صف‌های انتظار، ارجاع‌شده و بسته‌شده بررسی کنید."
      />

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
              <Search size={17} className="shrink-0 text-muted" aria-hidden="true" />
              <input
                type="search"
                dir="ltr"
                value={trackingSearch}
                onChange={(event) => setTrackingSearch(event.target.value)}
                placeholder="برای نمونه: RY-842615"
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
              onChange={(event) => setItemType(event.target.value as ItemType | 'all')}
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

      {isLoading ? (
        <Card className="p-4">
          <LoadingState label="در حال بارگذاری پرونده‌ها..." />
        </Card>
      ) : isError ? (
        <Card className="p-4">
          <ErrorState
            title="بارگذاری پرونده‌ها ناموفق بود"
            message="دریافت صف‌های پشتیبانی با خطا مواجه شد."
            onRetry={retryAll}
            isRetrying={isFetching}
          />
        </Card>
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-3">
          {queueOrder.map((queue) => (
            <AgentCaseQueue
              key={queue}
              queue={queue}
              title={agentQueueLabels[queue]}
              description={queueDescriptions[queue]}
              cases={visibleCases.filter((caseItem) => caseItem.queue === queue)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
