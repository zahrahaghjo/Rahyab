import { CheckCircle2, LoaderCircle, Plus, Search, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';

import { getApiErrorMessage } from '../api/apiError';
import {
  useCreateFoundItemMutation,
  useGetFoundItemsQuery,
} from '../api/foundItemsApi';
import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { PageHeader } from '../components/common/PageHeader';
import { agentItemTypeLabels } from '../features/cases/agentFixtures';
import type { ItemType } from '../features/cases/types';
import { FoundItemCard } from '../features/lost-items/FoundItemCard';
import type { FoundItemStatus } from '../features/lost-items/types';

type StatusFilter = 'all' | FoundItemStatus;

const statusFilters: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'همه گزارش‌ها' },
  { value: 'free', label: 'آزاد برای بررسی' },
  { value: 'reserved', label: 'رزروشده' },
  { value: 'delivered', label: 'تحویل‌شده' },
];

function defaultFoundAt() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

export function FoundItemsPage() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [itemTypeFilter, setItemTypeFilter] = useState<ItemType | 'all'>('all');
  const [showForm, setShowForm] = useState(false);
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [privateMarker, setPrivateMarker] = useState('');
  const [itemType, setItemType] = useState<ItemType>('bag');
  const [foundAt, setFoundAt] = useState(defaultFoundAt);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [createFoundItem, createState] = useCreateFoundItemMutation();

  const query = useGetFoundItemsQuery({
    q: search.trim() || undefined,
    status: statusFilter === 'all' ? undefined : statusFilter,
    item_type: itemTypeFilter === 'all' ? undefined : itemTypeFilter,
    page: 1,
    page_size: 100,
  });
  const items = query.data?.items ?? [];

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !description.trim() ||
      !location.trim() ||
      !privateMarker.trim() ||
      !foundAt
    ) {
      return;
    }
    setFormError('');
    setNotice('');
    try {
      await createFoundItem({
        vehicle_id: null,
        item_type: itemType,
        description: description.trim(),
        location: location.trim(),
        private_marker: privateMarker.trim(),
        found_at: new Date(foundAt).toISOString(),
      }).unwrap();
      setDescription('');
      setLocation('');
      setPrivateMarker('');
      setFoundAt(defaultFoundAt());
      setShowForm(false);
      setNotice('گزارش شیء پیداشده ثبت شد.');
    } catch (caught) {
      setFormError(getApiErrorMessage(caught));
    }
  }

  return (
    <section className="space-y-6" data-testid="agent-found-items-page">
      <PageHeader
        eyebrow="میز کار پشتیبانی"
        title="اشیای پیداشده و گزارش‌ها"
        description="گزارش رانندگان را ثبت، ویرایش و با پرونده‌های مسافران مقایسه کنید."
        actions={
          <Button onClick={() => setShowForm((current) => !current)}>
            {showForm ? (
              <X size={17} aria-hidden="true" />
            ) : (
              <Plus size={17} aria-hidden="true" />
            )}
            <span className="mr-2">
              {showForm ? 'بستن فرم' : 'ثبت شیء پیداشده'}
            </span>
          </Button>
        }
      />

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {notice}
        </div>
      )}

      {showForm && (
        <Card className="p-4 sm:p-5">
          <h2 className="mb-4 font-bold">ثبت گزارش شیء پیداشده</h2>
          <form onSubmit={handleCreate} className="grid gap-3 md:grid-cols-2">
            <label className="text-sm font-medium text-ink">
              نوع وسیله
              <select
                value={itemType}
                onChange={(event) =>
                  setItemType(event.target.value as ItemType)
                }
                className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand"
              >
                {Object.entries(agentItemTypeLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-ink">
              محل پیدا شدن
              <input
                required
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="برای نمونه: صندلی عقب"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand"
              />
            </label>
            <label className="text-sm font-medium text-ink md:col-span-2">
              شرح وسیله و نشانه‌های قابل‌تشخیص
              <textarea
                required
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="رنگ، اندازه، نوشته یا نشانه‌های ظاهری را بنویسید…"
                className="mt-1.5 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-6 outline-none focus:border-brand"
              />
            </label>
            <label className="text-sm font-medium text-ink">
              نشانه خصوصی (فقط پشتیبانی)
              <input
                required
                value={privateMarker}
                onChange={(event) => setPrivateMarker(event.target.value)}
                placeholder="نشانه‌ای که فقط کارشناس می‌بیند"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand"
              />
            </label>
            <label className="text-sm font-medium text-ink">
              زمان پیدا شدن
              <input
                required
                type="datetime-local"
                value={foundAt}
                onChange={(event) => setFoundAt(event.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand"
              />
            </label>
            {formError && (
              <p role="alert" className="text-sm text-red-700 md:col-span-2">
                {formError}
              </p>
            )}
            <div className="md:col-span-2">
              <Button
                type="submit"
                disabled={
                  createState.isLoading ||
                  !description.trim() ||
                  !location.trim() ||
                  !privateMarker.trim()
                }
              >
                {createState.isLoading ? (
                  <LoaderCircle
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2 size={16} aria-hidden="true" />
                )}
                <span className="mr-2">ثبت گزارش</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(10rem,0.7fr)_minmax(10rem,0.7fr)]">
          <label className="text-xs font-medium text-muted">
            جست‌وجوی کد یا شرح وسیله
            <span className="mt-1.5 flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand">
              <Search size={16} className="shrink-0" aria-hidden="true" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="جست‌وجوی گزارش‌های اشیای پیداشده"
                placeholder="کد گزارش یا شرح وسیله"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
            </span>
          </label>
          <label className="text-xs font-medium text-muted">
            وضعیت وسیله
            <select
              aria-label="فیلتر وضعیت وسیله"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as StatusFilter)
              }
              className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand"
            >
              {statusFilters.map((filter) => (
                <option key={filter.value} value={filter.value}>
                  {filter.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-muted">
            نوع وسیله
            <select
              aria-label="فیلتر نوع وسیله"
              value={itemTypeFilter}
              onChange={(event) =>
                setItemTypeFilter(event.target.value as ItemType | 'all')
              }
              className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand"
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

      {query.isLoading ? (
        <Card className="p-4">
          <LoadingState label="در حال دریافت گزارش‌ها..." />
        </Card>
      ) : query.isError ? (
        <ErrorState
          title="دریافت گزارش‌ها ناموفق بود"
          message={getApiErrorMessage(query.error)}
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="گزارشی پیدا نشد"
          description="عبارت جست‌وجو یا فیلترها را تغییر دهید و دوباره تلاش کنید."
        />
      ) : (
        <div className="grid gap-3" aria-label="گزارش‌های اشیای پیداشده">
          {items.map((item) => (
            <FoundItemCard key={item.id} item={item} />
          ))}
        </div>
      )}
      {query.isFetching && !query.isLoading && (
        <p className="text-xs text-muted">در حال به‌روزرسانی…</p>
      )}
      <p className="sr-only">{items.length} گزارش نمایش داده شد.</p>
    </section>
  );
}
