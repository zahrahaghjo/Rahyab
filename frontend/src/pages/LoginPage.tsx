import { Eye, EyeOff, KeyRound, Smartphone } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, type Location } from 'react-router-dom';

import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { useAuth } from '../features/auth/useAuth';
import { getRoleHomePath, roleCanAccessPath } from '../routes/authRoutes';

interface LoginErrors {
  mobile?: string;
  password?: string;
}

interface LoginLocationState {
  from?: Pick<Location, 'pathname' | 'search' | 'hash'>;
}

function isValidIranianMobileNumber(value: string): boolean {
  const normalized = value.replace(/[\s()-]/g, '');
  return /^(?:09\d{9}|\+989\d{9})$/.test(normalized);
}

export function LoginPage() {
  const { status, user, isMockAuthEnabled, login } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const routeState = location.state as LoginLocationState | null;
  const requestedLocation = routeState?.from;
  const destination = requestedLocation
    ? `${requestedLocation.pathname}${requestedLocation.search}${requestedLocation.hash}`
    : null;

  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (status === 'authenticated' && user) {
      const target =
        destination &&
        requestedLocation &&
        roleCanAccessPath(user.role, requestedLocation.pathname)
          ? destination
          : getRoleHomePath(user.role);
      navigate(target, { replace: true });
    }
  }, [destination, navigate, requestedLocation, status, user]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors: LoginErrors = {};
    if (!mobile.trim()) nextErrors.mobile = 'شماره موبایل را وارد کنید.';
    else if (!isValidIranianMobileNumber(mobile)) {
      nextErrors.mobile =
        'شماره موبایل را به‌صورت 09xxxxxxxxx یا +989xxxxxxxxx وارد کنید.';
    }
    if (!password) nextErrors.password = 'رمز عبور را وارد کنید.';

    setErrors(nextErrors);
    setSubmitError('');
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      await login({ mobile, password });
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : 'ورود انجام نشد. دوباره تلاش کنید.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleMobileChange(value: string) {
    setMobile(value);
    setErrors((current) => ({ ...current, mobile: undefined }));
    setSubmitError('');
  }

  function handlePasswordChange(value: string) {
    setPassword(value);
    setErrors((current) => ({ ...current, password: undefined }));
    setSubmitError('');
  }

  const isBusy = isSubmitting || status === 'authenticating';

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md items-center px-4 py-10">
      <section className="w-full space-y-6" aria-labelledby="login-title">
        <div className="text-center">
          <img
            src="/favicon.svg"
            alt=""
            className="mx-auto h-14 w-14 rounded-2xl shadow-glow"
          />
          <p className="mt-5 text-sm font-semibold text-brand">راه‌یاب</p>
          <h1
            id="login-title"
            className="mt-2 text-2xl font-extrabold text-ink"
          >
            ورود به حساب کاربری
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            برای پیگیری پرونده‌های اشیای گمشده وارد شوید.
          </p>
        </div>

        <Card className="p-5 sm:p-7">
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <div>
              <label
                htmlFor="mobile"
                className="mb-2 block text-sm font-semibold text-ink"
              >
                شماره موبایل
              </label>
              <div
                className={`flex min-h-12 items-center gap-3 rounded-xl border bg-white px-3 transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 ${
                  errors.mobile ? 'border-red-400' : 'border-line'
                }`}
              >
                <Smartphone
                  size={18}
                  className="shrink-0 text-muted"
                  aria-hidden="true"
                />
                <input
                  id="mobile"
                  name="mobile"
                  type="tel"
                  inputMode="tel"
                  autoComplete="username"
                  dir="ltr"
                  value={mobile}
                  onChange={(event) => handleMobileChange(event.target.value)}
                  aria-invalid={Boolean(errors.mobile)}
                  aria-describedby={errors.mobile ? 'mobile-error' : undefined}
                  placeholder="شماره موبایل"
                  className="min-w-0 flex-1 bg-transparent py-3 text-left text-sm text-ink outline-none placeholder:text-muted/70"
                />
              </div>
              {errors.mobile && (
                <p
                  id="mobile-error"
                  className="mt-1.5 text-xs text-red-700"
                  role="alert"
                >
                  {errors.mobile}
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
              <div
                className={`flex min-h-12 items-center gap-3 rounded-xl border bg-white px-3 transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 ${
                  errors.password ? 'border-red-400' : 'border-line'
                }`}
              >
                <KeyRound
                  size={18}
                  className="shrink-0 text-muted"
                  aria-hidden="true"
                />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => handlePasswordChange(event.target.value)}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={
                    errors.password ? 'password-error' : undefined
                  }
                  placeholder="رمز عبور"
                  className="min-w-0 flex-1 bg-transparent py-3 text-sm text-ink outline-none placeholder:text-muted/70"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={
                    showPassword ? 'پنهان کردن رمز عبور' : 'نمایش رمز عبور'
                  }
                  aria-pressed={showPassword}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-brand-tint hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {showPassword ? (
                    <EyeOff size={18} aria-hidden="true" />
                  ) : (
                    <Eye size={18} aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password && (
                <p
                  id="password-error"
                  className="mt-1.5 text-xs text-red-700"
                  role="alert"
                >
                  {errors.password}
                </p>
              )}
            </div>

            {submitError && (
              <p
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-sm leading-6 text-red-800"
                role="alert"
              >
                {submitError}
              </p>
            )}

            {!isMockAuthEnabled && (
              <p className="rounded-xl border border-line bg-page px-3 py-3 text-sm leading-6 text-muted">
                ورود آزمایشی غیرفعال است و API احراز هویت هنوز آماده نیست.
              </p>
            )}

            <Button type="submit" className="w-full" disabled={isBusy}>
              {isBusy ? 'در حال ورود...' : 'ورود'}
            </Button>
          </form>
        </Card>
      </section>
    </main>
  );
}
