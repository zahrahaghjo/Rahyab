import {
  CalendarClock,
  Headset,
  LoaderCircle,
  Package,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { getApiErrorMessage } from '../api/apiError';
import { useEscalateCaseMutation, useGetCaseByIdQuery } from '../api/casesApi';
import { BackLink } from '../components/common/BackLink';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { buttonClassName } from '../components/common/buttonStyles';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { PageHeader } from '../components/common/PageHeader';
import { TrackingCode, caseStatusMeta } from '../features/cases';
import { ChatThread } from '../features/chat';
import { formatDateTime } from '../utils/formatDate';

export function CaseDetailPage() {
  const { state } = useLocation();
  const { caseId } = useParams();
  const {
    currentData: caseItem,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useGetCaseByIdQuery(caseId ?? '', { skip: !caseId });
  const [escalateCase, escalateState] = useEscalateCaseMutation();
  const escalateKey = useRef<string | null>(null);
  const [escalateError, setEscalateError] = useState('');
  const [escalateNotice, setEscalateNotice] = useState('');

  async function handleEscalate() {
    if (!caseId) return;
    setEscalateError('');
    setEscalateNotice('');
    escalateKey.current ??= crypto.randomUUID();
    try {
      await escalateCase({
        caseId,
        idempotency_key: escalateKey.current,
      }).unwrap();
      escalateKey.current = null;
      setEscalateNotice('پرونده به کارشناس پشتیبانی ارجاع شد.');
    } catch (caught) {
      setEscalateError(getApiErrorMessage(caught));
    }
  }

  if (!caseId) {
    return (
      <EmptyState
        title="پرونده مورد نظر یافت نشد"
        description="ممکن است نشانی پرونده نادرست باشد یا پرونده حذف شده باشد."
        action={
          <Link to="/cases" className={buttonClassName('primary')}>
            بازگشت به پرونده‌های من
          </Link>
        }
      />
    );
  }

  if (isLoading) {
    return (
      <section className="space-y-6">
        <BackLink to="/cases">بازگشت به پرونده‌ها</BackLink>
        <LoadingState label="در حال بارگذاری پرونده..." />
      </section>
    );
  }

  if (isError) {
    const status =
      typeof error === 'object' && error !== null && 'status' in error
        ? (error as { status?: unknown }).status
        : undefined;
    if (status === 404 || status === 422) {
      return (
        <EmptyState
          title="پرونده مورد نظر یافت نشد"
          description="ممکن است نشانی پرونده نادرست باشد یا پرونده حذف شده باشد."
          action={
            <Link to="/cases" className={buttonClassName('primary')}>
              بازگشت به پرونده‌های من
            </Link>
          }
        />
      );
    }
    return (
      <section className="space-y-6">
        <BackLink to="/cases">بازگشت به پرونده‌ها</BackLink>
        <ErrorState
          title="بارگذاری پرونده ناموفق بود"
          message="دریافت اطلاعات پرونده با خطا مواجه شد."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      </section>
    );
  }

  if (!caseItem) {
    return (
      <EmptyState
        title="پرونده مورد نظر یافت نشد"
        description="ممکن است نشانی پرونده نادرست باشد یا پرونده حذف شده باشد."
        action={
          <Link to="/cases" className={buttonClassName('primary')}>
            بازگشت به پرونده‌های من
          </Link>
        }
      />
    );
  }

  const status = caseStatusMeta[caseItem.status] ?? caseStatusMeta.ai_handling;

  return (
    <section className="space-y-6">
      <div className="rise-in">
        <BackLink to="/cases">بازگشت به پرونده‌ها</BackLink>
        <PageHeader
          eyebrow="پیگیری پرونده"
          title="جزئیات پرونده"
          description="وضعیت پرونده، اپراتور مسئول و گفت‌وگوی پیگیری را در این بخش ببینید."
          actions={
            <TrackingCode
              code={caseItem.tracking_code}
              label="کد رهگیری"
              className="px-3 py-2"
            />
          }
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[300px_1fr] lg:items-start">
        <aside className="space-y-4">
          <Card className="rise-in rise-delay-1 overflow-hidden p-0">
            <div className="flex items-center gap-3 border-b border-line/80 bg-brand-tint p-5">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-surface text-brand shadow-card">
                <Package size={21} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs text-muted">شیء گم‌شده</p>
                <h2 className="truncate font-bold text-ink">
                  {caseItem.title}
                </h2>
              </div>
            </div>

            <dl className="divide-y divide-line/70 px-5 text-sm">
              <div className="py-4">
                <dt className="mb-2 text-xs text-muted">وضعیت پرونده</dt>
                <dd>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </dd>
              </div>
              <div className="py-4">
                <dt className="mb-2 text-xs text-muted">اپراتور مسئول</dt>
                <dd className="flex items-center gap-2.5">
                  <span
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                      caseItem.assigned_operator
                        ? 'bg-brand text-white'
                        : 'bg-page text-muted'
                    }`}
                  >
                    {caseItem.assigned_operator ? (
                      <ShieldCheck size={15} aria-hidden="true" />
                    ) : (
                      <Headset size={15} aria-hidden="true" />
                    )}
                  </span>
                  <div>
                    <p className="font-medium text-ink">
                      {caseItem.assigned_operator
                        ? caseItem.assigned_operator.username
                        : 'در انتظار تخصیص'}
                    </p>
                    <p className="text-[11px] text-muted">
                      {caseItem.assigned_operator
                        ? 'پاسخ‌گوی پرونده شما'
                        : 'به‌زودی اپراتور مشخص می‌شود'}
                    </p>
                  </div>
                </dd>
              </div>
              <div className="py-4">
                <dt className="sr-only">زمان ثبت پرونده</dt>
                <dd className="flex items-center gap-2 text-xs text-muted">
                  <CalendarClock size={15} aria-hidden="true" />
                  ثبت شده در {formatDateTime(caseItem.created_at)}
                </dd>
              </div>
            </dl>
          </Card>

          <Card className="rise-in rise-delay-3 p-5">
            <h2 className="text-sm font-bold text-ink">توضیحات اولیه</h2>
            <p className="mt-2 text-sm leading-7 text-muted">
              {caseItem.description}
            </p>
          </Card>

          {caseItem.status === 'ai_handling' && (
            <Card className="rise-in rise-delay-3 p-5">
              <h2 className="text-sm font-bold text-ink">
                نیاز به کارشناس دارید؟
              </h2>
              <p className="mt-2 text-xs leading-6 text-muted">
                اگر پاسخ دستیار کافی نبود، پرونده را به کارشناس پشتیبانی ارجاع
                دهید.
              </p>
              <Button
                variant="secondary"
                className="mt-3 w-full"
                onClick={() => void handleEscalate()}
                disabled={escalateState.isLoading}
              >
                {escalateState.isLoading ? (
                  <LoaderCircle
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <Headset aria-hidden="true" />
                )}
                <span className="mr-2">ارجاع به کارشناس پشتیبانی</span>
              </Button>
            </Card>
          )}

          {escalateNotice && (
            <p
              role="status"
              className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900"
            >
              {escalateNotice}
            </p>
          )}
          {escalateError && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 p-3 text-xs text-red-700"
            >
              {escalateError}
            </p>
          )}
        </aside>

        <Card className="rise-in rise-delay-2 flex min-h-[480px] flex-col overflow-hidden p-0">
          <div className="flex items-center justify-between gap-3 border-b border-line/80 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
                <Headset size={18} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-ink">گفت‌وگوی پیگیری</h2>
                <p className="flex items-center gap-1 text-[11px] text-muted">
                  <UserRound size={12} aria-hidden="true" />
                  گفت‌وگو با اپراتور و دستیار هوشمند
                </p>
              </div>
            </div>
          </div>

          <ChatThread
            supportChat={
              caseItem.status === 'waiting_agent' ||
              caseItem.status === 'in_progress'
            }
            closed={caseItem.status === 'closed'}
            key={caseItem.id}
            caseId={caseItem.id}
            initialClientId={
              caseItem.status === 'ai_handling'
                ? state?.initialClientId
                : undefined
            }
          />
        </Card>
      </div>
    </section>
  );
}
