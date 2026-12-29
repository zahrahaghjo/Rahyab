import { AlertCircle, LogIn } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';

import { Button } from '../../components/common/Button';
import { useAuth } from './useAuth';

interface FieldErrors {
  username?: string;
  password?: string;
}

function getLoginErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const { status, data } = error as { status?: unknown; data?: unknown };
    let code: string | undefined;

    if (typeof data === 'object' && data !== null && 'error' in data) {
      const apiError = (data as { error?: unknown }).error;
      if (
        typeof apiError === 'object' &&
        apiError !== null &&
        'code' in apiError
      ) {
        const value = (apiError as { code?: unknown }).code;
        if (typeof value === 'string') code = value;
      }
    }

    if (code === 'INVALID_CREDENTIALS') {
      return 'نام کاربری یا رمز عبور نادرست است.';
    }
    if (code === 'CSRF_VALIDATION_FAILED') {
      return 'درخواست ورود از مبدأ نامعتبر ارسال شد. صفحه را دوباره بارگذاری کنید.';
    }
    if (status === 'FETCH_ERROR' || status === 'TIMEOUT_ERROR') {
      return 'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کرده و دوباره تلاش کنید.';
    }
    if (status === 422) {
      return 'نام کاربری و رمز عبور را بررسی کنید.';
    }
    if (typeof status === 'number' && status >= 500) {
      return 'سرور در حال حاضر پاسخ نمی‌دهد. کمی بعد دوباره تلاش کنید.';
    }
  }

  return 'ورود انجام نشد. دوباره تلاش کنید.';
}

export function LoginForm({ redirectTo }: { redirectTo: string }) {
  const navigate = useNavigate();
  const { login, isLoggingIn } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUsername = username.trim();
    const nextErrors: FieldErrors = {};

    if (!trimmedUsername) {
      nextErrors.username = 'نام کاربری را وارد کنید.';
    } else if (trimmedUsername.length > 100) {
      nextErrors.username = 'نام کاربری حداکثر ۱۰۰ کاراکتر است.';
    }
    if (!password) {
      nextErrors.password = 'رمز عبور را وارد کنید.';
    } else if (password.length > 128) {
      nextErrors.password = 'رمز عبور حداکثر ۱۲۸ کاراکتر است.';
    }

    if (nextErrors.username || nextErrors.password) {
      setFieldErrors(nextErrors);
      setServerError(null);
      return;
    }

    setFieldErrors({});
    setServerError(null);

    try {
      await login({ username: trimmedUsername, password });
      navigate(redirectTo, { replace: true });
    } catch (error) {
      setServerError(getLoginErrorMessage(error));
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      <div>
        <h1 className="text-xl font-extrabold text-ink">ورود به حساب کاربری</h1>
        <p className="mt-1.5 text-sm leading-6 text-muted">
          برای مشاهده سفرها و پیگیری پرونده‌ها وارد شوید.
        </p>
      </div>

      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs leading-6 text-red-700"
        >
          <AlertCircle size={16} className="mt-1 shrink-0" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      <div>
        <label
          htmlFor="username"
          className="mb-2 block text-sm font-semibold text-ink"
        >
          نام کاربری
        </label>
        <input
          id="username"
          name="username"
          type="text"
          autoComplete="username"
          autoFocus
          maxLength={100}
          value={username}
          onChange={(event) => {
            setUsername(event.target.value);
            if (fieldErrors.username) {
              setFieldErrors((current) => ({
                ...current,
                username: undefined,
              }));
            }
            if (serverError) setServerError(null);
          }}
          aria-invalid={fieldErrors.username ? true : undefined}
          aria-describedby={fieldErrors.username ? 'username-error' : undefined}
          className={`min-h-12 w-full rounded-xl border bg-surface px-4 py-3 text-sm text-ink transition-colors placeholder:text-muted/60 focus:outline-none focus:ring-4 ${
            fieldErrors.username
              ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
              : 'border-line hover:border-brand/40 focus:border-brand focus:ring-brand/10'
          }`}
        />
        {fieldErrors.username && (
          <p
            id="username-error"
            role="alert"
            className="mt-2 inline-flex items-center gap-1.5 text-xs text-red-600"
          >
            <AlertCircle size={14} aria-hidden="true" />
            {fieldErrors.username}
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor="password"
          className="mb-2 block text-sm font-semibold text-ink"
        >
          رمز عبور
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          maxLength={128}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            if (fieldErrors.password) {
              setFieldErrors((current) => ({
                ...current,
                password: undefined,
              }));
            }
            if (serverError) setServerError(null);
          }}
          aria-invalid={fieldErrors.password ? true : undefined}
          aria-describedby={fieldErrors.password ? 'password-error' : undefined}
          className={`min-h-12 w-full rounded-xl border bg-surface px-4 py-3 text-sm text-ink transition-colors placeholder:text-muted/60 focus:outline-none focus:ring-4 ${
            fieldErrors.password
              ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
              : 'border-line hover:border-brand/40 focus:border-brand focus:ring-brand/10'
          }`}
        />
        {fieldErrors.password && (
          <p
            id="password-error"
            role="alert"
            className="mt-2 inline-flex items-center gap-1.5 text-xs text-red-600"
          >
            <AlertCircle size={14} aria-hidden="true" />
            {fieldErrors.password}
          </p>
        )}
      </div>

      <Button type="submit" className="w-full" disabled={isLoggingIn}>
        {isLoggingIn ? (
          <>
            <span
              className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
              aria-hidden="true"
            />
            در حال ورود...
          </>
        ) : (
          <>
            <LogIn aria-hidden="true" />
            ورود
          </>
        )}
      </Button>
    </form>
  );
}
