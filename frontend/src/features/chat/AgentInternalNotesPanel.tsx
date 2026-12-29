import { ChevronDown, LockKeyhole } from 'lucide-react';
import type { FormEvent } from 'react';

import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';

export interface AgentInternalNote {
  id: string;
  content: string;
  author: string;
  time: string;
}

interface AgentInternalNotesPanelProps {
  notes: AgentInternalNote[];
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function AgentInternalNotesPanel({
  notes,
  draft,
  onDraftChange,
  onSubmit,
}: AgentInternalNotesPanelProps) {
  return (
    <Card className="overflow-hidden border-amber-200/80 bg-amber-50/30">
      <details open={notes.length > 0}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-brand sm:px-5 [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2">
            <LockKeyhole
              size={17}
              className="shrink-0 text-amber-700"
              aria-hidden="true"
            />
            <span className="font-bold text-ink">یادداشت‌های داخلی</span>
            <Badge tone="warning">فقط پشتیبانی</Badge>
            <span className="sr-only">{notes.length} یادداشت</span>
          </span>
          <ChevronDown
            size={17}
            className="shrink-0 text-muted transition-transform open:rotate-180"
            aria-hidden="true"
          />
        </summary>

        <div className="border-t border-amber-200/70 px-4 pb-4 pt-3 sm:px-5">
          <p className="text-xs leading-5 text-muted">
            این یادداشت‌ها از گفت‌وگوی مسافر جدا هستند و برای او نمایش داده
            نمی‌شوند.
          </p>
          {notes.length > 0 ? (
            <ul aria-label="یادداشت‌های داخلی" className="mt-3 space-y-2">
              {notes.map((item) => (
                <li
                  key={item.id}
                  className="rounded-xl border border-amber-200 bg-surface p-3"
                >
                  <div className="flex justify-between gap-2 text-xs text-muted">
                    <span className="font-semibold">{item.author}</span>
                    <time>{item.time}</time>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-ink">
                    {item.content}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 rounded-xl bg-surface/80 p-3 text-sm text-muted">
              هنوز یادداشت داخلی ثبت نشده است.
            </p>
          )}

          <form onSubmit={onSubmit} className="mt-4 space-y-2">
            <label
              htmlFor="internal-note"
              className="text-xs font-semibold text-ink"
            >
              افزودن یادداشت محرمانه
            </label>
            <textarea
              id="internal-note"
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              placeholder="این متن فقط برای کارشناسان پشتیبانی نمایش داده می‌شود…"
              rows={3}
              className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
            />
            <Button type="submit" variant="secondary" disabled={!draft.trim()}>
              <LockKeyhole size={15} aria-hidden="true" />
              <span className="mr-2">ثبت یادداشت</span>
            </Button>
          </form>
        </div>
      </details>
    </Card>
  );
}
