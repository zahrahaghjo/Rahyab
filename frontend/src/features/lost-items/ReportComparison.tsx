import {
  CheckCircle2,
  ChevronDown,
  Clock3,
  Package,
  UserRound,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useGetReportMatchesQuery } from '../../api/foundItemsApi';
import { useGetAgentCaseQuery } from '../../api/supportCasesApi';
import { Badge } from '../../components/common/Badge';
import { PlateNumber } from '../../components/common/PlateNumber';
import { formatDateTime } from '../../utils/formatDate';
import { agentItemTypeLabels } from '../cases/agentFixtures';
import { caseStatusMeta } from '../cases/presentation';
import type { FoundReport, ReportCaseMatch } from './types';

function itemTypeLabel(value: string) {
  return (
    agentItemTypeLabels[value as keyof typeof agentItemTypeLabels] ?? value
  );
}

function PassengerMatchCard({
  index,
  match,
  report,
}: {
  index: number;
  match: ReportCaseMatch;
  report: FoundReport;
}) {
  const [open, setOpen] = useState(false);
  const caseQuery = useGetAgentCaseQuery(match.case_id);
  const detail = caseQuery.data;
  const panelId = `match-details-${report.id}-${match.case_id}`;
  const resultNumber = (index + 1).toLocaleString('fa-IR');
  const reasons = Array.isArray(match.reasons)
    ? match.reasons.filter(
        (reason) =>
          reason &&
          typeof reason.message === 'string' &&
          reason.message.trim() !== '',
      )
    : [];
  const status = caseStatusMeta[match.status] ?? {
    label: match.status,
    tone: 'neutral',
  };
  const typeMatches =
    report.item_type.toLowerCase() === match.item_type.toLowerCase();
  const vehicle = detail?.trip.vehicle;
  const vehicleComparison =
    report.vehicle_id && vehicle
      ? report.vehicle_id === vehicle.id
        ? { label: 'وسیله یکسان', tone: 'success' as const }
        : { label: 'وسیله متفاوت', tone: 'neutral' as const }
      : null;

  return (
    <li className="overflow-hidden rounded-xl border border-line border-r-4 border-r-brand/50 bg-surface">
      <div className="flex items-start justify-between gap-2 p-3">
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-[11px] font-semibold text-muted">
            نتیجه {resultNumber}
          </p>
          <Link
            to={`/agent/cases/${match.case_id}`}
            className="text-sm font-semibold text-brand hover:text-brand-strong"
          >
            <bdi dir="ltr">{match.tracking_code}</bdi> · {match.title}
          </Link>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <UserRound size={13} aria-hidden="true" />
              {match.passenger_username}
            </span>
            <span>امتیاز تطابق: {match.score}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-start gap-2">
          <Badge tone={status.tone}>{status.label}</Badge>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            aria-label={`${open ? 'بستن' : 'نمایش'} جزئیات نتیجه ${resultNumber}`}
            onClick={() => setOpen((value) => !value)}
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line/70 bg-page/50 text-muted transition-colors hover:border-brand/30 hover:bg-brand-tint hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={`transition-transform duration-200 motion-reduce:transition-none ${
                open ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {open && (
        <div id={panelId} className="border-t border-line/70 p-3">
          <div className="grid gap-2 text-xs leading-5 sm:grid-cols-2">
            <div className="rounded-lg border border-line/70 bg-page/60 p-2">
              <p className="text-muted">نوع وسیله پرونده مسافر</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-ink">
                  {itemTypeLabel(match.item_type)}
                </span>
                <Badge tone={typeMatches ? 'success' : 'neutral'}>
                  {typeMatches ? 'نوع یکسان' : 'نوع متفاوت'}
                </Badge>
              </div>
            </div>
            <div className="rounded-lg border border-line/70 bg-page/60 p-2">
              <p className="text-muted">وسیله سفر مسافر</p>
              {vehicle ? (
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-ink">{vehicle.model}</span>
                  <PlateNumber
                    value={vehicle.plate_number}
                    className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-ink ring-1 ring-inset ring-line/80"
                  />
                  {vehicleComparison && (
                    <Badge tone={vehicleComparison.tone}>
                      {vehicleComparison.label}
                    </Badge>
                  )}
                </div>
              ) : caseQuery.isLoading ? (
                <p className="mt-0.5 text-muted">در حال دریافت اطلاعات سفر…</p>
              ) : (
                <p className="mt-0.5 text-muted">
                  اطلاعات وسیله در دسترس نیست.
                </p>
              )}
            </div>
            <div className="rounded-lg border border-line/70 bg-page/60 p-2">
              <p className="text-muted">زمان سفر مسافر</p>
              {detail ? (
                <div className="mt-0.5 space-y-0.5 text-ink">
                  <p className="inline-flex items-center gap-1">
                    <Clock3 size={12} aria-hidden="true" />
                    شروع: {formatDateTime(detail.trip.started_at)}
                  </p>
                  {detail.trip.ended_at && (
                    <p className="text-muted">
                      پایان: {formatDateTime(detail.trip.ended_at)}
                    </p>
                  )}
                </div>
              ) : caseQuery.isLoading ? (
                <p className="mt-0.5 text-muted">در حال دریافت زمان سفر…</p>
              ) : (
                <p className="mt-0.5 text-muted">زمان سفر در دسترس نیست.</p>
              )}
            </div>
            <div className="rounded-lg border border-line/70 bg-page/60 p-2">
              <p className="text-muted">شرح و مشخصات ارائه‌شده توسط مسافر</p>
              {detail ? (
                <div className="mt-0.5 space-y-1 text-ink">
                  <p className="inline-flex items-start gap-1 [overflow-wrap:anywhere]">
                    <Package
                      size={12}
                      className="mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    {detail.description}
                  </p>
                  {detail.latest_public_message && (
                    <p className="text-[11px] leading-5 text-muted [overflow-wrap:anywhere]">
                      آخرین پیام عمومی مسافر: {detail.latest_public_message}
                    </p>
                  )}
                </div>
              ) : caseQuery.isLoading ? (
                <p className="mt-0.5 text-muted">در حال دریافت شرح مسافر…</p>
              ) : (
                <p className="mt-0.5 text-muted">شرح مسافر در دسترس نیست.</p>
              )}
            </div>
          </div>

          {caseQuery.isError && (
            <p role="alert" className="mt-2 text-xs text-red-700">
              دریافت جزئیات پرونده مسافر ناموفق بود. اطلاعات تکمیلی سفر و شرح
              مسافر در دسترس نیست.{' '}
              <button
                type="button"
                className="underline"
                onClick={() => void caseQuery.refetch()}
                disabled={caseQuery.isFetching}
              >
                تلاش دوباره
              </button>
            </p>
          )}

          <div className="mt-3 rounded-lg border border-emerald-200/70 bg-emerald-50/60 p-2">
            <p className="text-xs font-semibold text-emerald-900">دلیل تطابق</p>
            {reasons.length > 0 ? (
              <ul className="mt-1 space-y-1 text-xs leading-5 text-emerald-900">
                {reasons.map((reason, reasonIndex) => (
                  <li
                    key={`${reason.field ?? 'reason'}-${reasonIndex}`}
                    className="flex items-start gap-1.5"
                  >
                    <CheckCircle2
                      size={13}
                      className="mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{reason.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs leading-5 text-emerald-900">
                توضیح تطابق از سوی سرویس تطبیق ارائه نشده است.
              </p>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function ReportComparison({
  report,
  refreshVersion = 0,
}: {
  report: FoundReport;
  refreshVersion?: number;
}) {
  const { data, isLoading, isError, refetch, isFetching } =
    useGetReportMatchesQuery({ reportId: report.id, version: refreshVersion });
  const matches = (data?.items ?? []).filter((item) => item.score > 0);
  const refreshing = isFetching && (refreshVersion > 0 || !isLoading);

  return (
    <section
      aria-label={`مقایسه گزارش ${report.tracking_code} با گزارش‌های مسافران`}
      className="rounded-xl border border-line/80 bg-page/70 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-ink">پرونده‌های مشابه</h3>
        {data && (
          <Badge tone={matches.length ? 'info' : 'neutral'}>
            {matches.length} مورد مشابه
          </Badge>
        )}
      </div>

      <div className="mt-3">
        <div className="min-w-0">
          {isLoading && refreshVersion === 0 ? (
            <p role="status" className="text-xs text-muted">
              در حال بررسی پرونده‌ها…
            </p>
          ) : refreshing ? (
            <p role="status" className="text-xs text-muted">
              در حال به‌روزرسانی نتایج تطبیق…
            </p>
          ) : isError ? (
            <div className="text-xs text-red-700">
              بررسی موارد مشابه ناموفق بود.{' '}
              <button
                type="button"
                className="underline"
                onClick={() => void refetch()}
                disabled={isFetching}
              >
                تلاش دوباره
              </button>
            </div>
          ) : matches.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line bg-surface p-3 text-xs leading-5 text-muted">
              پرونده مشابهی پیدا نشد. گزارش برای بررسی باقی می‌ماند.
            </p>
          ) : (
            <ul aria-label="پرونده‌های مشابه مسافران" className="space-y-2">
              {matches.map((match, index) => (
                <PassengerMatchCard
                  key={match.case_id}
                  index={index}
                  match={match}
                  report={report}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
