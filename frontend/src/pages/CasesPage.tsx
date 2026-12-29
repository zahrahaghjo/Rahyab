import {
  CheckCircle2,
  ChevronLeft,
  Clock3,
  FileText,
  FolderOpen,
  Inbox,
  Plus,
  UserRound,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useGetCasesQuery } from '../api/casesApi';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { buttonClassName } from '../components/common/buttonStyles';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import {
  CasesEmptyIllustration,
  CasesIllustration,
  caseStatusMeta,
  itemTypeMeta,
  TrackingCode,
} from '../features/cases';
import type { CaseStatus } from '../features/cases';
import { formatDateTime } from '../utils/formatDate';

type CaseFilter = 'all' | 'active' | 'waiting' | 'closed';

const filters: { key: CaseFilter; label: string }[] = [
  { key: 'all', label: 'همه پرونده‌ها' },
  { key: 'active', label: 'در حال بررسی' },
  { key: 'waiting', label: 'در انتظار پشتیبانی' },
  { key: 'closed', label: 'بسته شده' },
];

function matchesFilter(status: CaseStatus, filter: CaseFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'active') {
    return status === 'ai_handling' || status === 'in_progress';
  }
  if (filter === 'waiting') return status === 'waiting_agent';
  return status === 'closed';
}

