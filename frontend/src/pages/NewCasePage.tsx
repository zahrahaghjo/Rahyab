import {
  AlertCircle,
  BusFront,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Lightbulb,
  UserRound,
} from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';

import { BackLink } from '../components/common/BackLink';
import { Button } from '../components/common/Button';
import { buttonClassName } from '../components/common/buttonStyles';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { PageHeader } from '../components/common/PageHeader';
import { createMockCase, itemCategories } from '../features/cases';
import type { CaseSummary, ItemCategory } from '../features/cases';
import { addMockCaseMessage, createPassengerMessage } from '../features/chat';
import { getMockTrip } from '../features/trips';
import { formatDateTime } from '../utils/formatDate';

type CopyStatus = 'idle' | 'copied' | 'failed';

export function NewCasePage() {
  const { tripId } = useParams();
  const trip = getMockTrip(tripId);
  const [itemCategory, setItemCategory] = useState<ItemCategory>('bag');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [createdCase, setCreatedCase] = useState<CaseSummary | null>(null);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');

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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trip) return;
    if (!description.trim()) {
      setError('لطفاً توضیحات شیء گم‌شده را وارد کنید.');
      return;
    }
    setError(null);

    const trimmedDescription = description.trim();
    const newCase = createMockCase({
      trip_id: trip.id,
      item_category: itemCategory,
      description: trimmedDescription,
    });
    addMockCaseMessage(
      newCase.id,
      createPassengerMessage(newCase.id, trimmedDescription),
    );
    setCreatedCase(newCase);
    setCopyStatus('idle');
  }

  async function handleCopy() {
    if (!createdCase) return;
    try {
      await navigator.clipboard.writeText(createdCase.tracking_code);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  }

  if (createdCase) {
    return (
      <div className="mx-auto max-w-lg py-4">
        <Card className="pop-in relative overflow-hidden p-7 text-center md:p-10">
          <div
            className="soft-pulse pointer-events-none absolute -top-20 left-1/2 h-40 w-40 -translate-x-1/2 rounded-full bg-brand/10 blur-2xl"
            aria-hidden="true"
          />
          <div className="relative">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-emerald-50 text-emerald-600 ring-8 ring-emerald-50/50">
              <CheckCircle2 size={34} aria-hidden="true" />
            </span>
            <h1 className="mt-5 text-xl font-extrabold text-ink md:text-2xl">
              پرونده شما با موفقیت ثبت شد
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-7 text-muted">
              کد رهگیری را برای پیگیری نگه دارید. وضعیت پرونده از بخش پرونده‌های
              من قابل مشاهده است.
            </p>

            <div
              dir="ltr"
              className="mx-auto mt-6 flex max-w-xs items-center justify-between gap-3 rounded-2xl border border-dashed border-brand/40 bg-brand-tint px-4 py-3"
            >
              <span className="font-mono text-xl font-bold tracking-[0.18em] text-brand">
                {createdCase.tracking_code}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                aria-label="کپی کد رهگیری"
                className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl bg-surface text-brand shadow-sm transition-colors hover:bg-brand hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {copyStatus === 'copied' ? (
                  <Check size={18} aria-hidden="true" />
                ) : (
                  <Copy size={17} aria-hidden="true" />
                )}
              </button>
            </div>
            <p
              role="status"
              className={`mt-2 min-h-5 text-xs ${
                copyStatus === 'failed' ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {copyStatus === 'copied'
                ? 'کد رهگیری کپی شد.'
                : copyStatus === 'failed'
                  ? 'کپی کد رهگیری انجام نشد؛ لطفاً به‌صورت دستی کپی کنید.'
                  : ''}
            </p>

            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <Link
                to={`/cases/${createdCase.id}`}
                className={buttonClassName('primary')}
              >
                مشاهده پرونده
              </Link>
              <Link to="/cases" className={buttonClassName('secondary')}>
                همه پرونده‌ها
              </Link>
            </div>
            <button
              type="button"
              onClick={() => {
                setCreatedCase(null);
                setCopyStatus('idle');
                setDescription('');
                setItemCategory('bag');
              }}
              className="mt-4 cursor-pointer rounded-lg px-2 py-1 text-xs font-medium text-brand transition-colors hover:text-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              ثبت پرونده دیگر
            </button>
          </div>
        </Card>
      </div>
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
                htmlFor="item_category"
                className="mb-2 block text-sm font-semibold text-ink"
              >
                نوع شیء
              </label>
              <div className="relative">
                <select
                  id="item_category"
                  value={itemCategory}
                  onChange={(event) =>
                    setItemCategory(event.target.value as ItemCategory)
                  }
                  className="min-h-12 w-full cursor-pointer appearance-none rounded-xl border border-line bg-surface px-4 py-3 pl-10 text-sm text-ink transition-colors hover:border-brand/40 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
                >
                  {itemCategories.map((category) => (
                    <option key={category.value} value={category.value}>
                      {category.label}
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
                onChange={(event) => {
                  setDescription(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="مثلاً: کیف چرمی قهوه‌ای با بند بلند روی صندلی شماره ۸ جا گذاشته شده است..."
                aria-invalid={error ? true : undefined}
                aria-describedby={
                  error ? 'description-error' : 'description-hint'
                }
                className={`w-full resize-y rounded-xl border bg-surface px-4 py-3 text-sm leading-7 text-ink transition-colors placeholder:text-muted/60 focus:outline-none focus:ring-4 ${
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
              <Button type="submit" className="w-full sm:w-auto">
                ثبت پرونده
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
