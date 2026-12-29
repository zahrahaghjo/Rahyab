import {
  AlertCircle,
  BusFront,
  CalendarClock,
  Check,
  ChevronDown,
  Lightbulb,
  UserRound,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { useCreateCaseMutation } from '../api/casesApi';
import { useGetTripsQuery } from '../api/tripsApi';
import { BackLink } from '../components/common/BackLink';
import { Button } from '../components/common/Button';
import { buttonClassName } from '../components/common/buttonStyles';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { PageHeader } from '../components/common/PageHeader';
import { itemTypes } from '../features/cases';
import type { ItemType } from '../features/cases';
import { formatDateTime } from '../utils/formatDate';

function getCreateCaseErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const { status, data } = error as { status?: unknown; data?: unknown };
    let code: string | undefined;

    if (typeof data === 'object' && data !== null && 'error' in data) {
      const apiError = (data as { error?: unknown }).error;
      if (
        typeof apiError === 'object' &&
        apiError !== null &&
        'code' in apiError
      ) {
        const value = (apiError as { code?: unknown }).code;
        if (typeof value === 'string') code = value;
      }
    }

    if (code === 'TRIP_NOT_FOUND' || status === 404) {
      return 'سفر انتخاب‌شده یافت نشد یا به حساب شما تعلق ندارد.';
    }
    if (code === 'CLIENT_MESSAGE_ID_CONFLICT' || status === 409) {
      return 'این درخواست قبلاً با اطلاعات متفاوت ثبت شده است. لطفاً دوباره تلاش کنید.';
    }
    if (status === 'FETCH_ERROR' || status === 'TIMEOUT_ERROR') {
      return 'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کرده و دوباره تلاش کنید.';
    }
    if (status === 422) {
      return 'اطلاعات واردشده معتبر نیست. لطفاً فیلدها را بررسی کنید.';
    }
    if (typeof status === 'number' && status >= 500) {
      return 'ثبت پرونده روی سرور انجام نشد. لطفاً دوباره تلاش کنید.';
    }
  }
  return 'ثبت پرونده انجام نشد. دوباره تلاش کنید.';
}

