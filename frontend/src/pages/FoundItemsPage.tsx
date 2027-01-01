import { LoaderCircle, Plus, RefreshCw, Search, X } from 'lucide-react';
import { useState } from 'react';

import { getApiErrorMessage } from '../api/apiError';
import {
  useGetFoundReportsQuery,
  useGetVehiclesQuery,
} from '../api/foundItemsApi';
import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { Modal } from '../components/common/Modal';
import { PageHeader } from '../components/common/PageHeader';
import { Pagination } from '../components/common/Pagination';
import { SelectField } from '../components/common/SelectField';
import type { SelectFieldOption } from '../components/common/SelectField';
import { agentItemTypeLabels } from '../features/cases/agentFixtures';
import { itemTypeMeta } from '../features/cases/presentation';
import type { ItemType } from '../features/cases/types';
import { DriverReportCard } from '../features/lost-items/DriverReportCard';
import { DriverReportForm } from '../features/lost-items/DriverReportForm';
import type { FoundReportStatus } from '../features/lost-items/types';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

type StatusFilter = 'all' | FoundReportStatus;

const statusFilters: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'همه گزارش‌ها' },
  { value: 'active', label: 'فعال' },
  { value: 'merged', label: 'ادغام‌شده' },
];

const itemTypeOptions: SelectFieldOption[] = [
  { value: 'all', label: 'همه نوع‌ها' },
  ...Object.entries(agentItemTypeLabels).map(([value, label]) => ({
    value,
    label,
    icon: itemTypeMeta[value as ItemType]?.icon,
  })),
];

const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 10;

const reportColumns = [
  { label: 'کد رهگیری', widthClass: 'md:w-[5.5rem]' },
  { label: 'خودرو', widthClass: 'md:w-[8.75rem]' },
  { label: 'شرح' },
  { label: 'نوع وسیله', widthClass: 'md:w-[7.75rem]' },
  { label: 'وضعیت گزارش', widthClass: 'md:w-[6.75rem]' },
  { label: 'وضعیت شیء', widthClass: 'md:w-[7.5rem]' },
  { label: 'محل پیدا شدن', widthClass: 'md:w-[9.5rem]' },
  { label: 'زمان پیدا شدن', widthClass: 'md:w-[8rem]' },
  { label: 'اقدامات', widthClass: 'md:w-[6rem]' },
];

