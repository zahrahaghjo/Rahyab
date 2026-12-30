import {
  Check,
  Clock3,
  LoaderCircle,
  PackageCheck,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useRef, useState } from 'react';

import { getApiErrorMessage } from '../../api/apiError';
import {
  useCancelReservationMutation,
  useCloseCaseMutation,
  useHandoverReservationMutation,
  useReserveItemMutation,
} from '../../api/supportCasesApi';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { useScopedDraft } from '../../hooks/useScopedDraft';
import { useAuth } from '../auth';
import type { AgentCaseDetail } from '../cases/types';
import type { CaseMatchesResponse, FoundItem } from '../lost-items/types';
import {
  foundItemStatusLabels,
  foundItemStatusTones,
} from '../lost-items/agentFixtures';
import { reservationStatusLabels } from './agentFixtures';
import type { Reservation } from './types';

interface ReservationPanelProps {
  caseId: string;
  detail: AgentCaseDetail;
  matches?: CaseMatchesResponse;
  matchesLoading?: boolean;
  canAct: boolean;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function reservationReportLabel(
  reservation: Reservation,
  matchedItem: FoundItem | undefined,
) {
  const reports = matchedItem?.reports ?? [];
  const report = reservation.found_report_id
    ? reports.find((item) => item.id === reservation.found_report_id)
    : undefined;
  if (report) return report.tracking_code;
  if (reports.length > 0) {
    return reports.map((item) => item.tracking_code).join('، ');
  }
  return reservation.found_report_id ?? reservation.found_item_id.slice(0, 8);
}

export function ReservationPanel({
  caseId,
  detail,
  matches,
  matchesLoading = false,
  canAct,
}: ReservationPanelProps) {
  const { user } = useAuth();
  const [reserveItem, reserveState] = useReserveItemMutation();
  const [cancelReservation, cancelState] = useCancelReservationMutation();
  const [handoverReservation, handoverState] = useHandoverReservationMutation();
  const [closeCase, closeState] = useCloseCaseMutation();

  const [reserveReason, setReserveReason, clearReserveReason] = useScopedDraft(
    user?.id,
    `case:${caseId}:reserve-reason`,
  );
  const [cancelReason, setCancelReason, clearCancelReason] = useScopedDraft(
    user?.id,
    `case:${caseId}:cancel-reason`,
  );
  const [closeReason, setCloseReason, clearCloseReason] = useScopedDraft(
    user?.id,
    `case:${caseId}:close-reason`,
  );
  const [selectedItemId, setSelectedItemId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const reserveKey = useRef<string | null>(null);
  const cancelKey = useRef<string | null>(null);
  const handoverKey = useRef<string | null>(null);
  const closeKey = useRef<string | null>(null);

  const reservation = detail.reservation;
  const freeMatches = (matches?.items ?? [])
    .filter(
      (match) =>
        match.score > 0 && match.found_item.status === 'free' && canAct,
    )
    .sort((left, right) => right.score - left.score);
  const matchedItem = matches?.items.find(
    (match) => match.found_item.id === reservation?.found_item_id,
  )?.found_item;

  const busy =
    reserveState.isLoading ||
    cancelState.isLoading ||
    handoverState.isLoading ||
    closeState.isLoading;

  async function handleReserve() {
    if (!selectedItemId || !reserveReason.trim() || !canAct) return;
    setError('');
    setNotice('');
    reserveKey.current ??= crypto.randomUUID();
    try {
      await reserveItem({
        case_id: caseId,
        found_item_id: selectedItemId,
        reason: reserveReason.trim(),
        idempotency_key: reserveKey.current,
      }).unwrap();
      reserveKey.current = null;
      clearReserveReason();
      setSelectedItemId('');
      setNotice('رزرو فعال ثبت شد.');
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  async function handleCancel() {
    if (!reservation || !cancelReason.trim() || !canAct) return;
    setError('');
    setNotice('');
    cancelKey.current ??= crypto.randomUUID();
    try {
      await cancelReservation({
        reservationId: reservation.id,
        caseId,
        reason: cancelReason.trim(),
        idempotency_key: cancelKey.current,
      }).unwrap();
      cancelKey.current = null;
      clearCancelReason();
      setNotice('رزرو لغو شد و وسیله آزاد شد.');
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  async function handleHandover() {
    if (!reservation || reservation.status !== 'active' || !canAct) return;
    setError('');
    setNotice('');
    handoverKey.current ??= crypto.randomUUID();
    try {
      await handoverReservation({
        reservationId: reservation.id,
        caseId,
        idempotency_key: handoverKey.current,
      }).unwrap();
      handoverKey.current = null;
      setNotice('تحویل ثبت شد و پرونده بسته شد.');
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  async function handleClose() {
    if (!closeReason.trim() || !canAct) return;
    setError('');
    setNotice('');
    closeKey.current ??= crypto.randomUUID();
    try {
      await closeCase({
        caseId,
        reason: closeReason.trim(),
        idempotency_key: closeKey.current,
      }).unwrap();
      closeKey.current = null;
      clearCloseReason();
      clearReserveReason();
      clearCancelReason();
      setNotice('پرونده بدون تحویل بسته شد و رزرو فعال آزاد شد.');
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  return (
    <Card className="p-4 sm:p-5" data-testid="reservation-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-ink">رزرو و تحویل وسیله</h2>
          <p className="mt-1 text-xs leading-5 text-muted">
            رزرو، لغو و تحویل برای پرونده توسط کارشناس مسئول ثبت می‌شود.
          </p>
        </div>
        {reservation && (
          <Badge
            tone={
              reservation.status === 'active'
                ? 'warning'
                : reservation.status === 'delivered'
                  ? 'success'
                  : 'neutral'
            }
          >
            {reservationStatusLabels[reservation.status]}
          </Badge>
        )}
      </div>

      {!canAct && detail.status !== 'closed' && (
        <p className="mt-3 rounded-xl bg-page p-3 text-xs leading-5 text-muted">
          فقط کارشناس مسئول این پرونده می‌تواند رزرو، لغو، تحویل یا بستن را
          انجام دهد.
        </p>
      )}

      {reservation && (
        <div className="mt-4 rounded-xl border border-line bg-page/70 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-ink">
                {matchedItem?.description ?? 'وسیله رزروشده'}
              </p>
              <p
                className="mt-1 font-mono text-xs font-semibold text-brand"
                dir="ltr"
              >
                {reservationReportLabel(reservation, matchedItem)}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Clock3 size={14} aria-hidden="true" />
              {formatDate(reservation.reserved_at)}
            </span>
          </div>
          <dl className="mt-3 space-y-2 border-t border-line pt-3 text-sm">
            {matchedItem && (
              <>
                <div>
                  <dt className="text-xs text-muted">محل پیدا شدن وسیله</dt>
                  <dd className="mt-1 leading-6">{matchedItem.location}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">وضعیت وسیله</dt>
                  <dd className="mt-1">
                    <Badge tone={foundItemStatusTones[matchedItem.status]}>
                      {foundItemStatusLabels[matchedItem.status]}
                    </Badge>
                  </dd>
                </div>
              </>
            )}
            <div>
              <dt className="text-xs text-muted">دلیل رزرو</dt>
              <dd className="mt-1 leading-6">{reservation.reason}</dd>
            </div>
            {reservation.cancelled_reason && (
              <div>
                <dt className="text-xs text-muted">دلیل لغو</dt>
                <dd className="mt-1 leading-6">
                  {reservation.cancelled_reason}
                </dd>
              </div>
            )}
            {reservation.delivered_at && (
              <div>
                <dt className="text-xs text-muted">زمان تحویل</dt>
                <dd className="mt-1">{formatDate(reservation.delivered_at)}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {canAct && (!reservation || reservation.status === 'cancelled') && (
        <div className="mt-4 space-y-3">
          {matchesLoading ? (
            <p className="text-xs text-muted">در حال دریافت گزینه‌های مشابه…</p>
          ) : freeMatches.length > 0 ? (
            <>
              <label className="block text-xs font-semibold text-ink">
                انتخاب گزارشِ دارای مورد مشابه
                <select
                  value={selectedItemId}
                  onChange={(event) => {
                    setSelectedItemId(event.target.value);
                    reserveKey.current = null;
                  }}
                  disabled={busy}
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm font-normal outline-none focus:border-brand"
                >
                  <option value="">یک گزارش را انتخاب کنید</option>
                  {freeMatches.map((match) => (
                    <option
                      key={match.found_item.id}
                      value={match.found_item.id}
                    >
                      {match.found_item.reports
                        .map((report) => report.tracking_code)
                        .join('، ') || match.found_item.id.slice(0, 8)}{' '}
                      — {match.found_item.description} (امتیاز {match.score})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-ink">
                دلیل رزرو <span className="text-red-600">(الزامی)</span>
                <textarea
                  value={reserveReason}
                  onChange={(event) => {
                    setReserveReason(event.target.value);
                    reserveKey.current = null;
                  }}
                  disabled={busy}
                  rows={2}
                  placeholder="دلیل انتخاب این وسیله را بنویسید…"
                  className="mt-1.5 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal leading-6 outline-none focus:border-brand disabled:opacity-70"
                />
              </label>
              <Button
                onClick={() => void handleReserve()}
                disabled={busy || !selectedItemId || !reserveReason.trim()}
              >
                {reserveState.isLoading ? (
                  <LoaderCircle
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <Check size={16} aria-hidden="true" />
                )}
                <span className="mr-2">رزرو وسیله</span>
              </Button>
            </>
          ) : (
            <p className="rounded-xl bg-page p-3 text-sm text-muted">
              برای این پرونده، مورد مشابه آزاد تأییدشده‌ای وجود ندارد.
            </p>
          )}
        </div>
      )}

      {canAct && reservation?.status === 'active' && (
        <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label
              htmlFor={`cancel-reason-${caseId}`}
              className="block text-xs font-semibold text-ink"
            >
              دلیل لغو رزرو <span className="text-red-600">(الزامی)</span>
            </label>
            <textarea
              id={`cancel-reason-${caseId}`}
              value={cancelReason}
              disabled={busy}
              onChange={(event) => {
                setCancelReason(event.target.value);
                cancelKey.current = null;
              }}
              rows={2}
              placeholder="دلیل لغو را بنویسید…"
              className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-6 outline-none focus:border-brand disabled:opacity-70"
            />
            <Button
              variant="secondary"
              onClick={() => void handleCancel()}
              disabled={busy || !cancelReason.trim()}
            >
              <XCircle size={16} aria-hidden="true" />
              <span className="mr-2">لغو رزرو</span>
            </Button>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-ink">تحویل وسیله</p>
            <p className="text-xs leading-5 text-muted">
              تحویل فقط برای رزرو فعال در دسترس است و پرونده را می‌بندد.
            </p>
            <Button onClick={() => void handleHandover()} disabled={busy}>
              <PackageCheck size={16} aria-hidden="true" />
              <span className="mr-2">ثبت تحویل</span>
            </Button>
          </div>
        </div>
      )}

      {canAct && detail.status !== 'closed' && (
        <div className="mt-4 space-y-2 border-t border-line pt-4">
          <label
            htmlFor={`close-reason-${caseId}`}
            className="block text-xs font-semibold text-ink"
          >
            بستن پرونده بدون تحویل{' '}
            <span className="text-red-600">(الزامی)</span>
          </label>
          <textarea
            id={`close-reason-${caseId}`}
            value={closeReason}
            disabled={busy}
            onChange={(event) => {
              setCloseReason(event.target.value);
              closeKey.current = null;
            }}
            rows={2}
            placeholder="دلیل بستن پرونده را بنویسید…"
            className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-6 outline-none focus:border-brand disabled:opacity-70"
          />
          <Button
            variant="secondary"
            onClick={() => void handleClose()}
            disabled={busy || !closeReason.trim()}
          >
            <ShieldAlert size={16} aria-hidden="true" />
            <span className="mr-2">بستن پرونده</span>
          </Button>
        </div>
      )}

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
    </Card>
  );
}
