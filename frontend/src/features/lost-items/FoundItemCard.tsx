import { Check, Clock3, LockKeyhole, MapPin, Pencil, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { getApiErrorMessage } from '../../api/apiError';
import {
  useGetReportMatchesQuery,
  useLazyGetReportDuplicatesQuery,
  useMergeReportsMutation,
  useUpdateFoundItemMutation,
  useUpdateFoundReportMutation,
} from '../../api/foundItemsApi';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { formatDateTime } from '../../utils/formatDate';
import { agentItemTypeLabels } from '../cases/agentFixtures';
import { foundItemStatusLabels, foundItemStatusTones } from './agentFixtures';
import type { FoundItem, FoundReport } from './types';

function ReportMatches({ reportId }: { reportId: string }) {
  const { data, isLoading, isError, refetch, isFetching } =
    useGetReportMatchesQuery(reportId);
  const matches = (data?.items ?? []).filter((item) => item.score > 0);
  return (
    <section
      aria-label={`موارد مشابه گزارش ${reportId}`}
      className="rounded-xl border border-line/80 bg-page/70 p-3"
    >
      <h3 className="text-sm font-bold text-ink">پرونده‌های مشابه</h3>
      {isLoading ? (
        <p className="mt-2 text-xs text-muted">در حال بررسی پرونده‌ها…</p>
      ) : isError ? (
        <div className="mt-2 text-xs text-red-700">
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
      ) : matches.length ? (
        <ul className="mt-2 space-y-2">
          {matches.map((match) => (
            <li
              key={match.case_id}
              className="rounded-lg border border-line bg-surface p-3"
            >
              <Link
                to={`/agent/cases/${match.case_id}`}
                className="text-sm font-semibold text-brand hover:text-brand-strong"
              >
                <bdi dir="ltr">{match.tracking_code}</bdi> · {match.title}
              </Link>
              <p className="mt-1 text-xs leading-5 text-muted">
                {match.passenger_username} · امتیاز {match.score} ·{' '}
                {match.reasons.map((reason) => reason.message).join('؛ ')}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs leading-5 text-muted">
          پرونده مشابهی پیدا نشد. گزارش برای بررسی باقی می‌ماند.
        </p>
      )}
    </section>
  );
}

function DuplicateMerger({ report }: { report: FoundReport }) {
  const [loadDuplicates, duplicates] = useLazyGetReportDuplicatesQuery();
  const [mergeReports, mergeState] = useMergeReportsMutation();
  const [targetCode, setTargetCode] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleMerge() {
    if (!targetCode || !reason.trim()) return;
    setError('');
    setNotice('');
    try {
      const result = await mergeReports({
        source_tracking_code: report.tracking_code,
        target_tracking_code: targetCode,
        reason: reason.trim(),
      }).unwrap();
      setNotice(
        `گزارش‌ها در مورد ${result.canonical_tracking_code} ادغام شدند. کدها: ${result.tracking_codes.join('، ')}`,
      );
      setTargetCode('');
      setReason('');
      await loadDuplicates(report.id);
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  if (report.status !== 'active') {
    return (
      <p className="text-xs text-muted">
        این گزارش در گزارش دیگری ادغام شده است.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <Button
        variant="ghost"
        className="min-h-9 px-2 text-xs"
        disabled={duplicates.isFetching}
        onClick={() => {
          setError('');
          void loadDuplicates(report.id);
        }}
      >
        بررسی گزارش‌های تکراری
      </Button>
      {duplicates.isError && (
        <p role="alert" className="text-xs text-red-700">
          {getApiErrorMessage(duplicates.error)}
        </p>
      )}
      {duplicates.data && (
        <div className="space-y-2 rounded-xl border border-line bg-page/60 p-3">
          {duplicates.data.candidates.length === 0 ? (
            <p className="text-xs text-muted">گزارش تکراری پیدا نشد.</p>
          ) : (
            <>
              <label className="block text-xs text-muted">
                گزارش مقصد ادغام
                <select
                  aria-label={`گزارش مقصد برای ${report.tracking_code}`}
                  value={targetCode}
                  onChange={(event) => setTargetCode(event.target.value)}
                  className="mt-1 min-h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink"
                >
                  <option value="">انتخاب گزارش</option>
                  {duplicates.data.candidates.map((candidate) => (
                    <option
                      key={candidate.report.id}
                      value={candidate.report.tracking_code}
                    >
                      {candidate.report.tracking_code} — امتیاز{' '}
                      {candidate.score}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-muted">
                دلیل ادغام (الزامی)
                <textarea
                  aria-label={`دلیل ادغام ${report.tracking_code}`}
                  rows={2}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink"
                />
              </label>
              <Button
                variant="secondary"
                disabled={mergeState.isLoading || !targetCode || !reason.trim()}
                onClick={() => void handleMerge()}
              >
                ادغام گزارش‌ها
              </Button>
            </>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="text-xs text-emerald-800">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function ReportRow({ report }: { report: FoundReport }) {
  const [updateReport, updateState] = useUpdateFoundReportMutation();
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState(report.description);
  const [location, setLocation] = useState(report.location);
  const [error, setError] = useState('');

  async function save() {
    if (!description.trim() || !location.trim()) return;
    setError('');
    try {
      await updateReport({
        reportId: report.id,
        body: { description: description.trim(), location: location.trim() },
      }).unwrap();
      setEditing(false);
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  return (
    <div className="rounded-xl border border-line bg-surface/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="font-mono font-semibold text-brand" dir="ltr">
            {report.tracking_code}
          </span>
          <Badge tone={report.status === 'active' ? 'success' : 'neutral'}>
            {report.status === 'active' ? 'فعال' : 'ادغام‌شده'}
          </Badge>
        </div>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs text-brand"
          onClick={() => setEditing((value) => !value)}
        >
          {editing ? (
            <X size={13} aria-hidden="true" />
          ) : (
            <Pencil size={13} aria-hidden="true" />
          )}
          {editing ? 'بستن ویرایش' : 'ویرایش گزارش'}
        </button>
      </div>
      {editing ? (
        <div className="mt-2 space-y-2">
          <textarea
            aria-label={`شرح گزارش ${report.tracking_code}`}
            rows={2}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm"
          />
          <input
            aria-label={`محل گزارش ${report.tracking_code}`}
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            className="min-h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
          />
          {error && (
            <p role="alert" className="text-xs text-red-700">
              {error}
            </p>
          )}
          <Button
            variant="secondary"
            className="min-h-9 px-3 text-xs"
            disabled={
              updateState.isLoading || !description.trim() || !location.trim()
            }
            onClick={() => void save()}
          >
            <Check size={14} aria-hidden="true" />
            ذخیره گزارش
          </Button>
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm leading-6 text-muted">
            {report.description}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <MapPin size={13} aria-hidden="true" />
              {report.location}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock3 size={13} aria-hidden="true" />
              {formatDateTime(report.found_at)}
            </span>
          </p>
        </>
      )}
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <ReportMatches reportId={report.id} />
        <div className="space-y-2">
          <DuplicateMerger report={report} />
        </div>
      </div>
    </div>
  );
}

export function FoundItemCard({ item }: { item: FoundItem }) {
  const [updateItem, updateState] = useUpdateFoundItemMutation();
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState(item.description);
  const [location, setLocation] = useState(item.location);
  const [privateMarker, setPrivateMarker] = useState(item.private_marker);
  const [error, setError] = useState('');

  async function save() {
    if (!description.trim() || !location.trim() || !privateMarker.trim())
      return;
    setError('');
    try {
      await updateItem({
        itemId: item.id,
        body: {
          description: description.trim(),
          location: location.trim(),
          private_marker: privateMarker.trim(),
        },
      }).unwrap();
      setEditing(false);
    } catch (caught) {
      setError(getApiErrorMessage(caught));
    }
  }

  return (
    <Card className="relative overflow-hidden p-4 md:p-5">
      <span
        className="absolute inset-y-0 right-0 w-1 bg-brand"
        aria-hidden="true"
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-bold text-ink">
              {agentItemTypeLabels[item.item_type]}
            </h2>
            <Badge tone={foundItemStatusTones[item.status]}>
              {foundItemStatusLabels[item.status]}
            </Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-muted">
            {item.description}
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <MapPin size={14} aria-hidden="true" />
              {item.location}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock3 size={14} aria-hidden="true" />
              {formatDateTime(item.found_at)}
            </span>
            <span className="inline-flex items-center gap-1 text-amber-800">
              <LockKeyhole size={13} aria-hidden="true" />
              نشانه خصوصی (فقط پشتیبانی): {item.private_marker}
            </span>
          </p>
        </div>
        <Button
          variant="ghost"
          className="min-h-9 px-3 text-xs"
          onClick={() => setEditing((value) => !value)}
        >
          {editing ? (
            <X size={14} aria-hidden="true" />
          ) : (
            <Pencil size={14} aria-hidden="true" />
          )}
          {editing ? 'بستن ویرایش' : 'ویرایش وسیله'}
        </Button>
      </div>

      {editing && (
        <div className="mt-3 space-y-2 rounded-xl border border-line bg-page/60 p-3">
          <label className="block text-xs text-muted">
            شرح وسیله
            <textarea
              aria-label="شرح ویرایش وسیله"
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs text-muted">
            محل پیدا شدن
            <input
              aria-label="محل ویرایش وسیله"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              className="mt-1 min-h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
            />
          </label>
          <label className="block text-xs text-muted">
            نشانه خصوصی
            <input
              aria-label="نشانه خصوصی ویرایش وسیله"
              value={privateMarker}
              onChange={(event) => setPrivateMarker(event.target.value)}
              className="mt-1 min-h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
            />
          </label>
          {error && (
            <p role="alert" className="text-xs text-red-700">
              {error}
            </p>
          )}
          <Button
            variant="secondary"
            className="min-h-9 px-3 text-xs"
            disabled={
              updateState.isLoading ||
              !description.trim() ||
              !location.trim() ||
              !privateMarker.trim()
            }
            onClick={() => void save()}
          >
            <Check size={14} aria-hidden="true" />
            ذخیره وسیله
          </Button>
        </div>
      )}

      <div className="mt-4 space-y-3 border-t border-line/70 pt-4">
        {item.reports.map((report) => (
          <ReportRow key={report.id} report={report} />
        ))}
      </div>
    </Card>
  );
}