export function FoundItemsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [vehicleIdFilter, setVehicleIdFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [itemTypeFilter, setItemTypeFilter] = useState<ItemType | 'all'>('all');
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [notice, setNotice] = useState<{ trackingCode: string } | null>(null);
  const [debouncedSearch, setDebouncedSearchNow] = useDebouncedValue(
    searchInput.trim(),
    SEARCH_DEBOUNCE_MS,
  );
  const {
    data: vehicles = [],
    isLoading: vehiclesLoading,
    isFetching: vehiclesFetching,
    isError: vehiclesError,
    refetch: refetchVehicles,
  } = useGetVehiclesQuery();

  const query = useGetFoundReportsQuery({
    q: debouncedSearch || undefined,
    status: statusFilter === 'all' ? undefined : statusFilter,
    item_type: itemTypeFilter === 'all' ? undefined : itemTypeFilter,
    vehicle_id: vehicleIdFilter || undefined,
    page,
    page_size: PAGE_SIZE,
  });
  const reports = query.data?.items ?? [];
  const total = query.data?.total ?? reports.length;
  const activePage = query.data?.page ?? page;
  const activePageSize = query.data?.page_size ?? PAGE_SIZE;
  const hasActiveFilters =
    searchInput.trim() !== '' ||
    vehicleIdFilter !== '' ||
    statusFilter !== 'all' ||
    itemTypeFilter !== 'all';

  function clearFilters() {
    setSearchInput('');
    setVehicleIdFilter('');
    setStatusFilter('all');
    setItemTypeFilter('all');
    setDebouncedSearchNow('');
    setPage(1);
  }

  function handleRegistered(trackingCode: string) {
    setShowForm(false);
    setPage(1);
    setNotice({ trackingCode });
  }

  const refreshing = query.isFetching || vehiclesFetching;

  async function handleRefresh() {
    setNotice(null);
    await Promise.allSettled([query.refetch(), refetchVehicles()]);
  }

  return (
    <section
      dir="rtl"
      className="space-y-6"
      data-testid="agent-found-items-page"
    >
      <PageHeader
        eyebrow="میز کار پشتیبانی"
        title="مدیریت اشیای پیداشده"
        description="گزارش‌های رانندگان را جست‌وجو، فیلتر و بررسی کنید."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              aria-busy={refreshing}
              aria-label="به‌روزرسانی فهرست گزارش‌ها"
            >
              {refreshing ? (
                <LoaderCircle
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <RefreshCw size={17} aria-hidden="true" />
              )}
              <span className="mr-2">
                {refreshing ? 'در حال به‌روزرسانی…' : 'به‌روزرسانی'}
              </span>
            </Button>
            <Button onClick={() => setShowForm(true)}>
              <Plus size={17} aria-hidden="true" />
              <span className="mr-2">ثبت شیء پیداشده</span>
            </Button>
          </div>
        }
      />

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span>گزارش شیء پیداشده ثبت شد.</span>{' '}
          <span>
            کد رهگیری:{' '}
            <bdi dir="ltr" className="font-mono font-semibold">
              {notice.trackingCode}
            </bdi>
          </span>
        </div>
      )}

      {showForm && (
        <Modal
          ariaLabel="ثبت گزارش شیء پیداشده"
          onClose={() => setShowForm(false)}
        >
          <DriverReportForm onSuccess={handleRegistered} />
        </Modal>
      )}

      <Card dir="rtl" className="p-4 sm:p-5" data-testid="found-items-filters">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(14rem,0.7fr)_minmax(10rem,0.7fr)_minmax(10rem,0.7fr)]">
          <label className="min-w-0 text-xs font-medium text-muted">
            جست‌وجو بر اساس کد رهگیری یا شرح وسیله
            <span className="mt-1.5 flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand">
              <Search size={16} className="shrink-0" aria-hidden="true" />
              <input
                value={searchInput}
                onChange={(event) => {
                  setSearchInput(event.target.value);
                  setPage(1);
                }}
                aria-label="جست‌وجوی گزارش‌های اشیای پیداشده"
                placeholder="کد رهگیری مانند F-123456 یا شرح وسیله"
                dir="rtl"
                className="min-w-0 flex-1 bg-transparent text-right text-sm outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="پاک کردن جست‌وجو"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedSearchNow('');
                    setPage(1);
                  }}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-page hover:text-ink"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </span>
            <span className="mt-1 block text-[11px] font-normal text-muted">
              قالب کد رهگیری: F-123456
            </span>
          </label>
          <label className="min-w-0 text-xs font-medium text-muted">
            وسیله نقلیه
            <SelectField
              className="mt-1.5"
              ariaLabel="فیلتر بر اساس وسیله نقلیه"
              searchable
              searchPlaceholder="شماره پلاک را وارد کنید…"
              searchAriaLabel="جست‌وجوی فیلتر خودرو با شماره پلاک"
              disabled={vehiclesLoading || vehiclesError}
              value={vehicleIdFilter}
              options={[
                { value: '', label: 'همه خودروها' },
                ...vehicles.map((vehicle) => ({
                  value: vehicle.id,
                  label: `${vehicle.model} — ${vehicle.plate_number}`,
                })),
              ]}
              onChange={(value) => {
                setVehicleIdFilter(value);
                setPage(1);
              }}
            />
            {vehiclesLoading && (
              <span className="mt-1 block text-[11px] font-normal text-muted">
                در حال دریافت خودروها…
              </span>
            )}
            {vehiclesError && (
              <span
                role="alert"
                className="mt-1 block text-[11px] font-normal text-red-700"
              >
                دریافت خودروها ناموفق بود.{' '}
                <button
                  type="button"
                  className="underline"
                  onClick={() => void refetchVehicles()}
                >
                  تلاش دوباره
                </button>
              </span>
            )}
          </label>
          <label className="min-w-0 text-xs font-medium text-muted">
            وضعیت گزارش
            <SelectField
              className="mt-1.5"
              ariaLabel="فیلتر وضعیت گزارش"
              value={statusFilter}
              options={statusFilters}
              onChange={(value) => {
                setStatusFilter(value as StatusFilter);
                setPage(1);
              }}
            />
          </label>
          <label className="min-w-0 text-xs font-medium text-muted">
            نوع وسیله
            <SelectField
              className="mt-1.5"
              ariaLabel="فیلتر نوع وسیله"
              value={itemTypeFilter}
              options={itemTypeOptions}
              onChange={(value) => {
                setItemTypeFilter(value as ItemType | 'all');
                setPage(1);
              }}
            />
          </label>
        </div>
        {hasActiveFilters && (
          <div className="mt-3 flex justify-end border-t border-line/70 pt-3">
            <Button
              variant="secondary"
              className="min-h-10 px-3 text-xs"
              onClick={clearFilters}
            >
              <X size={14} aria-hidden="true" />
              <span className="mr-1.5">پاک کردن جست‌وجو و فیلترها</span>
            </Button>
          </div>
        )}
      </Card>

      {query.isError && query.data && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <span>به‌روزرسانی فهرست گزارش‌ها ناموفق بود.</span>
          <button
            type="button"
            className="underline disabled:opacity-60"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
          >
            تلاش دوباره
          </button>
        </div>
      )}

      {query.isLoading ? (
        <Card className="p-4">
          <LoadingState label="در حال دریافت گزارش‌ها..." />
        </Card>
      ) : query.isError && !query.data ? (
        <ErrorState
          title="دریافت گزارش‌ها ناموفق بود"
          message={getApiErrorMessage(query.error)}
          onRetry={() => void handleRefresh()}
          isRetrying={refreshing}
        />
      ) : reports.length === 0 ? (
        <EmptyState
          title="گزارشی پیدا نشد"
          description={
            hasActiveFilters
              ? 'عبارت جست‌وجو یا فیلترها را تغییر دهید و دوباره تلاش کنید.'
              : 'هنوز گزارشی از رانندگان ثبت نشده است.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" onClick={clearFilters}>
                نمایش همه گزارش‌ها
              </Button>
            ) : (
              <Button
                onClick={() => setShowForm(true)}
                className="min-h-12 px-5"
              >
                <Plus size={18} aria-hidden="true" />
                <span className="mr-1.5">ثبت اولین گزارش</span>
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className="overflow-x-auto md:rounded-2xl md:border md:border-line/80 md:bg-surface md:shadow-card">
            <table
              aria-label="گزارش‌های رانندگان"
              className="block w-full space-y-3 border-separate border-spacing-0 text-right text-sm md:table md:min-w-[1180px] md:table-fixed md:space-y-0"
            >
              <thead className="hidden md:table-header-group">
                <tr className="bg-page/70">
                  {reportColumns.map(({ label, widthClass }) => (
                    <th
                      key={label}
                      scope="col"
                      className={`whitespace-nowrap border-b border-line px-3 py-3 text-right text-xs font-semibold text-muted${widthClass ? ` ${widthClass}` : ''}`}
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              {reports.map((report) => (
                <DriverReportCard key={report.id} report={report} />
              ))}
            </table>
          </div>
          <Pagination
            page={activePage}
            pageSize={activePageSize}
            total={total}
            onPageChange={setPage}
            disabled={query.isFetching}
          />
        </>
      )}
      {refreshing && !query.isLoading && (
        <p role="status" className="text-xs text-muted">
          در حال به‌روزرسانی…
        </p>
      )}
      <p className="sr-only">{reports.length} گزارش نمایش داده شد.</p>
    </section>
  );
}
