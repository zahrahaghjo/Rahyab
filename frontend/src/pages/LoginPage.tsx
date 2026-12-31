import { Navigate, useLocation } from 'react-router-dom';

import wordmark from '../assets/rahyab-wordmark-ink.svg';
import { Card } from '../components/common/Card';
import { LoadingState } from '../components/common/LoadingState';
import { LoginForm, LoginIllustration, useAuth } from '../features/auth';
import type { UserRole } from '../features/auth';

function getRedirectPath(state: unknown, role?: UserRole): string {
  if (typeof state === 'object' && state !== null && 'from' in state) {
    const from = (state as { from?: unknown }).from;
    if (
      typeof from === 'string' &&
      from.startsWith('/') &&
      !from.startsWith('//') &&
      from !== '/login'
    ) {
      const pathname = from.split(/[?#]/)[0];
      if (
        role === 'agent' &&
        (pathname === '/cases' || pathname.startsWith('/cases/'))
      ) {
        const suffix = from.slice('/cases'.length);
        return suffix ? `/agent/cases${suffix}` : '/agent';
      }
      if (
        role === 'passenger' &&
        (pathname === '/agent' || pathname.startsWith('/agent/'))
      ) {
        return '/trips';
      }
      return from;
    }
  }
  return role === 'agent' ? '/agent' : '/trips';
}

export function LoginPage() {
  const { status, user } = useAuth();
  const location = useLocation();
  const redirectTo = getRedirectPath(location.state, user?.role);

  if (status === 'checking') {
    return (
      <div className="grid min-h-screen place-items-center px-4">
        <LoadingState label="در حال بررسی وضعیت ورود..." />
      </div>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to={redirectTo} replace />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-6 sm:py-10">
      <Card className="rise-in grid w-full max-w-md overflow-hidden p-0 lg:max-w-5xl lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
        <section className="flex flex-col justify-center px-6 py-8 sm:px-10 sm:py-12 lg:px-12">
          <div className="mb-7 flex flex-col items-center gap-3 text-center">
            <div className="flex items-center gap-2">
              <img
                src="/favicon.svg"
                alt=""
                className="h-10 w-10 shrink-0 rounded-[9px] shadow-glow"
              />
              <img src={wordmark} alt="ره‌یاب" className="h-6 w-auto" />
            </div>
            <p className="text-sm text-muted">
              سامانه پیگیری اشیای جاگذاشته‌شده
            </p>
          </div>
          <LoginForm />
        </section>

        <aside
          aria-label="معرفی رهیاب"
          className="relative hidden overflow-hidden border-r border-line/70 bg-gradient-to-br from-brand-tint via-white to-brand-soft p-8 lg:flex lg:flex-col lg:items-center lg:justify-center lg:p-10"
        >
          <div
            className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-brand/10 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-24 -left-14 h-56 w-56 rounded-full bg-amber-200/30 blur-3xl"
            aria-hidden="true"
          />
          <LoginIllustration className="relative w-full max-w-[365px]" />
          <div className="relative mt-2 text-center">
            <h2 className="text-lg font-extrabold text-ink">
              پیگیری بدون سردرگمی
            </h2>
            <p className="mt-2 max-w-sm text-sm leading-7 text-muted">
              سفرها، پرونده‌ها و گفت‌وگوهایتان را یکجا و امن دنبال کنید.
            </p>
          </div>
        </aside>
      </Card>
    </div>
  );
}
