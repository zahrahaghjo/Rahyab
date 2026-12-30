import { Headset, Send, UserRound } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import {
  useClaimCaseMutation,
  useGetCaseByIdQuery,
  useGetCaseMessagesQuery,
  useGetInternalNotesQuery,
  useAddInternalNoteMutation,
  useSendAgentMessageMutation,
} from '../api/casesApi';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { PageHeader } from '../components/common/PageHeader';
import { useAuth } from '../features/auth';
import { AgentInternalNotesPanel } from '../features/chat/AgentInternalNotesPanel';
import type { AgentInternalNote } from '../features/chat/AgentInternalNotesPanel';
import type { CaseMessage } from '../features/chat/types';
import { useRealtimeEvent, useRealtimeResync } from '../features/realtime';
import { ReservationPanel } from '../features/reservations/ReservationPanel';

interface ConversationEntry {
  id: string;
  sender: string;
  content: string;
  time: string;
  createdAt: string;
  clientMessageId?: string | null;
}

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

function senderLabel(role: string, passengerName?: string) {
  if (role === 'agent') return 'کارشناس';
  if (role === 'passenger') return passengerName ?? 'مسافر';
  if (role === 'assistant') return 'دستیار هوشمند';
  return 'سامانه';
}

function toConversationEntry(
  message: CaseMessage,
  passengerName?: string,
): ConversationEntry {
  return {
    id: message.id,
    sender: senderLabel(message.role, passengerName),
    content: message.content,
    time: formatTime(message.created_at),
    createdAt: message.created_at,
    clientMessageId: message.client_message_id,
  };
}

function mergeConversationEntries(
  current: ConversationEntry[],
  incoming: ConversationEntry[],
) {
  const result = [...current];
  for (const entry of incoming) {
    const index = result.findIndex(
      (item) =>
        item.id === entry.id ||
        (item.clientMessageId &&
          entry.clientMessageId &&
          item.clientMessageId === entry.clientMessageId),
    );
    if (index === -1) {
      result.push(entry);
    } else {
      const existing = result[index];
      const existingOptimistic = existing.id.startsWith('optimistic-');
      const incomingOptimistic = entry.id.startsWith('optimistic-');
      if (!incomingOptimistic || existingOptimistic) {
        result[index] = entry;
      }
    }
  }
  return result;
}

function mergeNotes(
  current: AgentInternalNote[],
  incoming: AgentInternalNote[],
) {
  const result = [...current];
  for (const entry of incoming) {
    const index = result.findIndex((item) => item.id === entry.id);
    if (index === -1) {
      result.push(entry);
    } else if (
      !entry.id.startsWith('optimistic-') ||
      result[index].id.startsWith('optimistic-')
    ) {
      result[index] = entry;
    }
  }
  return result;
}

