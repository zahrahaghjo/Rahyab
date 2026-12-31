import { CheckCircle2, GitMerge, LoaderCircle } from 'lucide-react';
import { useState } from 'react';

import { getApiErrorMessage } from '../../api/apiError';
import {
  useLazyGetReportDuplicatesQuery,
  useMergeReportsMutation,
} from '../../api/foundItemsApi';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { formatDateTime } from '../../utils/formatDate';
import { agentItemTypeLabels } from '../cases/agentFixtures';
import type { ItemType } from '../cases/types';
import { foundItemStatusLabels, foundItemStatusTones } from './agentFixtures';
import type { DuplicateCandidate, FoundReport } from './types';
import type { MergeReportsResponse } from './types';

function candidateReasons(candidate: DuplicateCandidate) {
  return Array.isArray(candidate.reasons)
    ? candidate.reasons.filter(
        (reason) =>
          reason &&
          typeof reason.message === 'string' &&
          reason.message.trim() !== '',
      )
    : [];
}

function mergedStatusPreview(
  source: FoundReport,
  target: FoundReport,
): FoundReport['item_status'] {
  if (source.item_status === 'reserved' || target.item_status === 'reserved') {
    return 'reserved';
  }
  return target.item_status;
}

export function DuplicateReportMerger({ report }: { report: FoundReport }) {
  const [loadDuplicates, duplicates] = useLazyGetReportDuplicatesQuery();
  const [mergeReports, mergeState] = useMergeReportsMutation();
  const [selectedReportId, setSelectedReportId] = useState('');
  const [reason, setReason] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [ownershipConfirmed, setOwnershipConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<MergeReportsResponse | null>(null);

  const candidates = duplicates.data?.candidates ?? [];
  const selectedCandidate =
    candidates.find((candidate) => candidate.report.id === selectedReportId) ??
    null;

  const noticeNode = notice && (
    <div
      role="status"
      className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs leading-5 text-emerald-900"
    >
      <p className="font-semibold">
        {notice.merged
          ? 'گزارش‌ها با موفقیت ادغام شدند.'
          : 'این ادغام قبلاً ثبت شده است.'}
      </p>
      <p className="mt-1">
        وسیله واحد:{' '}
        <bdi dir="ltr" className="font-mono font-semibold">
          {notice.canonical_tracking_code}
        </bdi>
      </p>
      <p>
        کدهای رهگیری این وسیله:{' '}
        {notice.tracking_codes.map((code, index) => (
          <span key={code}>
            {index > 0 && '، '}
            <bdi dir="ltr" className="font-mono font-semibold">
              {code}
            </bdi>
          </span>
        ))}
      </p>
      <p>
        وضعیت مشترک وسیله:{' '}
        {foundItemStatusLabels[notice.item_status] ?? notice.item_status}
      </p>
    </div>
  );

  if (report.status !== 'active') {
    return (
      <div className="space-y-2">
        {noticeNode}
        <p className="text-xs text-muted">
          این گزارش در گزارش دیگری ادغام شده است.
        </p>
      </div>
    );
  }

  function resetLoadedCandidates() {
    setSelectedReportId('');
    setReason('');
    setConfirmOpen(false);
    setOwnershipConfirmed(false);
    setError('');
    setNotice(null);
  }

  function openConfirmation() {
    if (!selectedCandidate || !reason.trim()) return;
    setError('');
    setOwnershipConfirmed(false);
    setConfirmOpen(true);
  }

  function closeConfirmation() {
    if (mergeState.isLoading) return;
    setConfirmOpen(false);
    setError('');
  }

  async function handleMerge() {
    if (!selectedCandidate || !reason.trim() || !ownershipConfirmed) return;
    setError('');
    try {
      const result = await mergeReports({
        source_tracking_code: report.tracking_code,
        target_tracking_code: selectedCandidate.report.tracking_code,
        reason: reason.trim(),
      }).unwrap();
      setConfirmOpen(false);
      setSelectedReportId('');
      setReason('');
      setOwnershipConfirmed(false);
      setNotice(result);
      duplicates.reset();
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  const bothReserved =
    report.item_status === 'reserved' &&
    selectedCandidate?.report.item_status === 'reserved';

  return (
    <section
      aria-label={`ادغام گزارش‌های تکراری ${report.tracking_code}`}
      className="rounded-xl border border-line/80 bg-page/70 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-ink">
          <GitMerge size={15} aria-hidden="true" />
          بررسی گزارش‌های تکراری
        </h3>
      </div>

      <Button
        variant="ghost"
        className="mt-2 min-h-9 px-2 text-xs"
        disabled={duplicates.isFetching}
        onClick={() => {
          resetLoadedCandidates();
          void loadDuplicates(report.id);
        }}
      >
        {duplicates.isFetching && (
          <LoaderCircle
            className="animate-spin motion-reduce:animate-none"
            size={14}
            aria-hidden="true"
          />
        )}
        <span className="mr-1.5">بررسی گزارش‌های تکراری</span>
      </Button>

      {duplicates.isError && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {getApiErrorMessage(duplicates.error)}
        </p>
      )}

      {duplicates.data && (
        <div className="mt-3 space-y-3">
          {candidates.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line bg-surface p-3 text-xs leading-5 text-muted">
              گزارش تکراری پیدا نشد. این گزارش برای پیگیری مستقل باقی می‌ماند.
            </p>
          ) : (
            <>
              <p className="text-xs leading-5 text-muted">
                شباهت ظاهری به‌تنهایی مجوز ادغام نیست. گزارش مقصد را بررسی و
                تأیید کنید.
              </p>
              <div
                role="radiogroup"
                aria-label={`گزارش‌های مشابه برای ادغام ${report.tracking_code}`}
                className="space-y-2"
              >
                {candidates.map((candidate) => {
                  const reasons = candidateReasons(candidate);
                  const selected = candidate.report.id === selectedReportId;
                  return (
                    <label
                      key={candidate.report.id}
                      className={`flex cursor-pointer gap-2.5 rounded-xl border p-3 transition-colors ${
                        selected
                          ? 'border-brand bg-brand-tint/40'
                          : 'border-line bg-surface hover:border-brand/40'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`merge-target-${report.id}`}
                        value={candidate.report.id}
                        checked={selected}
                        aria-label={`انتخاب ${candidate.report.tracking_code} به عنوان گزارش مقصد`}
                        onChange={() => {
                          setSelectedReportId(candidate.report.id);
                          setError('');
                          setNotice(null);
                        }}
                        className="mt-1 h-4 w-4 shrink-0 accent-brand"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <bdi
                            dir="ltr"
                            className="font-mono text-sm font-semibold text-brand"
                          >
                            {candidate.report.tracking_code}
                          </bdi>
                          <Badge
                            tone={
                              candidate.report.status === 'active'
                                ? 'success'
                                : 'neutral'
                            }
                          >
                            {candidate.report.status === 'active'
                              ? 'فعال'
                              : 'ادغام‌شده'}
                          </Badge>
                          <Badge
                            tone={
                              foundItemStatusTones[candidate.report.item_status]
                            }
                          >
                            {
                              foundItemStatusLabels[
                                candidate.report.item_status
                              ]
                            }
                          </Badge>
                          <span className="text-[11px] text-muted">
                            امتیاز شباهت:{' '}
                            {candidate.score.toLocaleString('fa-IR')}
                          </span>
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-ink">
                          {
                            agentItemTypeLabels[
                              candidate.report.item_type as ItemType
                            ]
                          }{' '}
                          · {candidate.report.description}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-muted">
                          {candidate.report.location} ·{' '}
                          {formatDateTime(candidate.report.found_at)}
                        </span>
                        <span className="mt-2 block text-xs font-semibold text-ink">
                          دلیل قرار گرفتن در فهرست
                        </span>
                        {reasons.length > 0 ? (
                          <span className="mt-1 block space-y-1">
                            {reasons.map((item, index) => (
                              <span
                                key={`${item.field ?? 'reason'}-${index}`}
                                className="flex items-start gap-1.5 text-xs leading-5 text-emerald-900"
                              >
                                <CheckCircle2
                                  size={13}
                                  className="mt-0.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{item.message}</span>
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="mt-1 block text-xs leading-5 text-muted">
                            توضیح تطابق از سوی سرویس ارائه نشده است.
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>

              {selectedCandidate && (
                <div className="space-y-2 rounded-xl border border-line bg-surface p-3">
                  <label className="block text-xs font-medium text-ink">
                    دلیل ادغام (الزامی)
                    <textarea
                      aria-label={`دلیل ادغام ${report.tracking_code}`}
                      rows={2}
                      maxLength={2000}
                      value={reason}
                      onChange={(event) => {
                        setReason(event.target.value);
                        setError('');
                      }}
                      placeholder="مثلاً: نشانه خصوصی وسیله با تأیید راننده یکسان است."
                      className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal text-ink outline-none focus:border-brand focus:ring-4 focus:ring-brand/10"
                    />
                  </label>
                  <Button
                    variant="secondary"
                    disabled={!reason.trim()}
                    onClick={openConfirmation}
                  >
                    <GitMerge size={14} aria-hidden="true" />
                    <span className="mr-1.5">ادغام گزارش‌ها</span>
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {noticeNode}
      {error && !confirmOpen && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}

      {confirmOpen && selectedCandidate && (
        <Modal
          ariaLabel="تأیید ادغام گزارش‌ها"
          onClose={closeConfirmation}
          closeDisabled={mergeState.isLoading}
        >
          <div className="rounded-2xl bg-surface p-5 sm:p-6">
            <h2 className="text-lg font-bold text-ink">تأیید ادغام گزارش‌ها</h2>
            <p className="mt-1 text-xs leading-5 text-muted">
              شباهت ظاهری به‌تنهایی مجوز ادغام نیست. فقط پس از تأیید هویت وسیله،
              این دو گزارش را به یک وسیله واحد متصل کنید.
            </p>

            <div className="mt-4 grid gap-2 text-xs sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-page/60 p-3">
                <p className="text-muted">گزارش مبدأ (ادغام‌شونده)</p>
                <p className="mt-1">
                  <bdi
                    dir="ltr"
                    className="font-mono text-sm font-semibold text-brand"
                  >
                    {report.tracking_code}
                  </bdi>
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone="success">فعال</Badge>
                  <Badge tone={foundItemStatusTones[report.item_status]}>
                    {foundItemStatusLabels[report.item_status]}
                  </Badge>
                </div>
              </div>
              <div className="rounded-xl border border-line bg-page/60 p-3">
                <p className="text-muted">گزارش مقصد (وسیله واحد)</p>
                <p className="mt-1">
                  <bdi
                    dir="ltr"
                    className="font-mono text-sm font-semibold text-brand"
                  >
                    {selectedCandidate.report.tracking_code}
                  </bdi>
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone="success">فعال</Badge>
                  <Badge
                    tone={
                      foundItemStatusTones[selectedCandidate.report.item_status]
                    }
                  >
                    {
                      foundItemStatusLabels[
                        selectedCandidate.report.item_status
                      ]
                    }
                  </Badge>
                </div>
              </div>
            </div>

            <p className="mt-3 rounded-xl border border-line bg-page/60 px-3 py-2 text-xs text-ink">
              وضعیت مشترک وسیله پس از ادغام:{' '}
              <b>
                {
                  foundItemStatusLabels[
                    mergedStatusPreview(report, selectedCandidate.report)
                  ]
                }
              </b>
              <span className="mt-1 block leading-5 text-muted">
                هر دو کد پیگیری جست‌وجوپذیر می‌مانند و رزرو فعال، در صورت وجود،
                روی همین یک وسیله حفظ می‌شود؛ رزرو دومی ساخته نمی‌شود.
              </span>
            </p>

            {bothReserved && (
              <p
                role="note"
                className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900"
              >
                هر دو گزارش رزرو فعال دارند. تا زمانی که تعارض رزروها رفع نشود،
                سرور ادغام را رد می‌کند.
              </p>
            )}

            <p className="mt-3 rounded-xl border border-line bg-page/60 px-3 py-2 text-xs leading-5 text-ink">
              <span className="font-semibold">دلیل ادغام: </span>
              {reason.trim()}
            </p>

            <label className="mt-3 flex items-start gap-2 text-xs leading-5 text-ink">
              <input
                type="checkbox"
                checked={ownershipConfirmed}
                disabled={mergeState.isLoading}
                onChange={(event) =>
                  setOwnershipConfirmed(event.target.checked)
                }
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
              />
              <span>
                تأیید می‌کنم این دو گزارش مربوط به یک وسیله فیزیکی واحد هستند.
              </span>
            </label>

            {error && (
              <p
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-800"
              >
                {error}
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <Button
                variant="secondary"
                className="min-h-11 px-4 text-sm"
                disabled={mergeState.isLoading}
                onClick={closeConfirmation}
              >
                انصراف
              </Button>
              <Button
                className="min-h-11 px-4 text-sm"
                disabled={
                  mergeState.isLoading || !ownershipConfirmed || !reason.trim()
                }
                onClick={() => void handleMerge()}
              >
                {mergeState.isLoading ? (
                  <LoaderCircle
                    className="animate-spin motion-reduce:animate-none"
                    size={16}
                    aria-hidden="true"
                  />
                ) : (
                  <GitMerge size={16} aria-hidden="true" />
                )}
                <span className="mr-1.5">
                  {mergeState.isLoading ? 'در حال ادغام…' : 'تأیید و ادغام'}
                </span>
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
