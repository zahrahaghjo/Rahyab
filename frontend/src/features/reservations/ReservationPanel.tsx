import {
  Check,
  Clock3,
  PackageCheck,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { agentFoundItemFixtures } from '../lost-items/agentFixtures';
import type { FoundItemReportFixture } from '../lost-items/agentFixtures';
import {
  agentReservationFixtures,
  reservationStatusLabels,
} from './agentFixtures';
import type { AgentReservationFixture } from './agentFixtures';

interface ReservationPanelProps {
  caseId: string;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function getMatchingAvailableItems(caseId: string): FoundItemReportFixture[] {
  return agentFoundItemFixtures.filter(
    (item) =>
      item.item_status === 'free' &&
      item.possible_matches.some((match) => match.case_id === caseId),
  );
}

export function ReservationPanel({ caseId }: ReservationPanelProps) {
  const [reservation, setReservation] =
    useState<AgentReservationFixture | null>(
      () =>
        agentReservationFixtures.find((item) => item.case_id === caseId) ??
        null,
    );
  const [selectedReportId, setSelectedReportId] = useState('');
  const [reserveReason, setReserveReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [handoverRecorded, setHandoverRecorded] = useState(false);

  const availableItems = useMemo(
    () => getMatchingAvailableItems(caseId),
    [caseId],
  );
  const foundReport = reservation
    ? agentFoundItemFixtures.find(
        (item) => item.id === reservation.found_report_id,
      )
    : undefined;
  const canReserve = !reservation || reservation.status === 'cancelled';

  function reserveItem() {
    const report = availableItems.find((item) => item.id === selectedReportId);
    if (!report || !reserveReason.trim()) return;
    setReservation({
      id: `preview-reservation-${Date.now()}`,
      case_id: caseId,
      found_report_id: report.id,
      report_code: report.report_code,
      item_title: report.title,
      status: 'active',
      reason: reserveReason.trim(),
      created_at: new Date().toISOString(),
      agent_username: 'کارشناس نمایشی',
    });
    setReserveReason('');
    setCancelReason('');
    setHandoverRecorded(false);
  }

  function cancelReservation() {
    if (!reservation || reservation.status !== 'active' || !cancelReason.trim())
      return;
    setReservation({
      ...reservation,
      status: 'cancelled',
      cancellation_reason: cancelReason.trim(),
    });
    setCancelReason('');
  }

  function recordHandover() {
    if (!reservation || reservation.status !== 'active') return;
    setReservation({
      ...reservation,
      status: 'delivered',
      handed_over_at: new Date().toISOString(),
    });
    setHandoverRecorded(true);
  }

  return (
    <Card className="p-4 sm:p-5" data-testid="reservation-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-ink">اطلاعات رزرو و تحویل خودرو</h2>
          <p className="mt-1 text-xs leading-5 text-muted">
            رزرو، لغو و تحویل در این بخش فقط برای پیش‌نمایش رابط کاربری است.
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

      {reservation && (
        <div className="mt-4 rounded-xl border border-line bg-page/70 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-ink">{reservation.item_title}</p>
              <p
                className="mt-1 font-mono text-xs font-semibold text-brand"
                dir="ltr"
              >
                {reservation.report_code}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Clock3 size={14} aria-hidden="true" />
              {formatDate(reservation.created_at)}
            </span>
          </div>
          <dl className="mt-3 space-y-2 border-t border-line pt-3 text-sm">
            {foundReport && (
              <>
                <div>
                  <dt className="text-xs text-muted">خودرو</dt>
                  <dd className="mt-1 leading-6">{foundReport.vehicle}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">محل پیدا شدن وسیله</dt>
                  <dd className="mt-1 leading-6">{foundReport.location}</dd>
                </div>
              </>
            )}
            <div>
              <dt className="text-xs text-muted">دلیل رزرو</dt>
              <dd className="mt-1 leading-6">{reservation.reason}</dd>
            </div>
            {reservation.cancellation_reason && (
              <div>
                <dt className="text-xs text-muted">دلیل لغو</dt>
                <dd className="mt-1 leading-6">
                  {reservation.cancellation_reason}
                </dd>
              </div>
            )}
            {reservation.handed_over_at && (
              <div>
                <dt className="text-xs text-muted">زمان تحویل نمایشی</dt>
                <dd className="mt-1">
                  {formatDate(reservation.handed_over_at)}
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {canReserve && availableItems.length > 0 && (
        <div className="mt-4 space-y-3">
          <label className="block text-xs font-semibold text-ink">
            انتخاب گزارشِ دارای مورد مشابه
            <select
              value={selectedReportId}
              onChange={(event) => setSelectedReportId(event.target.value)}
              className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm font-normal outline-none focus:border-brand"
            >
              <option value="">یک گزارش را انتخاب کنید</option>
              {availableItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.report_code} — {item.title}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-ink">
            دلیل رزرو <span className="text-red-600">(الزامی)</span>
            <textarea
              value={reserveReason}
              onChange={(event) => setReserveReason(event.target.value)}
              rows={2}
              placeholder="دلیل انتخاب این وسیله را بنویسید…"
              className="mt-1.5 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal leading-6 outline-none focus:border-brand"
            />
          </label>
          <Button
            onClick={reserveItem}
            disabled={!selectedReportId || !reserveReason.trim()}
          >
            <Check size={16} aria-hidden="true" />
            <span className="mr-2">رزرو نمایشی وسیله</span>
          </Button>
        </div>
      )}

      {reservation?.status === 'active' && (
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
              onChange={(event) => setCancelReason(event.target.value)}
              rows={2}
              placeholder="دلیل لغو را بنویسید…"
              className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-6 outline-none focus:border-brand"
            />
            <Button
              variant="secondary"
              onClick={cancelReservation}
              disabled={!cancelReason.trim()}
            >
              <XCircle size={16} aria-hidden="true" />
              <span className="mr-2">لغو رزرو</span>
            </Button>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-ink">تحویل وسیله</p>
            <p className="text-xs leading-5 text-muted">
              ثبت نمایشی فقط برای رزرو فعال در دسترس است.
            </p>
            <Button onClick={recordHandover}>
              <PackageCheck size={16} aria-hidden="true" />
              <span className="mr-2">ثبت تحویل نمایشی</span>
            </Button>
          </div>
        </div>
      )}

      {reservation?.status === 'cancelled' && (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          <ShieldAlert
            size={16}
            className="mt-0.5 shrink-0"
            aria-hidden="true"
          />
          این رزرو در پیش‌نمایش لغو شده است. می‌توانید مورد مشابه دیگری را با
          دلیل تازه انتخاب کنید.
        </p>
      )}
      {reservation?.status === 'delivered' && handoverRecorded && (
        <p
          role="status"
          className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"
        >
          <Check size={16} aria-hidden="true" />
          تحویل در پیش‌نمایش ثبت شد؛ این تغییر ذخیره نمی‌شود.
        </p>
      )}
      {!reservation && availableItems.length === 0 && (
        <p className="mt-4 rounded-xl bg-page p-3 text-sm text-muted">
          برای این پرونده، مورد مشابهِ آزاد در داده‌های نمونه وجود ندارد.
        </p>
      )}
    </Card>
  );
}