export function NewCasePage() {
  const { tripId } = useParams();
  const navigate = useNavigate();
  const {
    data: tripsData,
    isLoading: tripsLoading,
    isError: tripsError,
    refetch,
  } = useGetTripsQuery({ page: 1, page_size: 100 });
  const [createCase, { isLoading: isCreating }] = useCreateCaseMutation();
  const trip = tripsData?.items.find((item) => item.id === tripId);
  const [itemType, setItemType] = useState<ItemType>('bag');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const requestKeyRef = useRef<{ fingerprint: string; id: string } | null>(
    null,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trip || isCreating) return;
    if (!description.trim()) {
      setError('لطفاً توضیحات شیء گم‌شده را وارد کنید.');
      return;
    }
    setError(null);

    const trimmedDescription = description.trim();
    const fingerprint = `${trip.id}\n${itemType}\n${trimmedDescription}`;
    if (requestKeyRef.current?.fingerprint !== fingerprint) {
      requestKeyRef.current = {
        fingerprint,
        id: crypto.randomUUID(),
      };
    }

    try {
      const createdCase = await createCase({
        trip_id: trip.id,
        item_type: itemType,
        description: trimmedDescription,
        client_message_id: requestKeyRef.current.id,
      }).unwrap();
      navigate(`/cases/${createdCase.id}`, { replace: true });
    } catch (submitError) {
      setError(getCreateCaseErrorMessage(submitError));
    }
  }

  if (tripsLoading) {
    return (
      <section className="space-y-6">
        <BackLink to="/trips">بازگشت به سفرها</BackLink>
        <LoadingState label="در حال بارگذاری سفرها..." />
      </section>
    );
  }

  if (tripsError) {
    return (
      <section className="space-y-6">
        <BackLink to="/trips">بازگشت به سفرها</BackLink>
        <ErrorState
          title="بارگذاری سفرها ناموفق بود"
          message="دریافت فهرست سفرها با خطا مواجه شد."
          action={
            <Button variant="secondary" onClick={() => void refetch()}>
              تلاش دوباره
            </Button>
          }
        />
      </section>
    );
  }

  if (!trip) {
    return (
      <EmptyState
        title="سفر مورد نظر یافت نشد"
        description="برای ثبت پرونده، ابتدا یک سفر را از فهرست سفرها انتخاب کنید."
        action={
          <Link to="/trips" className={buttonClassName('primary')}>
            بازگشت به سفرهای من
          </Link>
        }
      />
    );
  }

  return (
    <section className="space-y-6">
      <div className="rise-in">
        <BackLink to="/trips">بازگشت به سفرها</BackLink>
        <PageHeader
          eyebrow="ثبت پرونده"
          title="ثبت پرونده جدید"
          description="مشخصات شیء گم‌شده را دقیق وارد کنید تا بررسی و پیدا کردن آن سریع‌تر انجام شود."
        />

        <ol
          className="mt-5 flex flex-wrap items-center gap-2 text-xs font-medium"
          aria-label="مراحل ثبت پرونده"
        >
          <li className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-emerald-700">
            <Check size={14} aria-hidden="true" />
            انتخاب سفر
          </li>
          <li aria-hidden="true" className="h-px w-6 bg-line" />
          <li className="rounded-full bg-brand px-3 py-1.5 text-white">
            ۲ · ثبت اطلاعات
          </li>
        </ol>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card className="rise-in rise-delay-1 p-5 md:p-7">
          <form onSubmit={handleSubmit} className="space-y-6" noValidate>
            <div>
              <label
                htmlFor="item_type"
                className="mb-2 block text-sm font-semibold text-ink"
              >
                نوع شیء
              </label>
              <div className="relative">
                <select
                  id="item_type"
                  value={itemType}
                  disabled={isCreating}
                  onChange={(event) =>
                    setItemType(event.target.value as ItemType)
                  }
                  className="min-h-12 w-full cursor-pointer appearance-none rounded-xl border border-line bg-surface px-4 py-3 pl-10 text-sm text-ink transition-colors hover:border-brand/40 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {itemTypes.map((type) => (
                    <option key={type.value} value={type.value}>
                      {type.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={18}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label
                  htmlFor="description"
                  className="block text-sm font-semibold text-ink"
                >
                  توضیحات <span className="text-red-600">*</span>
                </label>
                <span className="text-[11px] text-muted">
                  {description.length} از ۶۰۰ کاراکتر
                </span>
              </div>
              <textarea
                id="description"
                rows={5}
                maxLength={600}
                value={description}
                disabled={isCreating}
                onChange={(event) => {
                  setDescription(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="مثلاً: کیف چرمی قهوه‌ای با بند بلند روی صندلی شماره ۸ جا گذاشته شده است..."
                aria-invalid={error ? true : undefined}
                aria-describedby={
                  error ? 'description-error' : 'description-hint'
                }
                className={`w-full resize-y rounded-xl border bg-surface px-4 py-3 text-sm leading-7 text-ink transition-colors placeholder:text-muted/60 focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-60 ${
                  error
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
                    : 'border-line hover:border-brand/40 focus:border-brand focus:ring-brand/10'
                }`}
              />
              {error ? (
                <p
                  id="description-error"
                  role="alert"
                  className="mt-2 inline-flex items-center gap-1.5 text-xs text-red-600"
                >
                  <AlertCircle size={14} aria-hidden="true" />
                  {error}
                </p>
              ) : (
                <p id="description-hint" className="mt-2 text-xs text-muted">
                  رنگ، جنس، برچسب یا نشانه خاص و محل دقیق جاگذاشتن را ذکر کنید.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/80 pt-5">
              <p className="text-xs leading-6 text-muted">
                پس از ثبت، کد رهگیری یکتا برای این پرونده صادر می‌شود.
              </p>
              <Button
                type="submit"
                className="w-full sm:w-auto"
                disabled={isCreating}
              >
                {isCreating ? 'در حال ثبت...' : 'ثبت پرونده'}
              </Button>
            </div>
          </form>
        </Card>

        <aside className="space-y-4">
          <Card className="rise-in rise-delay-2 overflow-hidden p-0">
            <div className="border-b border-line/80 bg-brand-tint px-5 py-4">
              <h2 className="text-sm font-bold text-ink">سفر انتخاب‌شده</h2>
              <p className="mt-1 text-xs text-muted">
                اطلاعات سفر به پرونده پیوست می‌شود.
              </p>
            </div>
            <dl className="space-y-4 p-5 text-sm">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                  <BusFront size={19} aria-hidden="true" />
                </span>
                <div>
                  <dt className="text-xs text-muted">خودرو</dt>
                  <dd className="font-semibold text-ink">
                    {trip.vehicle.model}
                  </dd>
                  <dd
                    dir="ltr"
                    className="inline-block text-[11px] tracking-wide text-muted"
                  >
                    {trip.vehicle.plate_number}
                  </dd>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-page text-brand">
                  <UserRound size={18} aria-hidden="true" />
                </span>
                <div>
                  <dt className="text-xs text-muted">راننده</dt>
                  <dd className="font-medium text-ink">
                    {trip.driver_name ?? 'ثبت نشده'}
                  </dd>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-page text-brand">
                  <CalendarClock size={18} aria-hidden="true" />
                </span>
                <div>
                  <dt className="text-xs text-muted">زمان حرکت</dt>
                  <dd className="font-medium text-ink">
                    {formatDateTime(trip.started_at)}
                  </dd>
                </div>
              </div>
            </dl>
          </Card>

          <div className="rise-in rise-delay-3 flex gap-3 rounded-2xl border border-amber-200/70 bg-amber-50/70 p-4 text-xs leading-6 text-amber-900">
            <Lightbulb
              size={18}
              className="mt-0.5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <p>
              توضیحات دقیق‌تر شانس پیدا شدن شیء را بیشتر می‌کند. اگر عکس یا
              مدرکی دارید، بعداً در گفت‌وگوی پرونده مطرح کنید.
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}
