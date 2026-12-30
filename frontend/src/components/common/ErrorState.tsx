import { CircleAlert, LoaderCircle, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from './Button';

interface ErrorStateProps {
  title?: string;
  message?: string;
  action?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  isRetrying?: boolean;
}

export function ErrorState({
  title = 'خطایی رخ داد',
  message = 'بارگذاری اطلاعات با خطا مواجه شد. لطفاً دوباره تلاش کنید.',
  action,
  onRetry,
  retryLabel = 'تلاش دوباره',
  isRetrying = false,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-red-200/80 bg-gradient-to-b from-red-50/90 to-surface px-6 py-10 text-center shadow-card"
    >
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-red-100 text-red-600 ring-1 ring-inset ring-red-200/70">
        <CircleAlert size={26} aria-hidden="true" />
      </div>
      <p className="mt-4 font-bold text-red-900">{title}</p>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-red-700/80">
        {message}
      </p>
      {(onRetry || action) && (
        <div className="mt-5 flex justify-center">
          {onRetry ? (
            <Button
              variant="primary"
              className="min-w-44"
              onClick={onRetry}
              disabled={isRetrying}
              aria-busy={isRetrying}
            >
              {isRetrying ? (
                <LoaderCircle
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <RotateCw aria-hidden="true" />
              )}
              {isRetrying ? 'در حال تلاش دوباره...' : retryLabel}
            </Button>
          ) : (
            action
          )}
        </div>
      )}
    </div>
  );
}
