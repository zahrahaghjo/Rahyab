import {
  Check,
  Clock3,
  Eye,
  LoaderCircle,
  LockKeyhole,
  MapPin,
  Pencil,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { getApiErrorMessage } from '../../api/apiError';
import {
  useLazyGetReportDuplicatesQuery,
  useMergeReportsMutation,
  useUpdateFoundItemMutation,
  useUpdateFoundReportMutation,
} from '../../api/foundItemsApi';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { JalaliDateTimePicker } from '../../components/common/JalaliDateTimePicker';
import { Modal } from '../../components/common/Modal';
import { SelectField } from '../../components/common/SelectField';
import type { SelectFieldOption } from '../../components/common/SelectField';
import { formatDateTime } from '../../utils/formatDate';
import { agentItemTypeLabels } from '../cases/agentFixtures';
import { itemTypeMeta } from '../cases/presentation';
import { foundItemStatusLabels, foundItemStatusTones } from './agentFixtures';
import { ReportComparison } from './ReportComparison';
import type { FoundItem, FoundReport, FoundReportUpdateInput } from './types';
import type { ItemType } from '../cases/types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ReportEditValues {
  vehicleId: string;
  itemType: ItemType;
  description: string;
  location: string;
  foundAt: string;
}

type ReportEditErrors = Partial<Record<keyof ReportEditValues, string>>;

const reportItemTypeOptions: SelectFieldOption[] = Object.entries(
  agentItemTypeLabels,
).map(([value, label]) => ({
  value,
  label,
  icon: itemTypeMeta[value as ItemType]?.icon,
}));

function reportEditValues(report: FoundReport): ReportEditValues {
  return {
    vehicleId: report.vehicle_id ?? '',
    itemType: report.item_type,
    description: report.description,
    location: report.location,
    foundAt: report.found_at,
  };
}

