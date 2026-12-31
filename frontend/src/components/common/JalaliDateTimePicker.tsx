import { CalendarDays, X } from 'lucide-react';
import DateObject from 'react-date-object';
import persian from 'react-date-object/calendars/persian';
import persian_fa from 'react-date-object/locales/persian_fa';
import DatePicker from 'react-multi-date-picker';
import TimePicker from 'react-multi-date-picker/plugins/time_picker';

interface JalaliDateTimePickerProps {
  value: Date | null;
  onChange: (value: Date | null) => void;
  ariaLabelledBy?: string;
  ariaLabel?: string;
  describedBy?: string;
  clearLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}

export function JalaliDateTimePicker({
  value,
  onChange,
  ariaLabelledBy,
  ariaLabel,
  describedBy,
  clearLabel = 'پاک کردن',
  placeholder = 'انتخاب تاریخ و زمان',
  disabled = false,
  invalid = false,
  className = '',
}: JalaliDateTimePickerProps) {
  const dateObject = value
    ? new DateObject({ date: value, calendar: persian, locale: persian_fa })
    : null;
  const displayDate = dateObject?.format('D MMMM YYYY');
  const displayTime = dateObject?.format('HH:mm');

  return (
    <div
      dir="rtl"
      className={`flex min-h-12 items-center rounded-xl border bg-surface transition-colors focus-within:ring-4 disabled:opacity-60 ${
        invalid
          ? 'border-red-400 focus-within:border-red-500 focus-within:ring-red-500/10'
          : 'border-line focus-within:border-brand focus-within:ring-brand/10'
      } ${className}`}
    >
      <DatePicker
        value={value ?? ''}
        onChange={(date) => onChange(date ? date.toDate() : null)}
        calendar={persian}
        locale={persian_fa}
        format="D MMMM YYYY · HH:mm"
        calendarPosition="bottom-start"
        portal
        disabled={disabled}
        className="jalali-picker"
        containerClassName="min-w-0 flex-1"
        plugins={[
          <TimePicker
            key="time"
            position="bottom"
            header={false}
            hideSeconds
          />,
        ]}
        render={(_, openCalendar) => (
          <button
            type="button"
            disabled={disabled}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            aria-haspopup="dialog"
            onClick={openCalendar}
            className="flex min-h-12 w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-sm text-ink outline-none disabled:cursor-not-allowed"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
              <CalendarDays size={16} aria-hidden="true" />
            </span>
            {value ? (
              <span className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">
                <span className="truncate">{displayDate}</span>
                <span className="shrink-0 text-muted" dir="ltr">
                  {displayTime}
                </span>
              </span>
            ) : (
              <span className="flex-1 text-right font-medium text-muted">
                {placeholder}
              </span>
            )}
          </button>
        )}
      />
      {value && !disabled && (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={() => onChange(null)}
          className="me-1.5 grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted transition-colors hover:bg-page hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
