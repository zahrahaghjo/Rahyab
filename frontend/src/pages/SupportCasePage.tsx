import {
  ArrowLeftRight,
  Headset,
  LoaderCircle,
  Send,
  UserRound,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { useParams } from 'react-router-dom';

import { BackLink } from '../components/common/BackLink';

import { getApiErrorCode, getApiErrorMessage } from '../api/apiError';
import {
  useAssignCaseMutation,
  useClaimCaseMutation,
  useCreateInternalNoteMutation,
  useGetAgentCaseQuery,
  useGetAgentsQuery,
  useGetCaseHistoryQuery,
  useGetCaseMatchesQuery,
  useGetInternalNotesQuery,
  useGetSupportMessagesQuery,
  useSendAgentReplyMutation,
} from '../api/supportCasesApi';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Card } from '../components/common/Card';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { PageHeader } from '../components/common/PageHeader';
import { SelectField } from '../components/common/SelectField';
import { useScopedDraft } from '../hooks/useScopedDraft';
import { useAuth } from '../features/auth';
import type { AgentCaseDetail } from '../features/cases/types';
import { useRealtimeEvent, useRealtimeResync } from '../features/realtime';
import { AgentInternalNotesPanel } from '../features/chat/AgentInternalNotesPanel';
import type { AgentInternalNote } from '../features/chat/AgentInternalNotesPanel';
import { ReservationPanel } from '../features/reservations/ReservationPanel';
import { SupportSummaryPanel } from '../features/summaries/SupportSummaryPanel';
import { formatDateTime, formatTime } from '../utils/formatDate';

const caseStatusMeta = {
  ai_handling: { label: 'در حال بررسی هوشمند', tone: 'info' },
  waiting_agent: { label: 'در انتظار کارشناس', tone: 'warning' },
  in_progress: { label: 'در حال پیگیری', tone: 'brand' },
  closed: { label: 'بسته‌شده', tone: 'neutral' },
} as const;

const roleLabels: Record<string, string> = {
  passenger: 'مسافر',
  agent: 'کارشناس',
  assistant: 'دستیار هوشمند',
  system: 'سامانه',
};

const eventLabels: Record<string, string> = {
  case_claimed: 'ارجاع پرونده به کارشناس',
  case_assigned: 'تخصیص کارشناس',
  case_reassigned: 'تغییر کارشناس مسئول',
  case_escalated: 'ارجاع به پشتیبانی',
  case_closed_without_handover: 'بستن پرونده بدون تحویل',
  reservation_created: 'ثبت رزرو',
  reservation_cancelled: 'لغو رزرو',
  reservation_cancelled_on_case_close: 'لغو رزرو هنگام بستن پرونده',
  reservation_delivered: 'ثبت تحویل وسیله',
};

function displayEventType(type: string) {
  return eventLabels[type] ?? type;
}

