import type { ReactNode } from 'react';

interface ErrorStateProps {
  title?: string;
  message?: string;
  action?: ReactNode;
}

export function ErrorState({
  title = 'خطایی رخ داد',
  message = 'بارگذاری اطلاعات با خطا مواجه شد. لطفاً دوباره تلاش کنید.',
  action,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-red-200 bg-red-50/80 px-6 py-10 text-center shadow-card"
    >
      <p className="font-bold text-red-800">{title}</p>
      <p className="mt-1.5 text-sm leading-6 text-red-700">{message}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
