import { Check, LoaderCircle, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';

import {
  useCreateSummaryMutation,
  useGetSummaryQuery,
  usePatchSummaryMutation,
  useRegenerateSummaryMutation,
  useReviewSummaryMutation,
} from '../../api/summariesApi';
import { getApiErrorCode, getApiErrorMessage } from '../../api/apiError';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { LoadingState } from '../../components/common/LoadingState';
import { useAuth } from '../auth';

interface SupportSummaryPanelProps {
  caseId: string;
  enabled: boolean;
}

interface StoredDraft {
  baseVersion: number;
  item_specifications: string;
  missing_information: string;
  suggested_question: string;
}

const statusLabels = {
  draft: 'پیش‌نویس',
  approved: 'تأییدشده',
  rejected: 'ردشده',
  stale: 'قدیمی',
} as const;

const statusTones = {
  draft: 'info',
  approved: 'success',
  rejected: 'danger',
  stale: 'warning',
} as const;

function draftKey(userId: string | undefined, caseId: string) {
  return `rahyab:summary:${userId ?? 'anonymous'}:${caseId}`;
}

function readStoredDraft(key: string): StoredDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraft;
    if (typeof parsed.baseVersion !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredDraft(key: string, draft: StoredDraft | null) {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
  } catch {
    // Keep the in-memory draft when storage is unavailable.
  }
}

export function SupportSummaryPanel({
  caseId,
  enabled,
}: SupportSummaryPanelProps) {
  const { user } = useAuth();
  const key = draftKey(user?.id, caseId);
  const summaryQuery = useGetSummaryQuery(caseId, {
    skip: !enabled,
    pollingInterval: enabled ? 1500 : 0,
  });
  const [createSummary, createState] = useCreateSummaryMutation();
  const [regenerateSummary, regenerateState] = useRegenerateSummaryMutation();
  const [patchSummary, patchState] = usePatchSummaryMutation();
  const [reviewSummary, reviewState] = useReviewSummaryMutation();

  const [storedDraft, setStoredDraft] = useState<{
    key: string;
    draft: StoredDraft | null;
  }>(() => ({ key, draft: readStoredDraft(key) }));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const summary = summaryQuery.data;
  const summaryError = summaryQuery.error;
  const displayStatus = summary?.is_stale ? 'stale' : summary?.status;
  const missing = getApiErrorCode(summaryError) === 'SUMMARY_NOT_FOUND';
  // Polling refetches set status back to pending while keeping the last error,
  // so only treat the very first request as a full-panel loading state.
  const initialLoading = summaryQuery.isLoading && !summaryError && !summary;
  const draft =
    storedDraft.key === key ? storedDraft.draft : readStoredDraft(key);
  const dirty = draft !== null;
  const fields = draft
    ? {
        item_specifications: draft.item_specifications,
        missing_information: draft.missing_information,
        suggested_question: draft.suggested_question,
      }
    : {
        item_specifications: summary?.item_specifications ?? '',
        missing_information: summary?.missing_information ?? '',
        suggested_question: summary?.suggested_question ?? '',
      };

  function setDraft(nextDraft: StoredDraft | null) {
    writeStoredDraft(key, nextDraft);
    setStoredDraft({ key, draft: nextDraft });
  }

  function updateField(field: keyof typeof fields, value: string) {
    const nextFields = { ...fields, [field]: value };
    setDraft({ baseVersion: summary?.version ?? 0, ...nextFields });
  }

  function clearDraft() {
    setDraft(null);
  }

  function adoptSummary() {
    clearDraft();
  }

  async function handleCreate() {
    setError('');
    setNotice('');
    try {
      await createSummary({ caseId }).unwrap();
      adoptSummary();
      setNotice('خلاصه پیش‌نویس ساخته شد.');
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  async function handleRegenerate() {
    if (!summary) return;
    setError('');
    setNotice('');
    try {
      await regenerateSummary({
        caseId,
        expected_version: summary.version,
      }).unwrap();
      adoptSummary();
      setNotice('نسخه تازه خلاصه ساخته شد.');
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  async function handleSave() {
    if (!summary) return;
    const expected_version = draft?.baseVersion ?? summary.version;
    const changed: Record<string, string> = {};
    for (const field of [
      'item_specifications',
      'missing_information',
      'suggested_question',
    ] as const) {
      if (fields[field] !== summary[field]) changed[field] = fields[field];
    }
    if (!Object.keys(changed).length) {
      clearDraft();
      setNotice('تغییری ثبت نشد.');
      return;
    }
    setError('');
    setNotice('');
    try {
      await patchSummary({
        caseId,
        body: { expected_version, ...changed },
      }).unwrap();
      adoptSummary();
      setNotice('خلاصه ذخیره شد.');
    } catch (caught) {
      setError(getApiErrorMessage(caught));
      if (getApiErrorCode(caught) === 'SUMMARY_VERSION_CONFLICT') {
        setNotice('نسخه سرور به‌روزرسانی شد. متن محلی شما حفظ شد.');
      }
    }
  }

  async function handleReview(decision: 'approved' | 'rejected') {
    if (!summary) return;
    setError('');
    setNotice('');
    try {
      await reviewSummary({
        caseId,
        expected_version: summary.version,
        decision,
      }).unwrap();
      adoptSummary();
      setNotice(decision === 'approved' ? 'خلاصه تأیید شد.' : 'خلاصه رد شد.');
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  const busy =
    createState.isLoading ||
    regenerateState.isLoading ||
    patchState.isLoading ||
    reviewState.isLoading;

  if (!enabled) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-line bg-page/60 p-4 text-xs leading-6 text-muted">
        خلاصه هوشمند فقط برای پرونده در حال پیگیری و کارشناس مسئول فعال است.
      </div>
    );
  }

  return (
    <section
      aria-label="خلاصه پشتیبانی"
      className="mt-5 border-t border-line/70 pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-ink">
          خلاصه گفت‌وگو برای پشتیبانی
        </h3>
        {summary && displayStatus && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={statusTones[displayStatus]}>
              {statusLabels[displayStatus]}
            </Badge>
            <span className="text-[11px] text-muted">
              نسخه {summary.version}
            </span>
          </div>
        )}
      </div>

      {initialLoading ? (
        <LoadingState label="در حال دریافت خلاصه..." />
      ) : summaryError && !missing ? (
        <ErrorState
          title="دریافت خلاصه ناموفق بود"
          message={getApiErrorMessage(summaryError)}
          onRetry={() => void summaryQuery.refetch()}
          isRetrying={summaryQuery.isFetching}
        />
      ) : !summary ? (
        <div className="mt-3">
          <EmptyState
            title="خلاصه‌ای ساخته نشده است"
            description="فقط پیام‌های عمومی همین پرونده به مدل فرستاده می‌شود."
          />
          <div className="mt-3">
            <Button onClick={() => void handleCreate()} disabled={busy}>
              {busy ? (
                <LoaderCircle
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <RefreshCw aria-hidden="true" />
              )}
              ساخت خلاصه
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {summary.is_stale && (
            <p
              role="status"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900"
            >
              گفت‌وگو پس از ساخت خلاصه تغییر کرده است. متن قبلی برای تاریخچه
              می‌ماند.
            </p>
          )}
          {dirty && (
            <p
              role="status"
              className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900"
            >
              ویرایش ذخیره‌نشده شما حفظ شده است
              {summary.version !== draft.baseVersion
                ? `؛ نسخه سرور ${summary.version} و پایه ویرایش شما ${draft.baseVersion} است.`
                : '.'}
            </p>
          )}

          <div className="grid gap-3">
            <label className="text-xs font-semibold text-ink">
              مشخصات وسیله
              <textarea
                aria-label="مشخصات وسیله در خلاصه"
                rows={3}
                value={fields.item_specifications}
                disabled={
                  busy || !(summary.status === 'draft' && !summary.is_stale)
                }
                onChange={(event) =>
                  updateField('item_specifications', event.target.value)
                }
                className="mt-1.5 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal leading-6 outline-none focus:border-brand disabled:opacity-70"
              />
            </label>
            <label className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
              اطلاعات ناقص و ابهام‌ها
              <textarea
                aria-label="ابهام‌های خلاصه"
                rows={2}
                value={fields.missing_information}
                disabled={
                  busy || !(summary.status === 'draft' && !summary.is_stale)
                }
                onChange={(event) =>
                  updateField('missing_information', event.target.value)
                }
                className="mt-1.5 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal leading-6 outline-none focus:border-brand disabled:opacity-70"
              />
            </label>
            <label className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs font-semibold text-sky-950">
              سؤال پیشنهادی برای مسافر
              <textarea
                aria-label="پرسش پیشنهادی خلاصه"
                rows={2}
                value={fields.suggested_question}
                disabled={
                  busy || !(summary.status === 'draft' && !summary.is_stale)
                }
                onChange={(event) =>
                  updateField('suggested_question', event.target.value)
                }
                className="mt-1.5 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal leading-6 outline-none focus:border-brand disabled:opacity-70"
              />
            </label>
          </div>

          {summary.status === 'draft' && !summary.is_stale && (
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => void handleSave()}
                disabled={busy || !dirty}
              >
                <Check aria-hidden="true" />
                ذخیره خلاصه
              </Button>
              <Button
                variant="secondary"
                onClick={() => void handleReview('approved')}
                disabled={busy || dirty}
              >
                تأیید خلاصه
              </Button>
              <Button
                variant="secondary"
                onClick={() => void handleReview('rejected')}
                disabled={busy || dirty}
              >
                <X aria-hidden="true" />
                رد خلاصه
              </Button>
            </div>
          )}
          {dirty && summary.status === 'draft' && !summary.is_stale && (
            <p className="text-[11px] text-muted">
              برای تأیید یا رد، ابتدا ویرایش را ذخیره کنید.
            </p>
          )}

          {(summary.is_stale || summary.status === 'rejected') && (
            <div className="space-y-2 rounded-xl border border-line bg-page/60 p-3">
              <p className="text-xs leading-5 text-muted">
                ساخت نسخه تازه، متن دستی قبلی را حفظ می‌کند و آن متن دستی وارد
                ورودی هوش مصنوعی نمی‌شود.
              </p>
              <Button
                variant="secondary"
                onClick={() => void handleRegenerate()}
                disabled={busy}
              >
                {regenerateState.isLoading ? (
                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw aria-hidden="true" />
                )}
                ساخت نسخه تازه
              </Button>
            </div>
          )}
        </div>
      )}

      {notice && (
        <p role="status" className="mt-3 text-xs text-brand">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-xs text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