export function SupportCasePage() {
  const { caseId } = useParams();
  const { user } = useAuth();
  const [stableCase, setStableCase] = useState<AgentCaseDetail | undefined>();

  const caseQuery = useGetAgentCaseQuery(caseId ?? '', {
    skip: !caseId,
    pollingInterval: caseId ? 1500 : 0,
  });
  const messagesQuery = useGetSupportMessagesQuery(
    { caseId: caseId ?? '' },
    { skip: !caseId, pollingInterval: caseId ? 1500 : 0 },
  );
  const notesQuery = useGetInternalNotesQuery(
    { caseId: caseId ?? '' },
    { skip: !caseId, pollingInterval: caseId ? 1500 : 0 },
  );

  const caseItem = stableCase ?? caseQuery.data;
  const isAssignedToMe =
    !!caseItem &&
    !!user &&
    user.role === 'agent' &&
    caseItem.assigned_operator?.id === user.id;
  const canWrite = isAssignedToMe && caseItem?.status !== 'closed';
  const isClaimable =
    !!caseItem &&
    caseItem.assigned_operator === null &&
    (caseItem.status === 'ai_handling' || caseItem.status === 'waiting_agent');

  const historyQuery = useGetCaseHistoryQuery(
    { caseId: caseId ?? '' },
    {
      skip: !caseId || !isAssignedToMe,
      pollingInterval: isAssignedToMe ? 2000 : 0,
    },
  );
  const matchesQuery = useGetCaseMatchesQuery(caseId ?? '', {
    skip: !caseId || !isAssignedToMe,
  });
  const agentsQuery = useGetAgentsQuery(undefined, {
    skip: !isAssignedToMe || caseItem?.status === 'closed',
  });

  const [claimCase, claimState] = useClaimCaseMutation();
  const [assignCase, assignState] = useAssignCaseMutation();
  const [sendReply, sendReplyState] = useSendAgentReplyMutation();
  const [createNote, createNoteState] = useCreateInternalNoteMutation();

  const [replyDraft, setReplyDraft, clearReplyDraft] = useScopedDraft(
    user?.id,
    `case:${caseId ?? ''}:reply`,
  );
  const [noteDraft, setNoteDraft, clearNoteDraft] = useScopedDraft(
    user?.id,
    `case:${caseId ?? ''}:note`,
  );
  const [assignReason, setAssignReason, clearAssignReason] = useScopedDraft(
    user?.id,
    `case:${caseId ?? ''}:assign-reason`,
  );
  const [targetAgentId, setTargetAgentId] = useState('');
  const [replyError, setReplyError] = useState('');
  const [noteError, setNoteError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const claimKey = useRef<string | null>(null);
  const assignKey = useRef<string | null>(null);

  useEffect(() => {
    const latest = caseQuery.data;
    if (!latest) return;
    // Polling can deliver an older read after a newer response. Keep the newer revision.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStableCase((previous) => {
      if (!previous || previous.id !== latest.id) return latest;
      return latest.revision >= previous.revision ? latest : previous;
    });
  }, [caseQuery.data]);

  const messages = useMemo(() => {
    const items = messagesQuery.data?.items ?? [];
    const unique = new Map(items.map((item) => [item.id, item]));
    return [...unique.values()].sort(
      (left, right) =>
        new Date(left.created_at).getTime() -
          new Date(right.created_at).getTime() ||
        left.id.localeCompare(right.id),
    );
  }, [messagesQuery.data]);

  const notes: AgentInternalNote[] = useMemo(
    () =>
      (notesQuery.data?.items ?? []).map((note) => ({
        id: note.id,
        content: note.content,
        author: note.author_username ?? 'کارشناس',
        time: formatDateTime(note.created_at),
      })),
    [notesQuery.data],
  );

  useRealtimeEvent((event) => {
    if (!caseId || event.case_id !== caseId) return;
    if (event.event_type === 'message.created') {
      if (event.message.visibility === 'internal') {
        void notesQuery.refetch();
      } else {
        void messagesQuery.refetch();
      }
      return;
    }
    void caseQuery.refetch();
    if (isAssignedToMe) void historyQuery.refetch();
  });

  useRealtimeResync(() => {
    void caseQuery.refetch();
    void messagesQuery.refetch();
    void notesQuery.refetch();
    if (isAssignedToMe) void historyQuery.refetch();
  });

  if (!caseId) {
    return (
      <EmptyState
        title="پرونده پیدا نشد"
        description="نشانی پرونده درست نیست."
      />
    );
  }

  if (caseQuery.isLoading && !caseItem) {
    return (
      <section className="space-y-4">
        <BackLink to="/agent">بازگشت به پیشخوان</BackLink>
        <LoadingState label="در حال دریافت پرونده..." />
      </section>
    );
  }

  if (caseQuery.isError && !caseItem) {
    const status =
      typeof caseQuery.error === 'object' &&
      caseQuery.error !== null &&
      'status' in caseQuery.error
        ? caseQuery.error.status
        : undefined;
    const missing =
      status === 404 || getApiErrorCode(caseQuery.error) === 'CASE_NOT_FOUND';
    return (
      <section className="space-y-4">
        <BackLink to="/agent">بازگشت به پیشخوان</BackLink>
        {missing ? (
          <EmptyState
            title="پرونده پیدا نشد"
            description="این پرونده در دسترس حساب شما نیست."
          />
        ) : (
          <ErrorState
            title="دریافت پرونده ناموفق بود"
            message={getApiErrorMessage(caseQuery.error)}
            onRetry={() => void caseQuery.refetch()}
            isRetrying={caseQuery.isFetching}
          />
        )}
      </section>
    );
  }

  if (!caseItem) {
    return (
      <EmptyState
        title="پرونده پیدا نشد"
        description="این پرونده در دسترس حساب شما نیست."
      />
    );
  }

  const status = caseStatusMeta[caseItem.status];

  async function handleClaim() {
    if (!caseId) return;
    setActionError('');
    setActionNotice('');
    claimKey.current ??= crypto.randomUUID();
    try {
      await claimCase({
        caseId,
        idempotency_key: claimKey.current,
      }).unwrap();
      claimKey.current = null;
      setActionNotice('پرونده به شما ارجاع شد و وضعیت آن در حال پیگیری است.');
    } catch (caught) {
      setActionError(getApiErrorMessage(caught));
    }
  }

  async function handleAssign(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!caseId || !targetAgentId || !assignReason.trim()) return;
    setActionError('');
    setActionNotice('');
    assignKey.current ??= crypto.randomUUID();
    try {
      await assignCase({
        caseId,
        agent_id: targetAgentId,
        reason: assignReason.trim(),
        idempotency_key: assignKey.current,
      }).unwrap();
      assignKey.current = null;
      clearAssignReason();
      setTargetAgentId('');
      setActionNotice('کارشناس مسئول تغییر کرد.');
    } catch (caught) {
      setActionError(getApiErrorMessage(caught));
    }
  }

  async function handleReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!caseId || !replyDraft.trim() || !canWrite) return;
    setReplyError('');
    try {
      await sendReply({
        caseId,
        content: replyDraft.trim(),
        client_message_id: crypto.randomUUID(),
      }).unwrap();
      clearReplyDraft();
    } catch (caught) {
      setReplyError(getApiErrorMessage(caught));
    }
  }

  async function handleNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!caseId || !noteDraft.trim() || !canWrite) return;
    setNoteError('');
    try {
      await createNote({
        caseId,
        content: noteDraft.trim(),
        client_message_id: crypto.randomUUID(),
      }).unwrap();
      clearNoteDraft();
    } catch (caught) {
      setNoteError(getApiErrorMessage(caught));
    }
  }

  const replySubmitting = sendReplyState.isLoading;
  const noteSubmitting = createNoteState.isLoading;

  return (
    <section className="space-y-4" data-testid="agent-case-page">
      <BackLink to="/agent">بازگشت به پیشخوان</BackLink>
      <PageHeader
        eyebrow="پرونده پشتیبانی"
        title={caseItem.title}
        titleAccessory={<Badge tone={status.tone}>{status.label}</Badge>}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>کد پیگیری</span>
            <bdi dir="ltr" className="font-mono font-semibold text-brand">
              {caseItem.tracking_code}
            </bdi>
            <span aria-hidden="true">·</span>
            <span>مسافر {caseItem.passenger.username}</span>
          </span>
        }
        actions={
          isClaimable ? (
            <Button
              onClick={() => void handleClaim()}
              disabled={claimState.isLoading}
            >
              {claimState.isLoading && (
                <LoaderCircle
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              )}
              ارجاع به من
            </Button>
          ) : undefined
        }
      />

      {actionNotice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {actionNotice}
        </p>
      )}
      {actionError && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {actionError}
        </p>
      )}
      {!isAssignedToMe && caseItem.status !== 'closed' && (
        <div
          role="note"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900"
        >
          فقط کارشناس مسئول می‌تواند پاسخ دهد یا رزرو و تحویل را ثبت کند.
          پیش‌نویس‌های شما برای این حساب و پرونده حفظ می‌شوند.
        </div>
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
            <div>
              <h2 className="font-bold text-ink">گفت‌وگوی عمومی با مسافر</h2>
              <p className="mt-1 text-xs text-muted">
                پیام‌های این بخش برای مسافر قابل مشاهده هستند.
              </p>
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
                  {caseItem.passenger.username}
                </dd>
              </div>
            </dl>
          </header>

          {messagesQuery.isError && !messages.length ? (
            <div className="flex-1 p-4">
              <ErrorState
                title="دریافت پیام‌ها ناموفق بود"
                message={getApiErrorMessage(messagesQuery.error)}
                onRetry={() => void messagesQuery.refetch()}
                isRetrying={messagesQuery.isFetching}
              />
            </div>
          ) : (
            <ol
              aria-label="پیام‌های قابل مشاهده برای مسافر"
              data-testid="public-message-list"
              className="min-h-72 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-5 xl:min-h-0"
            >
              {messagesQuery.isLoading && !messages.length ? (
                <li className="grid min-h-60 place-items-center text-center text-sm text-muted">
                  در حال دریافت پیام‌ها…
                </li>
              ) : messages.length === 0 ? (
                <li className="grid min-h-60 place-items-center text-center text-sm text-muted">
                  هنوز پیامی ثبت نشده است.
                </li>
              ) : (
                messages.map((message) => (
                  <li
                    key={message.id}
                    className={`w-fit max-w-[90%] rounded-2xl border px-4 py-3 sm:max-w-[80%] ${
                      message.role === 'passenger'
                        ? 'me-auto border-line bg-page/70'
                        : message.role === 'assistant'
                          ? 'ms-auto border-brand/20 bg-brand-tint'
                          : 'ms-auto border-sky-200/70 bg-sky-50'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs text-muted">
                      <span
                        className={
                          message.role === 'passenger'
                            ? 'text-muted'
                            : message.role === 'assistant'
                              ? 'text-brand'
                              : 'text-sky-700'
                        }
                      >
                        {message.role === 'assistant' ? (
                          <Headset size={14} aria-hidden="true" />
                        ) : (
                          <UserRound size={14} aria-hidden="true" />
                        )}
                      </span>
                      <span>
                        {message.role === 'passenger'
                          ? caseItem.passenger.username
                          : (roleLabels[message.role] ?? message.role)}
                      </span>
                      <time className="mr-auto">
                        {formatTime(message.created_at)}
                      </time>
                    </div>
                    <div className="mt-2 text-sm leading-6 text-ink [overflow-wrap:anywhere]">
                      <Markdown skipHtml disallowedElements={['img']}>
                        {message.content}
                      </Markdown>
                    </div>
                    {['failed', 'cancelled'].includes(
                      message.stream_status,
                    ) && (
                      <p className="mt-2 text-[11px] text-amber-800">
                        پاسخ دستیار ناتمام ماند.
                      </p>
                    )}
                    {message.stream_status === 'streaming' && (
                      <p className="mt-2 text-[11px] text-muted">
                        در حال پاسخ…
                      </p>
                    )}
                  </li>
                ))
              )}
            </ol>
          )}

          <form
            onSubmit={handleReply}
            className="shrink-0 border-t border-line bg-surface p-3 sm:p-4"
          >
            <div className="flex items-end gap-2">
              <label className="sr-only" htmlFor="agent-reply">
                پاسخ عمومی به مسافر
              </label>
              <textarea
                id="agent-reply"
                value={replyDraft}
                disabled={!canWrite || replySubmitting}
                onChange={(event) => setReplyDraft(event.target.value)}
                placeholder={
                  canWrite
                    ? 'پاسخ خود را بنویسید…'
                    : 'فقط کارشناس مسئول می‌تواند پاسخ بدهد…'
                }
                rows={2}
                className="min-h-12 min-w-0 flex-1 resize-y rounded-xl border border-line bg-page/50 px-3 py-2 text-sm leading-6 outline-none focus:border-brand focus:bg-surface focus:ring-2 focus:ring-brand/10 disabled:opacity-70"
              />
              <Button
                type="submit"
                disabled={!canWrite || replySubmitting || !replyDraft.trim()}
              >
                {replySubmitting ? (
                  <LoaderCircle
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <Send size={16} aria-hidden="true" />
                )}
                <span className="mr-2">ارسال پاسخ</span>
              </Button>
            </div>
            {replyError && (
              <p role="alert" className="mt-2 text-xs text-red-600">
                {replyError}
              </p>
            )}
            {!canWrite && replyDraft && (
              <p className="mt-2 text-[11px] text-muted">
                پیش‌نویس شما حفظ شده است؛ ارسال برای کارشناس مسئول فعال است.
              </p>
            )}
          </form>
        </Card>

        <aside
          data-testid="case-sidebar"
          className="contents xl:order-2 xl:col-start-2 xl:row-start-1 xl:flex xl:h-full xl:min-h-0 xl:flex-col xl:gap-4 xl:overflow-y-auto xl:overscroll-contain xl:pb-3 xl:pe-1"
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
              <div>
                <dt className="text-xs text-muted">مسافر</dt>
                <dd className="mt-1">{caseItem.passenger.username}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">آخرین به‌روزرسانی</dt>
                <dd className="mt-1 text-xs text-muted">
                  {formatDateTime(caseItem.updated_at)} · نسخه{' '}
                  {caseItem.revision}
                </dd>
              </div>
            </dl>

            {isAssignedToMe && caseItem.status !== 'closed' && (
              <form
                onSubmit={handleAssign}
                className="mt-4 space-y-2 border-t border-line/70 pt-4"
              >
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-ink">
                  <ArrowLeftRight size={14} aria-hidden="true" />
                  ارجاع به کارشناس دیگر
                </h3>
                <div className="text-xs text-muted">
                  کارشناس مقصد
                  <SelectField
                    className="mt-1"
                    ariaLabel="کارشناس مقصد"
                    value={targetAgentId}
                    disabled={assignState.isLoading}
                    options={[
                      { value: '', label: 'انتخاب کارشناس' },
                      ...(agentsQuery.data ?? [])
                        .filter((agent) => agent.id !== user?.id)
                        .map((agent) => ({
                          value: agent.id,
                          label: agent.username,
                        })),
                    ]}
                    onChange={(value) => {
                      setTargetAgentId(value);
                      assignKey.current = null;
                    }}
                  />
                </div>
                <label className="block text-xs text-muted">
                  دلیل ارجاع
                  <textarea
                    aria-label="دلیل ارجاع مجدد"
                    rows={2}
                    value={assignReason}
                    disabled={assignState.isLoading}
                    onChange={(event) => {
                      setAssignReason(event.target.value);
                      assignKey.current = null;
                    }}
                    className="mt-1 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand disabled:opacity-70"
                  />
                </label>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={
                    assignState.isLoading ||
                    !targetAgentId ||
                    !assignReason.trim()
                  }
                >
                  ارجاع پرونده
                </Button>
              </form>
            )}

            <SupportSummaryPanel
              caseId={caseId}
              enabled={isAssignedToMe && caseItem.status === 'in_progress'}
            />

            {isAssignedToMe && historyQuery.data?.items.length ? (
              <section
                aria-label="تاریخچه پرونده"
                className="mt-5 border-t border-line/70 pt-4"
              >
                <h3 className="text-sm font-bold text-ink">تاریخچه پرونده</h3>
                <ul className="mt-2 space-y-2">
                  {historyQuery.data.items.map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded-xl border border-line bg-page/60 p-3 text-xs leading-5"
                    >
                      <p className="font-semibold text-ink">
                        {displayEventType(entry.event_type)}
                      </p>
                      <p className="mt-1 text-muted">
                        {entry.actor_username ?? 'سامانه'} ·{' '}
                        {formatDateTime(entry.created_at)}
                      </p>
                      {entry.from_agent_username && entry.to_agent_username && (
                        <p className="mt-1 text-muted" dir="ltr">
                          {entry.from_agent_username} →{' '}
                          {entry.to_agent_username}
                        </p>
                      )}
                      {entry.reason && (
                        <p className="mt-1 text-ink">{entry.reason}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </Card>

          <div
            data-testid="booking-handover-section"
            className="order-3 xl:order-none xl:shrink-0"
          >
            <ReservationPanel
              caseId={caseId}
              detail={caseItem}
              matches={matchesQuery.data}
              matchesLoading={matchesQuery.isLoading}
              canAct={canWrite}
            />
          </div>

          <div
            data-testid="internal-notes-section"
            className="order-4 xl:order-none xl:shrink-0"
          >
            <AgentInternalNotesPanel
              notes={notes}
              draft={noteDraft}
              onDraftChange={setNoteDraft}
              onSubmit={handleNote}
              disabled={!canWrite}
              submitting={noteSubmitting}
              error={noteError}
            />
          </div>
        </aside>
      </div>
    </section>
  );
}
