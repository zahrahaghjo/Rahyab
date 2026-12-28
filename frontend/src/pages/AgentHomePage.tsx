import { Headset, ShieldCheck } from 'lucide-react';

import { Card } from '../components/common/Card';

export function AgentHomePage() {
  return (
    <section className="space-y-6">
      <div>
        <p className="inline-flex items-center gap-2 text-sm font-semibold text-brand">
          <ShieldCheck size={17} aria-hidden="true" />
          فضای پشتیبانی
        </p>
        <h1 className="mt-2 text-2xl font-extrabold text-ink sm:text-3xl">
          پنل پشتیبانی
        </h1>
      </div>

      <Card className="flex items-start gap-4 p-5 sm:p-6">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
          <Headset size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-bold text-ink">حساب آزمایشی آماده است</h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            این صفحه برای بررسی دسترسی حساب پشتیبانی در حالت ورود آزمایشی است.
            ابزارهای صف پشتیبانی به اتصال API نیاز دارند.
          </p>
        </div>
      </Card>
    </section>
  );
}
