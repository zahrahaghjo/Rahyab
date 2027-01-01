import { CheckCircle2, LoaderCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { getApiErrorMessage } from '../../api/apiError';
import {
  useCreateFoundItemMutation,
  useGetVehiclesQuery,
} from '../../api/foundItemsApi';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { JalaliDateTimePicker } from '../../components/common/JalaliDateTimePicker';
import { SelectField } from '../../components/common/SelectField';
import type { SelectFieldOption } from '../../components/common/SelectField';
import { agentItemTypeLabels } from '../cases/agentFixtures';
import { itemTypeMeta } from '../cases/presentation';
import type { ItemType } from '../cases/types';

interface DriverReportFormProps {
  onSuccess: (trackingCode: string) => void;
}

interface FormValues {
  vehicleId: string;
  itemType: ItemType;
  description: string;
  location: string;
  privateMarker: string;
  foundAt: string;
}

type FormErrors = Partial<Record<keyof FormValues, string>>;

const fieldClass =
  'mt-1.5 min-h-12 w-full rounded-xl border border-line bg-surface px-3.5 text-sm text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10 aria-invalid:border-red-400 aria-invalid:focus:border-red-500 disabled:cursor-not-allowed disabled:opacity-60';

const requiredLabelClass =
  "after:mr-0.5 after:text-red-600 after:content-['*']";

const itemTypeOptions: SelectFieldOption[] = Object.entries(
  agentItemTypeLabels,
).map(([value, label]) => ({
  value,
  label,
  icon: itemTypeMeta[value as ItemType]?.icon,
}));

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function initialValues(): FormValues {
  return {
    vehicleId: '',
    itemType: 'bag',
    description: '',
    location: '',
    privateMarker: '',
    foundAt: new Date().toISOString(),
  };
}

function validate(values: FormValues): FormErrors {
  const errors: FormErrors = {};
  const vehicleId = values.vehicleId.trim();
  if (!vehicleId) {
    errors.vehicleId = 'وسیله نقلیه را انتخاب کنید.';
  } else if (!UUID_PATTERN.test(vehicleId)) {
    errors.vehicleId = 'وسیله نقلیه انتخاب‌شده معتبر نیست.';
  }
  if (!(values.itemType in agentItemTypeLabels)) {
    errors.itemType = 'نوع وسیله را انتخاب کنید.';
  }
  if (!values.description.trim()) {
    errors.description = 'شرح وسیله را وارد کنید.';
  }
  if (!values.location.trim()) {
    errors.location = 'محل پیدا شدن را وارد کنید.';
  } else if (values.location.trim().length > 255) {
    errors.location = 'محل پیدا شدن نباید بیشتر از ۲۵۵ نویسه باشد.';
  }
  if (!values.privateMarker.trim()) {
    errors.privateMarker = 'نشانه خصوصی را وارد کنید.';
  }
  if (!values.foundAt) {
    errors.foundAt = 'زمان پیدا شدن را وارد کنید.';
  } else if (Number.isNaN(new Date(values.foundAt).getTime())) {
    errors.foundAt = 'زمان پیدا شدن معتبر نیست.';
  }
  return errors;
}

export function DriverReportForm({ onSuccess }: DriverReportFormProps) {
  const [values, setValues] = useState<FormValues>(initialValues);
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [createFoundItem] = useCreateFoundItemMutation();
  const {
    data: vehicles = [],
    isLoading: vehiclesLoading,
    isError: vehiclesError,
    refetch: refetchVehicles,
  } = useGetVehiclesQuery();

  function updateField<K extends keyof FormValues>(
    field: K,
    value: FormValues[K],
  ) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;

    setFormError('');
    const nextErrors = validate(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    submitLock.current = true;
    setSubmitting(true);
    try {
      const vehicleId = values.vehicleId.trim();
      const result = await createFoundItem({
        vehicle_id: vehicleId,
        item_type: values.itemType,
        description: values.description.trim(),
        location: values.location.trim(),
        private_marker: values.privateMarker.trim(),
        found_at: new Date(values.foundAt).toISOString(),
      }).unwrap();
      setValues(initialValues());
      setErrors({});
      onSuccess(result.found_report.tracking_code);
    } catch (caught) {
      setFormError(getApiErrorMessage(caught));
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  const fieldError = (field: keyof FormValues) =>
    errors[field] ? (
      <span
        id={`report-${field}-error`}
        role="alert"
        className="mt-1 block text-xs text-red-700"
      >
        {errors[field]}
      </span>
    ) : null;

  return (
    <Card dir="rtl" className="p-5 sm:p-6">
      <h2 className="mb-1 text-lg font-bold">ثبت گزارش شیء پیداشده</h2>
      <p className="mb-5 text-xs leading-5 text-muted">
        همه فیلدها، از جمله وسیله نقلیه، الزامی هستند؛ فیلدهای دارای{' '}
        <span className="text-red-600">*</span> را کامل کنید.
      </p>
      <form
        dir="rtl"
        onSubmit={handleCreate}
        noValidate
        autoComplete="off"
        aria-busy={submitting}
        className="grid gap-x-4 gap-y-3.5 md:grid-cols-2"
      >
        <div className="text-sm font-medium text-ink">
          <span id="report-vehicle-label" className={requiredLabelClass}>
            وسیله نقلیه
          </span>
          <SelectField
            className="mt-1.5"
            ariaLabel="وسیله نقلیه"
            searchable
            searchPlaceholder="شماره پلاک را وارد کنید…"
            searchAriaLabel="جست‌وجوی خودرو با شماره پلاک"
            value={values.vehicleId}
            options={[
              { value: '', label: 'انتخاب وسیله نقلیه' },
              ...vehicles.map((vehicle) => ({
                value: vehicle.id,
                label: `${vehicle.model} — ${vehicle.plate_number}`,
              })),
            ]}
            disabled={
              submitting || vehiclesLoading || vehiclesError || !vehicles.length
            }
            onChange={(value) => updateField('vehicleId', value)}
          />
          {vehiclesLoading && (
            <span className="mt-1 block text-xs text-muted">
              در حال دریافت فهرست خودروها...
            </span>
          )}
          {vehiclesError && (
            <span role="alert" className="mt-1 block text-xs text-red-700">
              دریافت فهرست خودروها ناموفق بود.{' '}
              <button
                type="button"
                className="underline"
                onClick={() => void refetchVehicles()}
              >
                دوباره تلاش کنید
              </button>
            </span>
          )}
          {!vehiclesLoading && !vehiclesError && !vehicles.length && (
            <span role="alert" className="mt-1 block text-xs text-red-700">
              خودرویی ثبت نشده است؛ ابتدا خودرو را به سامانه اضافه کنید.
            </span>
          )}
          {fieldError('vehicleId')}
        </div>
        <label className="text-sm font-medium text-ink">
          <span className={requiredLabelClass}>نوع وسیله</span>
          <SelectField
            className="mt-1.5"
            ariaLabel="نوع وسیله"
            value={values.itemType}
            options={itemTypeOptions}
            disabled={submitting}
            onChange={(value) => updateField('itemType', value as ItemType)}
          />
          {fieldError('itemType')}
        </label>
        <label className="text-sm font-medium text-ink md:col-span-2">
          <span className={requiredLabelClass}>
            شرح وسیله و نشانه‌های قابل‌تشخیص
          </span>
          <textarea
            rows={3}
            required
            aria-required="true"
            value={values.description}
            disabled={submitting}
            onChange={(event) => updateField('description', event.target.value)}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={
              errors.description ? 'report-description-error' : undefined
            }
            placeholder="رنگ، اندازه، نوشته یا نشانه‌های ظاهری را بنویسید…"
            className={`${fieldClass} resize-y py-2.5 leading-6`}
          />
          {fieldError('description')}
        </label>
        <label className="text-sm font-medium text-ink">
          <span className={requiredLabelClass}>محل پیدا شدن</span>
          <input
            value={values.location}
            required
            aria-required="true"
            disabled={submitting}
            onChange={(event) => updateField('location', event.target.value)}
            aria-invalid={Boolean(errors.location)}
            aria-describedby={
              errors.location ? 'report-location-error' : undefined
            }
            placeholder="برای نمونه: صندلی عقب"
            className={fieldClass}
          />
          {fieldError('location')}
        </label>
        <div className="text-sm font-medium text-ink">
          <span id="report-foundAt-label" className={requiredLabelClass}>
            زمان پیدا شدن
          </span>
          <JalaliDateTimePicker
            className="mt-1.5"
            value={values.foundAt ? new Date(values.foundAt) : null}
            onChange={(date) =>
              updateField('foundAt', date ? date.toISOString() : '')
            }
            ariaLabelledBy="report-foundAt-label"
            clearLabel="پاک کردن زمان پیدا شدن"
            disabled={submitting}
            invalid={Boolean(errors.foundAt)}
            describedBy={errors.foundAt ? 'report-foundAt-error' : undefined}
          />
          {fieldError('foundAt')}
        </div>
        <label className="text-sm font-medium text-ink md:col-span-2">
          <span className={requiredLabelClass}>نشانه خصوصی (فقط پشتیبانی)</span>
          <input
            value={values.privateMarker}
            required
            aria-required="true"
            disabled={submitting}
            onChange={(event) =>
              updateField('privateMarker', event.target.value)
            }
            aria-invalid={Boolean(errors.privateMarker)}
            aria-describedby={
              errors.privateMarker ? 'report-privateMarker-error' : undefined
            }
            placeholder="نشانه‌ای که فقط کارشناس می‌بیند"
            autoComplete="off"
            className={fieldClass}
          />
          {fieldError('privateMarker')}
        </label>
        {formError && (
          <p role="alert" className="text-sm text-red-700 md:col-span-2">
            {formError}
          </p>
        )}
        <div className="md:col-span-2">
          <Button type="submit" disabled={submitting} aria-busy={submitting}>
            {submitting ? (
              <LoaderCircle
                className="animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2 size={16} aria-hidden="true" />
            )}
            <span className="mr-2">
              {submitting ? 'در حال ثبت گزارش…' : 'ثبت گزارش'}
            </span>
          </Button>
        </div>
      </form>
    </Card>
  );
}
