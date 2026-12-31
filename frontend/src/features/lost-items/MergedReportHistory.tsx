import { History } from 'lucide-react';

import { useGetFoundItemQuery } from '../../api/foundItemsApi';
import { Badge } from '../../components/common/Badge';
import { formatDateTime } from '../../utils/formatDate';
import { foundItemStatusLabels, foundItemStatusTones } from './agentFixtures';
import type { FoundReport } from './types';

export function MergedReportHistory({ report }: { report: FoundReport }) {
  const { data, isLoading, isError, isFetching, refetch } =
    useGetFoundItemQuery(report.found_item_id);
  const reports = data?.reports ?? [];
  const codeById = new Map(
    reports.map((item) => [item.id, item.tracking_code]),
  );

  return (
    <section
      aria-label={`سابقه گزارش‌های وسیله ${report.tracking_code}`}
      className="rounded-xl border border-line/80 bg-page/70 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-ink">
          <History size={15} aria-hidden="true" />
          سابقه گزارش‌های این وسیله
        </h3>
        {data && (
          <Badge tone={foundItemStatusTones[data.status]}>
            وضعیت مشترک: {foundItemStatusLabels[data.status]}
          </Badge>
        )}
      </div>

      {isLoading ? (
        <p role="status" className="mt-3 text-xs text-muted">
          در حال دریافت سابقه گزارش‌ها…
        </p>
      ) : isError ? (
        <div className="mt-3 text-xs text-red-700">
          دریافت سابقه گزارش‌ها ناموفق بود.{' '}
          <button
            type="button"
            className="underline disabled:opacity-60"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            تلاش دوباره
          </button>
        </div>
      ) : reports.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-line bg-surface p-3 text-xs text-muted">
          سابقه‌ای برای این وسیله ثبت نشده است.
        </p>
      ) : (
        <>
          <p className="mt-2 text-xs leading-5 text-muted">
            همه کدهای پیگیری زیر به یک وسیله واحد اشاره می‌کنند و وضعیت رزرو
            یکسانی دارند.
          </p>
          <ul
            aria-label="کدهای رهگیری گزارش‌های مرتبط"
            className="mt-2 space-y-2"
          >
            {reports.map((item) => {
              const mergedTargetCode = item.merged_into_id
                ? codeById.get(item.merged_into_id)
                : undefined;
              const isCurrent = item.tracking_code === report.tracking_code;
              return (
                <li
                  key={item.id}
                  className={`rounded-lg border p-2.5 text-xs ${
                    isCurrent
                      ? 'border-brand/40 bg-brand-tint/30'
                      : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <bdi
                        dir="ltr"
                        className="font-mono text-sm font-semibold text-brand"
                      >
                        {item.tracking_code}
                      </bdi>
                      <Badge
                        tone={item.status === 'active' ? 'success' : 'neutral'}
                      >
                        {item.status === 'active' ? 'فعال' : 'ادغام‌شده'}
                      </Badge>
                      <Badge tone={foundItemStatusTones[item.item_status]}>
                        {foundItemStatusLabels[item.item_status]}
                      </Badge>
                      {isCurrent && <Badge tone="info">گزارش فعلی</Badge>}
                    </div>
                  </div>
                  {item.status === 'merged' && (
                    <p className="mt-1 text-muted">
                      {mergedTargetCode ? (
                        <>
                          ادغام‌شده در{' '}
                          <bdi
                            dir="ltr"
                            className="font-mono font-semibold text-ink"
                          >
                            {mergedTargetCode}
                          </bdi>
                        </>
                      ) : (
                        'در گزارش دیگری ادغام شده است.'
                      )}
                    </p>
                  )}
                  <p className="mt-1 leading-5 text-muted">
                    {item.description}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {item.location} · {formatDateTime(item.found_at)}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {isFetching && !isLoading && (
        <p className="mt-2 text-[11px] text-muted">در حال به‌روزرسانی سابقه…</p>
      )}
    </section>
  );
}