function validateReportEdit(values: ReportEditValues): ReportEditErrors {
  const errors: ReportEditErrors = {};
  const vehicleId = values.vehicleId.trim();
  if (vehicleId && !UUID_PATTERN.test(vehicleId)) {
    errors.vehicleId = 'شناسه وسیله باید یک UUID معتبر باشد.';
  }
  if (!(values.itemType in agentItemTypeLabels)) {
    errors.itemType = 'نوع وسیله را انتخاب کنید.';
  }
  if (!values.description.trim()) {
    errors.description = 'شرح گزارش را وارد کنید.';
  }
  if (!values.location.trim()) {
    errors.location = 'محل گزارش را وارد کنید.';
  } else if (values.location.trim().length > 255) {
    errors.location = 'محل گزارش نباید بیشتر از ۲۵۵ نویسه باشد.';
  }
  if (!values.foundAt) {
    errors.foundAt = 'زمان پیدا شدن را وارد کنید.';
  } else if (Number.isNaN(new Date(values.foundAt).getTime())) {
    errors.foundAt = 'زمان پیدا شدن معتبر نیست.';
  }
  return errors;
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

export function ReportRow({
  report,
  detailsExtra,
  onUpdated,
}: {
  report: FoundReport;
  detailsExtra?: ReactNode;
  onUpdated?: (report: FoundReport) => void;
}) {
  const [updateReport] = useUpdateFoundReportMutation();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<ReportEditValues>(() =>
    reportEditValues(report),
  );
  const [validationErrors, setValidationErrors] = useState<ReportEditErrors>(
    {},
  );
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [matchesVersion, setMatchesVersion] = useState(0);
  const submitLock = useRef(false);
  const requestSeq = useRef(0);

  function updateField<K extends keyof ReportEditValues>(
    field: K,
    value: ReportEditValues[K],
  ) {
    setValues((current) => ({ ...current, [field]: value }));
    setValidationErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function openEdit() {
    setValues(reportEditValues(report));
    setValidationErrors({});
    setError('');
    setNotice('');
    setEditing(true);
  }

  function closeEdit() {
    if (submitLock.current) return;
    setEditing(false);
    setError('');
    setValidationErrors({});
    setValues(reportEditValues(report));
  }

  async function save() {
    if (submitLock.current) return;
    const nextErrors = validateReportEdit(values);
    setValidationErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setError('');
    setNotice('');
    submitLock.current = true;
    setSubmitting(true);
    const seq = ++requestSeq.current;
    try {
      const vehicleId = values.vehicleId.trim();
      const nextVehicleId = vehicleId || null;
      const description = values.description.trim();
      const location = values.location.trim();
      const foundAtUnchanged = values.foundAt === report.found_at;
      const body: FoundReportUpdateInput = {};
      if (nextVehicleId !== (report.vehicle_id ?? null)) {
        body.vehicle_id = nextVehicleId;
      }
      if (values.itemType !== report.item_type) {
        body.item_type = values.itemType;
      }
      if (description !== report.description) {
        body.description = description;
      }
      if (location !== report.location) {
        body.location = location;
      }
      if (!foundAtUnchanged) {
        body.found_at = new Date(values.foundAt).toISOString();
      }
      if (Object.keys(body).length === 0) {
        setEditing(false);
        setNotice('تغییری برای ذخیره وجود نداشت.');
        return;
      }
      const updated = await updateReport({
        reportId: report.id,
        body,
      }).unwrap();
      if (seq !== requestSeq.current) return;
      setEditing(false);
      setValues(reportEditValues(updated));
      setMatchesVersion((value) => value + 1);
      onUpdated?.(updated);
      setNotice('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.');
    } catch (caught) {
      if (seq === requestSeq.current) setError(getApiErrorMessage(caught));
    } finally {
      submitLock.current = false;
      if (seq === requestSeq.current) setSubmitting(false);
    }
  }

  const fieldError = (field: keyof ReportEditValues) =>
    validationErrors[field] ? (
      <span
        id={`report-${report.id}-edit-${field}-error`}
        role="alert"
        className="mt-1 block text-xs text-red-700"
      >
        {validationErrors[field]}
      </span>
    ) : null;

  return (
    <tbody className="block overflow-hidden rounded-2xl border border-line/80 bg-surface shadow-card md:table-row-group md:overflow-visible md:rounded-none md:border-0 md:bg-transparent md:shadow-none">
      <tr className="block md:table-row">
        <td className="block px-4 pb-1.5 pt-4 md:table-cell md:border-b md:border-line/70 md:px-3 md:py-3 md:align-top md:first:pt-3">
          <span
            className="whitespace-nowrap font-mono text-sm font-semibold text-brand md:text-[13px]"
            dir="ltr"
          >
            {report.tracking_code}
          </span>
          {report.vehicle_id && (
            <p className="mt-1 text-[11px] text-muted">
              شناسه وسیله: <bdi dir="ltr">{report.vehicle_id}</bdi>
            </p>
          )}
        </td>
        <td className="block px-4 py-1.5 md:table-cell md:min-w-[12rem] md:border-b md:border-line/70 md:px-3 md:py-3 md:align-top">
          <span className="text-xs text-muted md:hidden">شرح: </span>
          <p className="text-sm leading-6 text-muted md:text-xs md:leading-5">
            {report.description}
          </p>
        </td>
        <td className="block px-4 py-1.5 md:table-cell md:border-b md:border-line/70 md:px-3 md:py-3 md:align-top">
          <span className="text-xs text-muted md:hidden">نوع وسیله: </span>
          <span className="text-ink">
            {agentItemTypeLabels[report.item_type] ?? report.item_type}
          </span>
        </td>
        <td className="block px-4 py-1.5 md:table-cell md:border-b md:border-line/70 md:px-3 md:py-3 md:align-top">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted md:hidden">وضعیت گزارش: </span>
            <Badge tone={report.status === 'active' ? 'success' : 'neutral'}>
              {report.status === 'active' ? 'فعال' : 'ادغام‌شده'}
            </Badge>
          </div>
        </td>
        <td className="block px-4 py-1.5 md:table-cell md:border-b md:border-line/70 md:px-3 md:py-3 md:align-top">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted md:hidden">وضعیت شیء: </span>
            <Badge tone={foundItemStatusTones[report.item_status]}>
              {foundItemStatusLabels[report.item_status]}
            </Badge>
          </div>
        </td>
        <td className="block px-4 py-1.5 md:table-cell md:border-b md:border-line/70 md:px-3 md:py-3 md:align-top">
          <span className="inline-flex items-center gap-1.5 text-muted md:text-ink">
            <MapPin size={13} aria-hidden="true" className="shrink-0" />
            <span>{report.location}</span>
          </span>
        </td>
        <td className="block px-4 py-1.5 md:table-cell md:border-b md:border-line/70 md:px-3 md:py-3 md:align-top">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted md:text-ink">
            <Clock3 size={13} aria-hidden="true" className="shrink-0" />
            <span>{formatDateTime(report.found_at)}</span>
          </span>
        </td>
        <td className="block border-t border-line/70 px-4 py-3 last:pb-4 md:table-cell md:border-b md:border-t-0 md:px-3 md:py-3 md:align-top">
          <div className="flex items-center gap-1.5">
            <div className="group relative">
              <button
                type="button"
                aria-label={`نمایش جزئیات گزارش ${report.tracking_code}`}
                aria-describedby={`report-${report.id}-details-tooltip`}
                aria-haspopup="dialog"
                onClick={() => setDetailsOpen(true)}
                className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-line/70 bg-surface text-ink transition-colors hover:border-brand/30 hover:bg-brand-tint hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:h-8 md:w-8"
              >
                <Eye size={15} aria-hidden="true" />
              </button>
              <span
                id={`report-${report.id}-details-tooltip`}
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-0 z-30 mb-1.5 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-[11px] font-medium leading-none text-white opacity-0 shadow-card transition duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none"
              >
                جزئیات
              </span>
            </div>
            <div className="group relative">
              <button
                type="button"
                aria-label={`ویرایش گزارش ${report.tracking_code}`}
                aria-describedby={`report-${report.id}-edit-tooltip`}
                className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-line/70 bg-surface text-brand transition-colors hover:border-brand/30 hover:bg-brand-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60 md:h-8 md:w-8"
                disabled={submitting}
                onClick={openEdit}
              >
                <Pencil size={15} aria-hidden="true" />
              </button>
              <span
                id={`report-${report.id}-edit-tooltip`}
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-0 z-30 mb-1.5 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-[11px] font-medium leading-none text-white opacity-0 shadow-card transition duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none"
              >
                ویرایش گزارش
              </span>
            </div>
          </div>
        </td>
      </tr>
      {notice && (
        <tr className="block md:table-row">
          <td
            colSpan={8}
            className="block px-4 pb-3 md:table-cell md:px-3 md:pb-3"
          >
            <p
              role="status"
              className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-900"
            >
              {notice}
            </p>
          </td>
        </tr>
      )}
      {detailsOpen && (
        <Modal
          ariaLabel={`جزئیات گزارش ${report.tracking_code}`}
          onClose={() => setDetailsOpen(false)}
          maxWidthClassName="max-w-4xl"
        >
          <Card className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-h-[calc(100dvh-3rem)]">
            <div className="shrink-0 border-b border-line/70 px-5 py-4 pl-14 sm:px-6 sm:pl-14">
              <h2 className="text-lg font-bold">جزئیات گزارش</h2>
              <p className="mt-1 text-xs leading-5 text-muted">
                موارد مشابه، تطبیق پرونده‌ها و اطلاعات محرمانه این گزارش.
              </p>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-5 sm:p-6">
              {detailsExtra}
              <ReportComparison
                report={report}
                refreshVersion={matchesVersion}
              />
              <DuplicateMerger report={report} />
            </div>
          </Card>
        </Modal>
      )}
      {editing && (
        <Modal
          ariaLabel={`ویرایش گزارش ${report.tracking_code}`}
          onClose={closeEdit}
          closeDisabled={submitting}
        >
          <Card className="p-5 sm:p-6">
            <h2 className="mb-1 text-lg font-bold">
              ویرایش گزارش{' '}
              <bdi dir="ltr" className="font-mono text-brand">
                {report.tracking_code}
              </bdi>
            </h2>
            <p className="mb-5 text-xs leading-5 text-muted">
              فقط فیلدهای تغییرکرده ذخیره می‌شوند.
            </p>
            <form
              className="grid gap-x-4 gap-y-3.5 md:grid-cols-2"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <label className="text-sm font-medium text-ink md:col-span-2">
                شرح گزارش
                <textarea
                  autoFocus
                  aria-label={`شرح گزارش ${report.tracking_code}`}
                  aria-invalid={Boolean(validationErrors.description)}
                  aria-describedby={
                    validationErrors.description
                      ? `report-${report.id}-edit-description-error`
                      : undefined
                  }
                  disabled={submitting}
                  rows={3}
                  value={values.description}
                  onChange={(event) =>
                    updateField('description', event.target.value)
                  }
                  className="mt-1.5 min-h-12 w-full resize-y rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm leading-6 text-ink outline-none transition-colors focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed disabled:opacity-60"
                />
                {fieldError('description')}
              </label>
              <label className="text-sm font-medium text-ink">
                نوع وسیله
                <SelectField
                  className="mt-1.5"
                  ariaLabel={`نوع وسیله گزارش ${report.tracking_code}`}
                  disabled={submitting}
                  value={values.itemType}
                  options={reportItemTypeOptions}
                  onChange={(value) =>
                    updateField('itemType', value as ItemType)
                  }
                />
                {fieldError('itemType')}
              </label>
              <label className="text-sm font-medium text-ink">
                شناسه وسیله (اختیاری)
                <input
                  aria-label={`شناسه وسیله گزارش ${report.tracking_code}`}
                  aria-invalid={Boolean(validationErrors.vehicleId)}
                  aria-describedby={
                    validationErrors.vehicleId
                      ? `report-${report.id}-edit-vehicleId-error`
                      : undefined
                  }
                  dir="rtl"
                  disabled={submitting}
                  value={values.vehicleId}
                  placeholder="UUID وسیله"
                  onChange={(event) =>
                    updateField('vehicleId', event.target.value)
                  }
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-line bg-surface px-3.5 text-sm text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed disabled:opacity-60"
                />
                {fieldError('vehicleId')}
              </label>
              <label className="text-sm font-medium text-ink">
                محل پیدا شدن
                <input
                  aria-label={`محل گزارش ${report.tracking_code}`}
                  aria-invalid={Boolean(validationErrors.location)}
                  aria-describedby={
                    validationErrors.location
                      ? `report-${report.id}-edit-location-error`
                      : undefined
                  }
                  disabled={submitting}
                  value={values.location}
                  onChange={(event) =>
                    updateField('location', event.target.value)
                  }
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-line bg-surface px-3.5 text-sm text-ink outline-none transition-colors focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed disabled:opacity-60"
                />
                {fieldError('location')}
              </label>
              <div className="text-sm font-medium text-ink">
                <span id={`report-${report.id}-edit-foundAt-label`}>
                  زمان پیدا شدن
                </span>
                <JalaliDateTimePicker
                  className="mt-1.5"
                  value={values.foundAt ? new Date(values.foundAt) : null}
                  onChange={(date) =>
                    updateField('foundAt', date ? date.toISOString() : '')
                  }
                  ariaLabelledBy={`report-${report.id}-edit-foundAt-label`}
                  clearLabel={`پاک کردن زمان پیدا شدن گزارش ${report.tracking_code}`}
                  disabled={submitting}
                  invalid={Boolean(validationErrors.foundAt)}
                  describedBy={
                    validationErrors.foundAt
                      ? `report-${report.id}-edit-foundAt-error`
                      : undefined
                  }
                />
                {fieldError('foundAt')}
              </div>
              {error && (
                <p role="alert" className="text-sm text-red-700 md:col-span-2">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 md:col-span-2">
                <Button
                  type="submit"
                  className="min-h-11 px-4 text-sm"
                  disabled={submitting}
                  aria-busy={submitting}
                >
                  {submitting ? (
                    <LoaderCircle
                      className="animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  ) : (
                    <Check size={16} aria-hidden="true" />
                  )}
                  <span className="mr-1.5">
                    {submitting ? 'در حال ذخیره گزارش…' : 'ذخیره گزارش'}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11 px-4 text-sm"
                  disabled={submitting}
                  onClick={closeEdit}
                >
                  انصراف
                </Button>
              </div>
            </form>
          </Card>
        </Modal>
      )}
    </tbody>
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
