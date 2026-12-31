interface ApiErrorShape {
  status?: unknown;
  data?: {
    error?: {
      code?: string;
      message?: string;
    };
  };
}

const messages: Record<string, string> = {
  CASE_ALREADY_ASSIGNED: 'این پرونده هم‌اکنون به کارشناس دیگری ارجاع شده است.',
  CASE_NOT_ACTIVE: 'این پرونده دیگر قابل تغییر نیست.',
  CASE_CLOSED: 'این پرونده بسته شده است.',
  CASE_NOT_FOUND: 'این پرونده در دسترس حساب شما نیست.',
  CASE_ALREADY_RESERVED: 'برای این پرونده از قبل رزرو فعال وجود دارد.',
  VEHICLE_NOT_FOUND: 'وسیله انتخاب‌شده پیدا نشد.',
  ITEM_ALREADY_RESERVED: 'این وسیله هم‌اکنون رزرو شده است.',
  RESERVATION_NOT_ACTIVE: 'رزرو فعال نیست.',
  RESERVATION_NOT_FOUND: 'رزرو پیدا نشد.',
  RESERVATION_STATE_CONFLICT: 'وضعیت رزرو تغییر کرده است. صفحه را تازه کنید.',
  RESERVATION_CONFLICT: 'وضعیت رزرو تغییر کرده است. دوباره تلاش کنید.',
  IDEMPOTENCY_KEY_CONFLICT: 'این درخواست قبلاً با داده دیگری ثبت شده است.',
  CLIENT_MESSAGE_ID_CONFLICT: 'شناسه پیام با محتوای دیگری استفاده شده است.',
  SUMMARY_VERSION_CONFLICT:
    'خلاصه تغییر کرده است. نسخه سرور و متن شما جدا نمایش داده می‌شود.',
  SUMMARY_STALE: 'گفت‌وگو تغییر کرده است. برای ویرایش، خلاصه تازه بسازید.',
  SUMMARY_NOT_EDITABLE: 'فقط پیش‌نویس تازه قابل ویرایش یا بررسی است.',
  SUMMARY_ALREADY_EXISTS: 'خلاصه برای این پرونده وجود دارد.',
  SUMMARY_NOT_FOUND: 'خلاصه‌ای وجود ندارد.',
  SUMMARY_CASE_STATE: 'خلاصه فقط برای پرونده در حال پیگیری در دسترس است.',
  SUMMARY_ACCESS_CHANGED: 'دسترسی به پرونده تغییر کرده است.',
  SUMMARY_SOURCE_CHANGED: 'گفت‌وگو تغییر کرده است. دوباره تلاش کنید.',
  SUMMARY_CURRENT: 'این خلاصه هنوز به‌روز است.',
  SUMMARY_CONTEXT_UNAVAILABLE: 'متن کافی برای خلاصه‌سازی وجود ندارد.',
  AI_PROVIDER_ERROR: 'تولید خلاصه ناموفق بود. گفت‌وگو حفظ شد.',
  AI_TIMEOUT: 'تولید خلاصه زمان زیادی برد.',
  AI_INVALID_RESPONSE: 'پاسخ مدل قابل استفاده نبود.',
  AI_UNAVAILABLE: 'دستیار برای این پرونده فعال نیست.',
  FORBIDDEN: 'اجازه انجام این کار را ندارید.',
  UNAUTHORIZED: 'برای ادامه دوباره وارد شوید.',
  VALIDATION_ERROR: 'اطلاعات واردشده کامل یا درست نیست.',
};

export function getApiErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  return (error as ApiErrorShape).data?.error?.code;
}

export function getApiErrorMessage(
  error: unknown,
  fallback = 'درخواست انجام نشد. دوباره تلاش کنید.',
): string {
  const code = getApiErrorCode(error);
  if (code && messages[code]) return messages[code];
  const status =
    typeof error === 'object' && error !== null
      ? (error as ApiErrorShape).status
      : undefined;
  if (status === 'FETCH_ERROR' || status === 'TIMEOUT_ERROR') {
    return 'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کرده و دوباره تلاش کنید.';
  }
  if (status === 401) return messages.UNAUTHORIZED;
  if (status === 403) return messages.FORBIDDEN;
  return fallback;
}
