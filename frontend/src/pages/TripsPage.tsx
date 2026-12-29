import {
  ArrowLeft,
  BusFront,
  CalendarClock,
  Clock3,
  History,
  Package,
  Plus,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import { useGetTripsQuery } from '../api/tripsApi';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { buttonClassName } from '../components/common/buttonStyles';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { TripsEmptyIllustration } from '../features/trips';
import { formatDateTime } from '../utils/formatDate';

export function TripsPage() {
  const { data, isLoading, isError, refetch } = useGetTripsQuery({
    page: 1,
    page_size: 100,
  });
  const trips = data?.items ?? [];
  const total = data?.total ?? trips.length;
  const completedCount = trips.filter((trip) => trip.ended_at).length;

  return (
    <section className="space-y-7">
      <div className="rise-in relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-deep via-brand to-brand-darker p-6 text-white shadow-glow md:p-8 lg:p-10">
        <div
          className="banner-grid pointer-events-none absolute inset-0"
          aria-hidden="true"
        />
        <div
          className="soft-pulse pointer-events-none absolute -left-20 -top-24 h-64 w-64 rounded-full bg-teal-300/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-28 -right-10 h-64 w-64 rounded-full bg-amber-300/15 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute left-1/3 top-0 h-px w-2/3 bg-gradient-to-l from-transparent via-white/25 to-transparent"
          aria-hidden="true"
        />

        <div className="relative grid items-center gap-8 lg:grid-cols-[1fr_auto]">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white/90 backdrop-blur-sm">
              <Sparkles size={14} aria-hidden="true" />
              پرتال مسافر
            </p>
            <h1 className="mt-4 text-3xl font-extrabold tracking-tight md:text-4xl">
              سفرهای من
            </h1>
            <p className="mt-3 max-w-lg text-sm leading-7 text-white/85">
              سفر مورد نظر را انتخاب کنید و در صورت جا گذاشتن وسیله، پرونده
              پیگیری را در چند مرحله ساده ثبت کنید.
            </p>

            <div className="mt-6 flex flex-wrap gap-3 text-xs">
              <div className="inline-flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/10 px-3.5 py-2.5 backdrop-blur-sm">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-white/15 text-white">
                  <BusFront size={16} aria-hidden="true" />
                </span>
                <div className="text-right">
                  <p className="text-base font-extrabold leading-none">
                    {total}
                  </p>
                  <p className="mt-1 text-[11px] text-white/80">سفر ثبت‌شده</p>
                </div>
              </div>
              <div className="inline-flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/10 px-3.5 py-2.5 backdrop-blur-sm">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-white/15 text-white">
                  <CalendarClock size={16} aria-hidden="true" />
                </span>
                <div className="text-right">
                  <p className="text-base font-extrabold leading-none">
                    {completedCount}
                  </p>
                  <p className="mt-1 text-[11px] text-white/80">
                    سفر پایان‌یافته
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div
            className="relative hidden h-48 w-72 items-center justify-center sm:flex"
            aria-hidden="true"
          >
            <div className="absolute h-44 w-44 rounded-full border border-white/10" />
            <div className="absolute h-60 w-60 rounded-full border border-dashed border-white/10" />
            <div className="float-card relative w-64 rounded-2xl border border-white/20 bg-white/10 p-4 shadow-2xl backdrop-blur-md">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-white/90">مسیر پیگیری</span>
                <span className="rounded-full bg-emerald-300/20 px-2 py-0.5 text-[10px] font-medium text-emerald-100">
                  فعال
                </span>
              </div>

              <div className="mt-4 flex items-center gap-2.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-brand shadow-lg">
                  <BusFront size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" />
                    <span className="h-px flex-1 border-t border-dashed border-white/35" />
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/15 text-white">
                      <Package size={13} />
                    </span>
                    <span className="h-px flex-1 border-t border-dashed border-white/35" />
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-300" />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10px] text-white/80">
                    <span>سفر</span>
                    <span>ثبت پرونده</span>
                    <span>تحویل</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-1.5 rounded-xl bg-black/15 px-3 py-2 text-[11px] text-white/85">
                <ShieldCheck size={14} className="shrink-0" />
                پیگیری امن و لحظه‌ای تا تحویل شیء
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand ring-1 ring-inset ring-brand/10">
          <History size={19} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-lg font-bold text-ink">سفرهای اخیر</h2>
          <p className="mt-0.5 text-sm text-muted">
            برای ثبت پرونده جدید، یکی از سفرهای زیر را انتخاب کنید.
          </p>
        </div>
      </div>

      {isLoading ? (
        <Card className="p-4">
          <LoadingState label="در حال بارگذاری سفرها..." />
        </Card>
      ) : isError ? (
        <ErrorState
          title="بارگذاری سفرها ناموفق بود"
          message="دریافت فهرست سفرها با خطا مواجه شد."
          action={
            <Button variant="secondary" onClick={() => void refetch()}>
              تلاش دوباره
            </Button>
          }
        />
      ) : !trips.length ? (
        <EmptyState
          illustration={<TripsEmptyIllustration className="w-full" />}
          title="سفری برای نمایش وجود ندارد"
          description="پس از ثبت سفر توسط سامانه، سفرهای شما در این بخش نمایش داده می‌شود."
          action={
            <Button variant="secondary" onClick={() => void refetch()}>
              به‌روزرسانی فهرست
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3">
          {trips.map((trip, index) => {
            const isActive = trip.ended_at === null;
            return (
              <Card
                key={trip.id}
                style={{ animationDelay: `${index * 60}ms` }}
                className="rise-in group relative overflow-hidden p-4 transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:border-brand/25 hover:shadow-card-hover md:p-5"
              >
                <span
                  className={`absolute inset-y-0 right-0 w-1 ${
                    isActive ? 'bg-sky-400' : 'bg-brand/25'
                  }`}
                  aria-hidden="true"
                />

                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="flex min-w-0 flex-1 items-center gap-3.5">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-soft to-surface text-brand ring-1 ring-inset ring-brand/10 transition-transform duration-300 group-hover:scale-105">
                      <BusFront size={22} aria-hidden="true" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[15px] font-bold leading-6 text-ink">
                          {trip.vehicle.model}
                        </h3>
                        <span
                          dir="ltr"
                          className="inline-flex items-center rounded-full bg-page px-2.5 py-1 text-xs font-medium leading-none text-muted ring-1 ring-inset ring-line"
                        >
                          {trip.vehicle.plate_number}
                        </span>
                        <Badge tone={isActive ? 'info' : 'neutral'}>
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isActive
                                ? 'animate-pulse bg-sky-500'
                                : 'bg-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          {isActive ? 'در حال سفر' : 'پایان یافته'}
                        </Badge>
                      </div>

                      <dl className="mt-2.5 flex flex-wrap items-center gap-2 text-xs leading-5 text-muted">
                        <div className="inline-flex items-center gap-1 rounded-lg bg-page/80 px-2.5 py-1.5">
                          <UserRound
                            size={14}
                            className="shrink-0 text-brand/70"
                            aria-hidden="true"
                          />
                          <dt className="sr-only">راننده</dt>
                          <dd>{trip.driver_name ?? 'ثبت نشده'}</dd>
                        </div>
                        <div className="inline-flex items-center gap-1 rounded-lg bg-page/80 px-2.5 py-1.5">
                          <Clock3
                            size={14}
                            className="shrink-0 text-brand/70"
                            aria-hidden="true"
                          />
                          <dt className="sr-only">شروع سفر</dt>
                          <dd>{formatDateTime(trip.started_at)}</dd>
                        </div>
                        <div className="inline-flex items-center gap-1 rounded-lg bg-page/80 px-2.5 py-1.5">
                          <ArrowLeft
                            size={14}
                            className="shrink-0 text-brand/70"
                            aria-hidden="true"
                          />
                          <dt className="sr-only">پایان سفر</dt>
                          <dd>
                            {trip.ended_at
                              ? formatDateTime(trip.ended_at)
                              : 'هنوز پایان نیافته'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>

                  <Link
                    to={`/trips/${trip.id}/cases/new`}
                    aria-label={`ثبت پرونده جدید برای سفر ${trip.vehicle.model}`}
                    className={buttonClassName(
                      'primary',
                      'w-full shrink-0 sm:w-auto',
                    )}
                  >
                    <Plus aria-hidden="true" />
                    ثبت پرونده جدید
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
