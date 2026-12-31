import { LockKeyhole, RotateCw, ShieldAlert } from 'lucide-react';

import { useGetFoundItemQuery } from '../../api/foundItemsApi';

export function PrivateDriverClue({ foundItemId }: { foundItemId: string }) {
  const { data, isLoading, isError, refetch, isFetching } =
    useGetFoundItemQuery(foundItemId);
  const clue =
    typeof data?.private_marker === 'string' ? data.private_marker.trim() : '';

  return (
    <section
      aria-label="اطلاعات محرمانه گزارش"
      className="mt-3 rounded-xl border border-amber-300/80 bg-amber-50/70 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
          <LockKeyhole size={14} aria-hidden="true" />
          نشانه خصوصی راننده (فقط پشتیبانی)
        </h3>
        <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
          محرمانه
        </span>
      </div>
      {isLoading ? (
        <p role="status" className="mt-2 text-xs text-amber-900">
          در حال دریافت نشانه خصوصی…
        </p>
      ) : isError ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-950">
          <ShieldAlert size={13} aria-hidden="true" />
          <span>نشانه خصوصی در دسترس نیست.</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 underline disabled:opacity-60"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RotateCw size={11} aria-hidden="true" />
            تلاش دوباره
          </button>
        </div>
      ) : clue ? (
        <p className="mt-2 text-sm font-medium leading-6 text-amber-950 [overflow-wrap:anywhere]">
          {clue}
        </p>
      ) : (
        <p className="mt-2 text-xs text-amber-900">
          نشانه خصوصی برای این گزارش ثبت نشده است.
        </p>
      )}
    </section>
  );
}