export function CasesPage() {
  const [filter, setFilter] = useState<CaseFilter>('all');
  const { data, isLoading, isError, refetch } = useGetCasesQuery({
    page: 1,
    page_size: 100,
  });
  const cases = data?.items ?? [];
  const visibleCases = cases.filter((item) =>
    matchesFilter(item.status, filter),
  );
  const totalCases = data?.total ?? cases.length;
  const openCount = cases.filter((item) => item.status !== 'closed').length;
  const closedCount = cases.length - openCount;
  const showCreateCaseAction = !isLoading && !isError && cases.length > 0;

  const percentOf = (count: number) =>
    totalCases === 0 ? 0 : Math.round((count / totalCases) * 100);

  const stats = [
    {
      label: 'کل پرونده‌ها',
      value: totalCases,
      icon: Inbox,
      className: 'bg-brand-soft text-brand',
      barClass: 'bg-brand',
      percent: 100,
    },
    {
      label: 'در حال پیگیری',
      value: openCount,
      icon: FolderOpen,
      className: 'bg-sky-50 text-sky-700',
      barClass: 'bg-sky-500',
      percent: percentOf(openCount),
    },
    {
      label: 'بسته شده',
      value: closedCount,
      icon: CheckCircle2,
      className: 'bg-emerald-50 text-emerald-700',
      barClass: 'bg-emerald-500',
      percent: percentOf(closedCount),
    },
  ];

  return (
    <section className="space-y-6">
      <div className="rise-in flex items-center justify-between gap-6">
        <div>
          <p className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">
            <FileText size={13} aria-hidden="true" />
            پیگیری پرونده‌ها
          </p>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            پرونده‌های من
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
            وضعیت پرونده‌ها، اپراتور مسئول و آخرین به‌روزرسانی هر پیگیری را از
            این بخش دنبال کنید.
          </p>
          {showCreateCaseAction && (
            <div className="mt-4">
              <Link to="/trips" className={buttonClassName('primary')}>
                <Plus aria-hidden="true" />
                ثبت پرونده جدید
              </Link>
            </div>
          )}
        </div>
        <CasesIllustration className="hidden w-52 shrink-0 md:block lg:w-64" />
      </div>

      {isLoading ? (
        <Card className="p-4">
          <LoadingState label="در حال بارگذاری پرونده‌ها..." />
        </Card>
      ) : isError ? (
        <ErrorState
          title="بارگذاری پرونده‌ها ناموفق بود"
          message="دریافت فهرست پرونده‌ها با خطا مواجه شد."
          action={
            <Button variant="secondary" onClick={() => void refetch()}>
              تلاش دوباره
            </Button>
          }
        />
      ) : !cases.length ? (
        <EmptyState
          illustration={<CasesEmptyIllustration className="w-full" />}
          title="هنوز پرونده‌ای ثبت نکرده‌اید"
          description="برای ثبت پرونده جدید، یکی از سفرهای خود را انتخاب کنید."
          action={
            <Link to="/trips" className={buttonClassName('primary')}>
              <Plus aria-hidden="true" />
              ثبت پرونده جدید
            </Link>
          }
        />
      ) : (
        <>
          <Card className="rise-in p-4 md:p-5">
            <div className="grid gap-4 sm:grid-cols-3">
              {stats.map((stat, index) => {
                const Icon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className={
                      index > 0
                        ? 'border-t border-line/70 pt-4 sm:border-s sm:border-t-0 sm:ps-5 sm:pt-0'
                        : ''
                    }
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs text-muted">{stat.label}</p>
                        <p className="mt-1 text-2xl font-extrabold leading-none text-ink">
                          {stat.value}
                        </p>
                      </div>
                      <span
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${stat.className}`}
                      >
                        <Icon size={19} aria-hidden="true" />
                      </span>
                    </div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-page">
                      <div
                        className={`h-full rounded-full ${stat.barClass}`}
                        style={{ width: `${stat.percent}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <div className="-mx-4 overflow-x-auto px-4 pb-1">
            <div
              className="inline-flex w-max items-center gap-1 rounded-2xl border border-line/80 bg-surface p-1.5 shadow-sm"
              role="group"
              aria-label="فیلتر پرونده‌ها"
            >
              {filters.map((item) => {
                const count = cases.filter((entry) =>
                  matchesFilter(entry.status, item.key),
                ).length;
                const isActive = filter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setFilter(item.key)}
                    aria-pressed={isActive}
                    className={`inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-sm font-medium transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                      isActive
                        ? 'bg-brand text-white shadow-glow'
                        : 'text-muted hover:bg-page hover:text-ink'
                    }`}
                  >
                    {item.label}
                    <span
                      className={`rounded-full px-1.5 text-[11px] ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-page text-muted'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {visibleCases.length === 0 ? (
            <EmptyState
              title="پرونده‌ای در این وضعیت وجود ندارد"
              description="برای مشاهده همه پرونده‌ها فیلتر را تغییر دهید."
              action={
                <Button variant="secondary" onClick={() => setFilter('all')}>
                  نمایش همه پرونده‌ها
                </Button>
              }
            />
          ) : (
            <div className="grid gap-3">
              {visibleCases.map((item, index) => {
                const status =
                  caseStatusMeta[item.status] ?? caseStatusMeta.ai_handling;
                const itemType =
                  itemTypeMeta[item.item_type] ?? itemTypeMeta.other;
                const ItemIcon = itemType.icon;
                return (
                  <Link
                    key={item.id}
                    to={`/cases/${item.id}`}
                    className="rise-in group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    style={{ animationDelay: `${index * 60}ms` }}
                  >
                    <Card className="relative overflow-hidden p-4 transition-[border-color,box-shadow,transform] duration-300 group-hover:-translate-y-0.5 group-hover:border-brand/25 group-hover:shadow-card-hover md:p-5">
                      <span
                        className={`absolute inset-y-0 right-0 w-1 ${status.accentClass}`}
                        aria-hidden="true"
                      />
                      <div className="flex items-center gap-3.5">
                        <span className="hidden h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-soft to-surface text-brand ring-1 ring-inset ring-brand/10 transition-transform duration-300 group-hover:scale-105 sm:grid">
                          <ItemIcon size={21} aria-hidden="true" />
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="text-[15px] font-bold leading-6 text-ink">
                                {item.title}
                              </h2>
                              <Badge tone={status.tone}>{status.label}</Badge>
                            </div>
                            <TrackingCode code={item.tracking_code} />
                          </div>

                          <p className="mt-2 line-clamp-1 text-sm leading-6 text-muted">
                            {item.description}
                          </p>

                          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs leading-5 text-muted">
                            <span className="inline-flex items-center gap-1.5">
                              {item.assigned_operator ? (
                                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-[11px] font-bold text-white">
                                  {item.assigned_operator.username.charAt(0)}
                                </span>
                              ) : (
                                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-page text-muted ring-1 ring-inset ring-line">
                                  <UserRound size={13} aria-hidden="true" />
                                </span>
                              )}
                              {item.assigned_operator
                                ? `اپراتور: ${item.assigned_operator.username}`
                                : 'در انتظار تخصیص اپراتور'}
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-page text-muted">
                                <Clock3 size={13} aria-hidden="true" />
                              </span>
                              آخرین به‌روزرسانی:{' '}
                              {formatDateTime(item.updated_at)}
                            </span>
                          </div>
                        </div>

                        <ChevronLeft
                          size={20}
                          className="shrink-0 self-center text-muted transition-transform duration-200 group-hover:-translate-x-1 group-hover:text-brand"
                          aria-hidden="true"
                        />
                      </div>
                    </Card>
                  </Link>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
