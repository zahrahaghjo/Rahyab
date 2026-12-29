import {
  BriefcaseBusiness,
  CheckCircle2,
  Clock3,
  FileText,
  Headphones,
  MapPin,
  PackagePlus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { PageHeader } from '../components/common/PageHeader';
import { agentItemTypeLabels } from '../features/cases/agentFixtures';
import type { ItemType } from '../features/cases/types';
import {
  agentFoundItemFixtures,
  foundItemStatusLabels,
  foundItemStatusTones,
} from '../features/lost-items/agentFixtures';
import type {
  FoundItemReportFixture,
  FoundItemStatus,
} from '../features/lost-items/agentFixtures';

type StatusFilter = 'all' | FoundItemStatus;

const itemTypeIcons = {
  bag: BriefcaseBusiness,
  documents: FileText,
  electronics: Headphones,
  clothing: PackagePlus,
  other: PackagePlus,
} as const;

const statusFilters: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'همه گزارش‌ها' },
  { value: 'free', label: 'آزاد برای بررسی' },
  { value: 'reserved', label: 'رزروشده' },
  { value: 'delivered', label: 'تحویل‌شده' },
];

function formatFoundAt(value: string) {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function FoundItemsPage() {
  const [reports, setReports] = useState(agentFoundItemFixtures);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [itemTypeFilter, setItemTypeFilter] = useState<ItemType | 'all'>('all');
  const [showForm, setShowForm] = useState(false);
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [itemType, setItemType] = useState<ItemType>('bag');
  const [draftAdded, setDraftAdded] = useState(false);

  const visibleReports = useMemo(() => {
    const query = search.trim().toLocaleUpperCase();
    return reports.filter((report) => {
      const matchesSearch =
        !query ||
        report.report_code.toLocaleUpperCase().includes(query) ||
        report.title.toLocaleUpperCase().includes(query) ||
        report.description.toLocaleUpperCase().includes(query);
      const matchesStatus =
        statusFilter === 'all' || report.item_status === statusFilter;
      const matchesType =
        itemTypeFilter === 'all' || report.item_type === itemTypeFilter;
      return matchesSearch && matchesStatus && matchesType;
    });
  }, [reports, search, statusFilter, itemTypeFilter]);

  function registerPreviewReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!description.trim() || !location.trim()) return;
    const now = new Date().toISOString();
    const report: FoundItemReportFixture = {
      id: `preview-found-${Date.now()}`,
      report_code: `DEMO-${Date.now().toString().slice(-6)}`,
      item_type: itemType,
      title: agentItemTypeLabels[itemType],
      description: description.trim(),
      location: location.trim(),
      vehicle: 'خودروی نمونه',
      found_at: now,
      item_status: 'free',
      possible_matches: [],
    };
    setReports((current) => [report, ...current]);
    setDescription('');
    setLocation('');
    setShowForm(false);
    setDraftAdded(true);
  }

  return (
    <section className="space-y-6" data-testid="agent-found-items-page">
      <PageHeader
        eyebrow="میز کار پشتیبانی"
        title="اشیای پیداشده و گزارش‌ها"
        description="گزارش رانندگان را بررسی کنید و موارد مشابه با پرونده‌های مسافران را ببینید."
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

      <div
        role="note"
        className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-900"
      >
        اطلاعات این صفحه نمونه است. ثبت‌های جدید فقط تا زمان تازه‌سازی همین صفحه
        باقی می‌مانند و به سامانه ارسال نمی‌شوند.
      </div>

      {draftAdded && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          گزارش نمونه به فهرست همین صفحه اضافه شد؛ با تازه‌سازی مرورگر حذف
          می‌شود.
        </div>
      )}

      {showForm && (
        <Card className="p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2">
            <PackagePlus size={18} className="text-brand" aria-hidden="true" />
            <h2 className="font-bold">ثبت گزارش شیء پیداشده</h2>
          </div>
          <form
            onSubmit={registerPreviewReport}
            className="grid gap-3 md:grid-cols-2"
          >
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
            <div className="md:col-span-2">
              <Button
                type="submit"
                disabled={!description.trim() || !location.trim()}
              >
                <CheckCircle2 size={16} aria-hidden="true" />
                <span className="mr-2">افزودن به نمونه‌های این صفحه</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(10rem,0.7fr)_minmax(10rem,0.7fr)]">
          <label className="text-xs font-medium text-muted">
            جست‌وجوی کد، نام یا شرح وسیله
            <span className="mt-1.5 flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-brand">
              <Search size={16} className="shrink-0" aria-hidden="true" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="جست‌وجوی گزارش‌های اشیای پیداشده"
                placeholder="کد گزارش یا نام وسیله"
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

      {visibleReports.length === 0 ? (
        <EmptyState
          title="گزارشی پیدا نشد"
          description="عبارت جست‌وجو یا فیلترها را تغییر دهید و دوباره تلاش کنید."
        />
      ) : (
        <div className="grid gap-3" aria-label="گزارش‌های اشیای پیداشده">
          {visibleReports.map((report) => {
            const ItemIcon = itemTypeIcons[report.item_type];
            return (
              <Card
                key={report.id}
                className="relative overflow-hidden p-4 md:p-5"
              >
                <span
                  className="absolute inset-y-0 right-0 w-1 bg-brand"
                  aria-hidden="true"
                />
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(15rem,0.8fr)]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand">
                        <ItemIcon size={19} aria-hidden="true" />
                      </span>
                      <h2 className="font-bold text-ink">{report.title}</h2>
                      <Badge tone={foundItemStatusTones[report.item_status]}>
                        {foundItemStatusLabels[report.item_status]}
                      </Badge>
                    </div>
                    <p className="mt-3 text-sm leading-6 text-muted">
                      {report.description}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
                      <span
                        className="font-mono font-semibold text-brand"
                        dir="ltr"
                      >
                        {report.report_code}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={14} aria-hidden="true" />
                        {report.location}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock3 size={14} aria-hidden="true" />
                        {formatFoundAt(report.found_at)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-muted">
                      خودرو: {report.vehicle}
                    </p>
                  </div>
                  <section
                    aria-label={`موارد مشابه گزارش ${report.report_code}`}
                    className="rounded-xl border border-line/80 bg-page/70 p-3"
                  >
                    <h3 className="text-sm font-bold text-ink">
                      پرونده‌های مشابه
                    </h3>
                    {report.possible_matches.length ? (
                      <ul className="mt-2 space-y-2">
                        {report.possible_matches.map((match) => (
                          <li
                            key={match.case_id}
                            className="rounded-lg border border-line bg-surface p-3"
                          >
                            <Link
                              to={`/agent/cases/${match.case_id}`}
                              className="text-sm font-semibold text-brand hover:text-brand-strong"
                            >
                              <bdi dir="ltr">{match.tracking_code}</bdi> ·{' '}
                              {match.case_title}
                            </Link>
                            <p className="mt-1 text-xs leading-5 text-muted">
                              {match.reason}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs leading-5 text-muted">
                        در داده‌های نمونه مورد مشابهی مشخص نشده است.
                      </p>
                    )}
                  </section>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <p className="sr-only">{visibleReports.length} گزارش نمایش داده شد.</p>
    </section>
  );
}
