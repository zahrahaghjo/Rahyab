import { Headset, Send, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { PageHeader } from '../components/common/PageHeader';
import { agentCaseFixtures } from '../features/cases/agentFixtures';
import { AgentInternalNotesPanel } from '../features/chat/AgentInternalNotesPanel';
import type { AgentInternalNote } from '../features/chat/AgentInternalNotesPanel';
import { ReservationPanel } from '../features/reservations/ReservationPanel';

interface ConversationEntry {
  id: string;
  sender: string;
  content: string;
  time: string;
}

const publicFixtures: Record<string, ConversationEntry[]> = {
  'agent-case-104': [
    {
      id: 'public-104-1',
      sender: 'سارا م.',
      content:
        'کوله‌پشتی مشکی‌ام را نزدیک صندلی ۱۲ جا گذاشتم. یک دفترچه سبز داخل آن است.',
      time: '۰۸:۰۵',
    },
    {
      id: 'public-104-2',
      sender: 'کارشناس سارا',
      content:
        'ممنون از توضیحتان. گزارش را بررسی می‌کنیم و همین‌جا به شما اطلاع می‌دهیم.',
      time: '۰۸:۱۲',
    },
  ],
  'agent-case-101': [
    {
      id: 'public-101-1',
      sender: 'ندا ک.',
      content: 'بعد از پیاده‌شدن از خودرو متوجه شدم کوله‌پشتی مشکی‌ام نیست.',
      time: '۰۸:۴۲',
    },
  ],
};

const internalNoteFixtures: Record<string, AgentInternalNote[]> = {
  'agent-case-104': [
    {
      id: 'note-104-1',
      author: 'کارشناس نمایشی',
      content: 'پیش از پاسخ، گزارش راننده را برای نشانهٔ دفترچهٔ سبز بررسی کنید.',
      time: '۰۸:۲۰',
    },
  ],
};

const caseStatusMeta = {
  ai_handling: { label: 'در حال بررسی هوشمند', tone: 'info' },
  waiting_agent: { label: 'در انتظار کارشناس', tone: 'warning' },
  in_progress: { label: 'در حال پیگیری', tone: 'info' },
  closed: { label: 'بسته‌شده', tone: 'success' },
} as const;

function formatTime(value: string) {
  return new Intl.DateTimeFormat('fa-IR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export function SupportCasePage() {
  const { caseId } = useParams();
  const caseItem = agentCaseFixtures.find((item) => item.id === caseId);
  const [messages, setMessages] = useState(
    () => publicFixtures[caseId ?? ''] ?? [],
  );
  const [notes, setNotes] = useState(
    () => internalNoteFixtures[caseId ?? ''] ?? [],
  );
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');

  if (!caseItem) {
    return (
      <EmptyState
        title="پرونده پیدا نشد"
        description="این پرونده در داده‌های نمونه وجود ندارد."
      />
    );
  }

  const status = caseStatusMeta[caseItem.status];

  function submitReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reply.trim()) return;
    setMessages((current) => [
      ...current,
      {
        id: `reply-${Date.now()}`,
        sender: 'کارشناس',
        content: reply.trim(),
        time: formatTime(new Date().toISOString()),
      },
    ]);
    setReply('');
  }

  function submitNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!note.trim()) return;
    setNotes((current) => [
      ...current,
      {
        id: `note-${Date.now()}`,
        author: 'کارشناس',
        content: note.trim(),
        time: formatTime(new Date().toISOString()),
      },
    ]);
    setNote('');
  }

  return (
    <section className="space-y-4" data-testid="agent-case-page">
      <Link
        to="/agent"
        className="inline-flex rounded-lg text-sm font-medium text-brand hover:text-brand-strong focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
      >
        بازگشت به پیشخوان
      </Link>
      <PageHeader
        eyebrow="پرونده پشتیبانی"
        title={caseItem.title}
        description={`کد پیگیری ${caseItem.tracking_code} · مسافر ${caseItem.passenger_name}`}
        actions={<Badge tone={status.tone}>{status.label}</Badge>}
      />
      <div
        role="note"
        className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-900"
      >
        این صفحه نمونهٔ نمایشی است. پاسخ‌ها و یادداشت‌ها موقت هستند و به سامانه
        ارسال نمی‌شوند.
      </div>

      <div
        data-testid="case-workspace-grid"
        className="grid items-start gap-4 xl:h-[calc(100vh-17rem)] xl:min-h-[32rem] xl:grid-cols-[minmax(0,1.6fr)_minmax(19rem,0.82fr)] xl:grid-rows-[minmax(0,1fr)] xl:items-stretch xl:gap-5"
      >
        <Card
          data-testid="public-conversation-column"
          className="order-2 flex min-h-[30rem] flex-col overflow-hidden xl:order-1 xl:col-start-1 xl:row-start-1 xl:h-full xl:min-h-0"
        >
          <header className="shrink-0 border-b border-line px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-bold text-ink">گفت‌وگوی عمومی با مسافر</h2>
                <p className="mt-1 text-xs text-muted">
                  پیام‌های این بخش برای مسافر قابل مشاهده هستند.
                </p>
              </div>
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
            <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-t border-line/70 pt-3 text-xs text-muted">
              <div className="inline-flex items-center gap-1.5">
                <dt>شناسه پرونده:</dt>
                <dd className="font-mono font-medium text-ink" dir="ltr">
                  <bdi>{caseItem.id}</bdi>
                </dd>
              </div>
              <div className="inline-flex items-center gap-1.5">
                <dt>کد پیگیری:</dt>
                <dd className="font-mono font-semibold text-brand" dir="ltr">
                  <bdi>{caseItem.tracking_code}</bdi>
                </dd>
              </div>
              <div className="inline-flex items-center gap-1.5">
                <UserRound size={14} aria-hidden="true" />
                <dt>مسافر:</dt>
                <dd className="font-medium text-ink">
                  {caseItem.passenger_name}
                </dd>
              </div>
            </dl>
          </header>

          <ol
            aria-label="پیام‌های قابل مشاهده برای مسافر"
            data-testid="public-message-list"
            className="min-h-72 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-5 xl:min-h-0"
          >
            {messages.length === 0 ? (
              <li className="grid min-h-60 place-items-center text-center text-sm text-muted">
                هنوز پیامی ثبت نشده است.
              </li>
            ) : (
              messages.map((message) => (
                <li
                  key={message.id}
                  className="max-w-[90%] rounded-2xl border border-line bg-page/70 px-4 py-3 sm:max-w-[80%]"
                >
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <UserRound size={14} aria-hidden="true" />
                    <span>{message.sender}</span>
                    <time className="mr-auto">{message.time}</time>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-ink">
                    {message.content}
                  </p>
                </li>
              ))
            )}
          </ol>

          <form
            onSubmit={submitReply}
            className="shrink-0 border-t border-line bg-surface p-3 sm:p-4"
          >
            <div className="flex items-end gap-2">
              <label className="sr-only" htmlFor="agent-reply">
                پاسخ عمومی به مسافر
              </label>
              <textarea
                id="agent-reply"
                value={reply}
                onChange={(event) => setReply(event.target.value)}
                placeholder="پاسخ خود را بنویسید…"
                rows={2}
                className="min-h-12 min-w-0 flex-1 resize-y rounded-xl border border-line bg-page/50 px-3 py-2 text-sm leading-6 outline-none focus:border-brand focus:bg-surface focus:ring-2 focus:ring-brand/10"
              />
              <Button type="submit" disabled={!reply.trim()}>
                <Send size={16} aria-hidden="true" />
                <span className="mr-2">ارسال پاسخ</span>
              </Button>
            </div>
          </form>
        </Card>

        <aside
          data-testid="case-sidebar"
          className="contents xl:order-2 xl:col-start-2 xl:row-start-1 xl:flex xl:h-full xl:min-h-0 xl:flex-col xl:gap-4 xl:overflow-y-auto xl:overscroll-contain xl:pe-1"
        >
          <Card
            data-testid="case-summary-section"
            className="order-1 p-4 sm:p-5 xl:order-none xl:shrink-0"
          >
            <h2 className="font-bold text-ink">خلاصه پرونده</h2>
            <dl className="mt-3 space-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted">شرح وسیله</dt>
                <dd className="mt-1 leading-6">{caseItem.description}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">کارشناس مسئول</dt>
                <dd className="mt-1 inline-flex items-center gap-2">
                  <Headset size={15} aria-hidden="true" />
                  <bdi dir="ltr">
                    {caseItem.assigned_operator?.username ?? 'ارجاع‌نشده'}
                  </bdi>
                </dd>
              </div>
            </dl>
          </Card>

          <div
            data-testid="booking-handover-section"
            className="order-3 xl:order-none xl:shrink-0"
          >
            <ReservationPanel caseId={caseItem.id} />
          </div>

          <div
            data-testid="internal-notes-section"
            className="order-4 xl:order-none xl:shrink-0"
          >
            <AgentInternalNotesPanel
              notes={notes}
              draft={note}
              onDraftChange={setNote}
              onSubmit={submitNote}
            />
          </div>
        </aside>
      </div>
    </section>
  );
}
