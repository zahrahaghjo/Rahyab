import { useMemo, useState } from 'react';
import { Filter, Search } from 'lucide-react';

import { Card } from '../components/common/Card';
import { PageHeader } from '../components/common/PageHeader';
import { AgentCaseQueue } from '../features/cases/components/AgentCaseQueue';
import {
  agentCaseFixtures,
  agentItemTypeLabels,
  agentQueueLabels,
} from '../features/cases/agentFixtures';
import type { AgentQueue } from '../features/cases/agentFixtures';
import type { ItemType } from '../features/cases/types';

const queueOrder: AgentQueue[] = ['waiting', 'assigned', 'closed'];

const queueDescriptions: Record<AgentQueue, string> = {
  waiting: 'پرونده‌هایی که هنوز به کارشناس ارجاع نشده‌اند.',
  assigned: 'پرونده‌هایی که در این نمونه به شما ارجاع شده‌اند.',
  closed: 'پرونده‌هایی که رسیدگی به آن‌ها پایان یافته است.',
};

export function SupportDashboardPage() {
  const [trackingSearch, setTrackingSearch] = useState('');
  const [itemType, setItemType] = useState<ItemType | 'all'>('all');

  const visibleCases = useMemo(() => {
    const normalizedSearch = trackingSearch.trim().toLocaleUpperCase();
    return agentCaseFixtures.filter((caseItem) => {
      const matchesTrackingCode = caseItem.tracking_code
        .toLocaleUpperCase()
        .includes(normalizedSearch);
      const matchesItemType = itemType === 'all' || caseItem.item_type === itemType;
      return matchesTrackingCode && matchesItemType;
    });
  }, [trackingSearch, itemType]);

  return (
    <section className="space-y-6" data-testid="agent-dashboard">
      <PageHeader
        eyebrow="میز کار پشتیبانی"
        title="پیشخوان کارشناس"
        description="پرونده‌های مسافران را در صف‌های انتظار، ارجاع‌شده و بسته‌شده بررسی کنید."
      />

      <div
        role="note"
        className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-900"
      >
        اطلاعات این بخش نمونه و صرفاً برای نمایش رابط کاربری است؛ داده‌ها زنده نیستند و تغییرها ذخیره نمی‌شوند.
      </div>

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
    </section>
  );
}