export function SupportCasePage() {
  const { caseId } = useParams();
  const { user } = useAuth();
  const caseQuery = useGetCaseByIdQuery(caseId ?? '', { skip: !caseId });
  const messagesQuery = useGetCaseMessagesQuery(
    { caseId: caseId ?? '', page: 1, page_size: 100 },
    { skip: !caseId },
  );
  const notesQuery = useGetInternalNotesQuery(
    { caseId: caseId ?? '', page: 1, page_size: 100 },
    { skip: !caseId },
  );
  const [sendReply, { isLoading: sendingReply }] = useSendAgentMessageMutation();
  const [addNoteApi] = useAddInternalNoteMutation();
  const [claimCase, { isLoading: claiming }] = useClaimCaseMutation();

  const [localMessages, setLocalMessages] = useState<ConversationEntry[]>([]);
  const [localNotes, setLocalNotes] = useState<AgentInternalNote[]>([]);
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [actionError, setActionError] = useState('');

  const caseItem = caseQuery.data;
  const passengerName = caseItem?.passenger?.username;

  const queryMessages = useMemo(
    () =>
      (messagesQuery.data?.items ?? []).map((message) =>
        toConversationEntry(message, passengerName),
      ),
    [messagesQuery.data, passengerName],
  );

  const queryNotes = useMemo(
    () =>
      (notesQuery.data?.items ?? []).map((item) => ({
        id: item.id,
        content: item.content,
        author: item.author_username,
        time: formatTime(item.created_at),
      })),
    [notesQuery.data],
  );

  const messages = useMemo(
    () => mergeConversationEntries(localMessages, queryMessages),
    [localMessages, queryMessages],
  );
  const notes = useMemo(
    () => mergeNotes(localNotes, queryNotes),
    [localNotes, queryNotes],
  );

  useRealtimeEvent((event) => {
    if (
      event.event_type !== 'message.created' ||
      event.case_id !== caseId
    ) {
      return;
    }
    if (event.message.visibility === 'internal') {
      setLocalNotes((current) =>
        mergeNotes(current, [
          {
            id: event.message.id,
            content: event.message.content,
            author: 'کارشناس',
            time: formatTime(event.message.created_at),
          },
        ]),
      );
      void notesQuery.refetch();
      return;
    }
    setLocalMessages((current) =>
      mergeConversationEntries(current, [
        toConversationEntry(event.message, passengerName),
      ]),
    );
  });

  useRealtimeResync(() => {
    void messagesQuery.refetch();
    void notesQuery.refetch();
    void caseQuery.refetch();
  });

  const sortedMessages = useMemo(
    () =>
      [...messages].sort(
        (left, right) =>
          new Date(left.createdAt).getTime() -
          new Date(right.createdAt).getTime(),
      ),
    [messages],
  );

  if (!caseId) {
    return (
      <EmptyState
        title="پرونده پیدا نشد"
        description="شناسه پرونده در نشانی وجود ندارد."
      />
    );
  }

  if (caseQuery.isLoading) {
    return <LoadingState label="در حال بارگذاری پرونده..." />;
  }

  if (caseQuery.isError) {
    return (
      <ErrorState
        title="بارگذاری پرونده ناموفق بود"
        message="دریافت اطلاعات این پرونده با خطا مواجه شد."
        onRetry={() => void caseQuery.refetch()}
        isRetrying={caseQuery.isFetching}
      />
    );
  }

  if (!caseItem) {
    return (
      <EmptyState
        title="پرونده پیدا نشد"
        description="این پرونده در سامانه وجود ندارد."
      />
    );
  }

  const status =
    caseStatusMeta[caseItem.status] ?? caseStatusMeta.ai_handling;
  const canClaim =
    !caseItem.assigned_operator &&
    (caseItem.status === 'waiting_agent' || caseItem.status === 'ai_handling');

  async function submitClaim() {
    if (!caseId || !canClaim) return;
    setActionError('');
    try {
      await claimCase({
        caseId,
        idempotency_key: crypto.randomUUID(),
      }).unwrap();
    } catch {
      setActionError('برعهده گرفتن پرونده ناموفق بود. دوباره تلاش کنید.');
    }
  }

  async function submitReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = reply.trim();
    if (!content || !caseId) return;
    const clientMessageId = crypto.randomUUID();
    const optimistic: ConversationEntry = {
      id: `optimistic-${clientMessageId}`,
      sender: 'کارشناس',
      content,
      time: formatTime(new Date().toISOString()),
      createdAt: new Date().toISOString(),
      clientMessageId,
    };
    setActionError('');
    setLocalMessages((current) =>
      mergeConversationEntries(current, [optimistic]),
    );
    setReply('');
    try {
      const saved = await sendReply({
        caseId,
        content,
        client_message_id: clientMessageId,
      }).unwrap();
      setLocalMessages((current) =>
        mergeConversationEntries(
          current.filter((item) => item.id !== optimistic.id),
          [toConversationEntry(saved, passengerName)],
        ),
      );
    } catch {
      setLocalMessages((current) =>
        current.filter((item) => item.id !== optimistic.id),
      );
      setReply(content);
      setActionError('ارسال پاسخ ناموفق بود؛ متن شما حفظ شد.');
    }
  }

  async function submitNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = note.trim();
    if (!content || !caseId) return;
    const clientMessageId = crypto.randomUUID();
    const optimistic: AgentInternalNote = {
      id: `optimistic-${clientMessageId}`,
      author: user?.username ?? 'کارشناس',
      content,
      time: formatTime(new Date().toISOString()),
    };
    setActionError('');
    setLocalNotes((current) => mergeNotes(current, [optimistic]));
    setNote('');
    try {
      const saved = await addNoteApi({
        caseId,
        content,
        client_message_id: clientMessageId,
      }).unwrap();
      setLocalNotes((current) =>
        mergeNotes(
          current.filter((item) => item.id !== optimistic.id),
          [
            {
              id: saved.id,
              author: saved.author_username,
              content: saved.content,
              time: formatTime(saved.created_at),
            },
          ],
        ),
      );
    } catch {
      setLocalNotes((current) =>
        current.filter((item) => item.id !== optimistic.id),
      );
      setNote(content);
      setActionError('ثبت یادداشت ناموفق بود؛ متن شما حفظ شد.');
    }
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
        description={`کد پیگیری ${caseItem.tracking_code} · مسافر ${caseItem.passenger?.username ?? '—'}`}
        actions={
          <div className="flex items-center gap-2">
            {canClaim && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => void submitClaim()}
                disabled={claiming}
              >
                <Headset size={16} aria-hidden="true" />
                <span className="mr-2">برعهده گرفتن پرونده</span>
              </Button>
            )}
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
        }
      />

      {actionError && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {actionError}
        </p>
      )}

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
                  {caseItem.passenger?.username ?? '—'}
                </dd>
              </div>
            </dl>
          </header>

          <ol
            aria-label="پیام‌های قابل مشاهده برای مسافر"
            data-testid="public-message-list"
            className="min-h-72 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-5 xl:min-h-0"
          >
            {sortedMessages.length === 0 ? (
              <li className="grid min-h-60 place-items-center text-center text-sm text-muted">
                هنوز پیامی ثبت نشده است.
              </li>
            ) : (
              sortedMessages.map((message) => (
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
              <Button type="submit" disabled={!reply.trim() || sendingReply}>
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
