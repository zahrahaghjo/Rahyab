import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}

function pageNumbers(page: number, totalPages: number) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const pages = new Set([1, totalPages, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((value) => pages.add(value));
  if (page >= totalPages - 2) {
    [totalPages - 3, totalPages - 2, totalPages - 1].forEach((value) =>
      pages.add(value),
    );
  }
  return Array.from(pages)
    .filter((value) => value >= 1 && value <= totalPages)
    .sort((a, b) => a - b);
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  disabled = false,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const pages = pageNumbers(page, totalPages);

  return (
    <nav
      aria-label="صفحه‌بندی گزارش‌ها"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-xs text-muted" aria-live="polite">
        نمایش {from.toLocaleString('fa-IR')} تا {to.toLocaleString('fa-IR')} از{' '}
        {total.toLocaleString('fa-IR')} گزارش
      </p>
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-label="صفحه قبلی"
            disabled={disabled || page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="grid h-11 w-11 cursor-pointer place-items-center rounded-lg border border-line bg-surface text-ink transition-colors hover:border-brand/30 hover:bg-brand-tint hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:w-9"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          {pages.map((pageNumber, index) => (
            <span key={pageNumber} className="contents">
              {index > 0 && pageNumber - pages[index - 1] > 1 && (
                <span className="px-1 text-xs text-muted" aria-hidden="true">
                  …
                </span>
              )}
              <button
                type="button"
                aria-label={`صفحه ${pageNumber.toLocaleString('fa-IR')}`}
                aria-current={pageNumber === page ? 'page' : undefined}
                disabled={disabled}
                onClick={() => onPageChange(pageNumber)}
                className={`grid h-11 min-w-11 cursor-pointer place-items-center rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:min-w-9 ${
                  pageNumber === page
                    ? 'border-brand bg-brand text-white shadow-sm'
                    : 'border-line bg-surface text-ink hover:border-brand/30 hover:bg-brand-tint hover:text-brand'
                }`}
              >
                {pageNumber.toLocaleString('fa-IR')}
              </button>
            </span>
          ))}
          <button
            type="button"
            aria-label="صفحه بعدی"
            disabled={disabled || page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className="grid h-11 w-11 cursor-pointer place-items-center rounded-lg border border-line bg-surface text-ink transition-colors hover:border-brand/30 hover:bg-brand-tint hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:w-9"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </nav>
  );
}
