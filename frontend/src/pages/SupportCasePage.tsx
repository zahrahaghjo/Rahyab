import {
  AlertCircle,
  Headset,
  LockKeyhole,
  Send,
  UserRound,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { Badge } from '../components/common/Badge';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { PageHeader } from '../components/common/PageHeader';
import { agentCaseFixtures } from '../features/cases/agentFixtures';
import { Button } from '../components/common/Button';

interface ConversationEntry {
  id: string;
  sender: string;
  content: string;
  time: string;
}
interface InternalNote {
  id: string;
  content: string;
  author: string;
  time: string;
}

const publicFixtures: Record<string, ConversationEntry[]> = {
  'agent-case-104': [
    {
      id: 'public-104-1',
      sender: 'سارا م.',
      content: 'کوله‌پشتی مشکی‌ام را نزدیک صندلی ۱۲ جا گذاشتم. یک دفترچه سبز داخل آن است.',
      time: '08:05',
    },
    {
      id: 'public-104-2',
      sender: 'کارشناس سارا',
      content: 'ممنون از توضیحتان. گزارش را بررسی می‌کنیم و همین‌جا به شما اطلاع می‌دهیم.',
      time: '08:12',
    },
  ],
  'agent-case-101': [
    {
      id: 'public-101-1',
      sender: 'ندا ک.',
      content: 'بعد از پیاده‌شدن از خودرو متوجه شدم کوله‌پشتی مشکی‌ام نیست.',
      time: '08:42',
    },
  ],
};

const internalNoteFixtures: Record<string, InternalNote[]> = {
  'agent-case-104': [
    {
      id: 'note-104-1',
      author: 'agent-demo',
      content: 'پیش از پاسخ، گزارش راننده را برای نشانهٔ دفترچهٔ سبز بررسی کنید.',
      time: '08:20',
    },
  ],
};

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

  if (!caseItem)
    return (
      <EmptyState
        title="پرونده پیدا نشد"
        description="این پرونده در داده‌های نمونه وجود ندارد."
      />
    );

  function submitReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reply.trim()) return;
    setMessages((current) => [
      ...current,
      {
        id: `reply-${Date.now()}`,
        sender: 'کارشناس',
        content: reply.trim(),
        time: new Date().toLocaleTimeString('fa-IR', {
          hour: '2-digit',
          minute: '2-digit',
        }),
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
        time: new Date().toLocaleTimeString('fa-IR', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
    ]);
    setNote('');
  }

  return (
    <section className="space-y-5" data-testid="agent-case-page">
      <Link
        to="/agent"
        className="text-sm font-medium text-brand hover:text-brand-strong"
      >
        بازگشت به پیشخوان
      </Link>
      <PageHeader
        eyebrow="پرونده پشتیبانی"
        title={caseItem.title}
        description={`کد پیگیری ${caseItem.tracking_code} · مسافر ${caseItem.passenger_name}`}
        actions={
          <Badge tone={caseItem.status === 'closed' ? 'success' : 'info'}>
            {{ ai_handling: 'در حال بررسی هوشمند', waiting_agent: 'در انتظار کارشناس', in_progress: 'در حال پیگیری', closed: 'بسته‌شده' }[caseItem.status]}
          </Badge>
        }
      />
      <div
        role="note"
        className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900"
      >
        این صفحه نمونه نمایشی است. پاسخ‌ها و یادداشت‌ها موقت هستند و به سامانه ارسال نمی‌شوند.
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(18rem,0.8fr)]">
        <Card className="overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-bold">گفت‌وگو با مسافر</h2>
            <p className="mt-1 text-xs text-muted">
              پیام‌هایی که مسافر نیز می‌تواند ببیند.
            </p>
          </div>
          <ol
            aria-label="پیام‌های قابل مشاهده برای مسافر"
            className="flex min-h-72 flex-col gap-3 p-4 sm:p-5"
          >
            {messages.length === 0 ? (
              <li className="m-auto text-center text-sm text-muted">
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
                    {message.sender}
                    <time className="ml-auto">{message.time}</time>
                  </div>
                  <p className="mt-2 text-sm leading-6">{message.content}</p>
                </li>
              ))
            )}
          </ol>
          <form
            onSubmit={submitReply}
            className="flex items-end gap-2 border-t border-line p-4"
          >
            <label className="sr-only" htmlFor="agent-reply">
              پاسخ برای مسافر
            </label>
            <textarea
              id="agent-reply"
              value={reply}
              onChange={(event) => setReply(event.target.value)}
              placeholder="پاسخ خود را بنویسید…"
              rows={2}
              className="min-h-12 flex-1 resize-y rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-brand"
            />
            <Button type="submit" disabled={!reply.trim()}>
              <Send size={16} aria-hidden="true" />
              <span className="mr-2">ارسال پاسخ</span>
            </Button>
          </form>
        </Card>
        <div className="space-y-5">
          <Card className="p-5">
            <div className="flex items-center gap-2">
              <LockKeyhole
                size={17}
                className="text-amber-700"
                aria-hidden="true"
              />
              <h2 className="font-bold">یادداشت‌های داخلی</h2>
              <Badge tone="warning">فقط برای پشتیبانی</Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted">
              یادداشت‌ها از گفت‌وگوی مسافر جدا هستند.
            </p>
            {notes.length ? (
              <ul aria-label="یادداشت‌های داخلی" className="mt-4 space-y-3">
                {notes.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/70 p-3"
                  >
                    <div className="flex justify-between gap-2 text-xs text-muted">
                      <span className="font-semibold">{item.author}</span>
                      <time>{item.time}</time>
                    </div>
                    <p className="mt-2 text-sm leading-6">{item.content}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 rounded-xl bg-page p-3 text-sm text-muted">
                هنوز یادداشت داخلی ثبت نشده است.
              </p>
            )}
            <form onSubmit={submitNote} className="mt-4 space-y-2">
              <label
                htmlFor="internal-note"
                className="text-xs font-semibold text-ink"
              >
                افزودن یادداشت محرمانه
              </label>
              <textarea
                id="internal-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="این متن فقط برای کارشناسان پشتیبانی نمایش داده می‌شود…"
                rows={3}
                className="w-full resize-y rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-brand"
              />
              <Button type="submit" variant="secondary" disabled={!note.trim()}>
                <LockKeyhole size={15} aria-hidden="true" />
                <span className="mr-2">ثبت یادداشت</span>
              </Button>
            </form>
          </Card>
          <Card className="p-5">
            <h2 className="font-bold">خلاصه پرونده</h2>
            <dl className="mt-3 space-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted">شرح وسیله</dt>
                <dd className="mt-1 leading-6">{caseItem.description}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">کارشناس مسئول</dt>
                <dd className="mt-1 inline-flex items-center gap-2">
                  <Headset size={15} aria-hidden="true" />
                  {caseItem.assigned_operator?.username ?? 'ارجاع‌نشده'}
                </dd>
              </div>
            </dl>
            <p className="mt-4 flex items-start gap-2 border-t border-line pt-3 text-xs leading-5 text-muted">
              <AlertCircle
                size={15}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              تغییر وضعیت و ارجاع پرونده پس از آماده‌شدن رابط‌های پشتیبانی فعال می‌شود.
            </p>
          </Card>
        </div>
      </div>
    </section>
  );
}
