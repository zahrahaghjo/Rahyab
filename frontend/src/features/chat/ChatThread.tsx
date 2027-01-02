import {
  Bot,
  CircleAlert,
  Headset,
  LoaderCircle,
  RotateCw,
  Send,
  UserRound,
} from 'lucide-react';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { FormEvent } from 'react';

import { useLazyGetCaseMessagesQuery } from '../../api/casesApi';
import { chatApi, type Send as StreamRequest } from '../../api/chat';
import { Button } from '../../components/common/Button';
import { ErrorState } from '../../components/common/ErrorState';
import { LoadingState } from '../../components/common/LoadingState';
import { useScopedDraft } from '../../hooks/useScopedDraft';
import { AuthContext } from '../auth/authContext';
import { useRealtimeEvent, useRealtimeResync } from '../realtime';
import { formatTime } from '../../utils/formatDate';
import { GeneratedText } from './GeneratedText';
import { mergeMessages } from './messages';
import type { CaseMessage } from './types';

interface ChatThreadProps {
  supportChat?: boolean;
  closed?: boolean;
  caseId: string;
  initialClientId?: string;
}

const senderLabels = {
  passenger: 'شما',
  agent: 'پشتیبان',
  assistant: 'دستیار هوشمند',
  system: 'سامانه',
};

export function ChatThread({
  caseId,
  initialClientId,
  supportChat,
  closed,
}: ChatThreadProps) {
  const [fetchPage] = useLazyGetCaseMessagesQuery();
  const api = useMemo(() => chatApi(caseId), [caseId]);
  const auth = useContext(AuthContext);
  const [draft, setDraft, clearDraft] = useScopedDraft(
    auth?.user?.id,
    `case:${caseId}:chat`,
  );
  const [messages, setMessages] = useState<CaseMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [sending, setSending] = useState(false);
  const [liveReplyIds, setLiveReplyIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [sendError, setSendError] = useState('');
  const [refreshToken, setRefreshToken] = useState(0);
  const initialStarted = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const pendingFollowup = useRef<{ content: string; id: string } | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  useRealtimeEvent((event) => {
    if (event.event_type !== 'message.created' || event.case_id !== caseId) {
      return;
    }
    setMessages((current) => mergeMessages(current, [event.message]));
  });

  useRealtimeResync(() => {
    setRefreshToken((value) => value + 1);
  });

  useEffect(() => {
    let cancelled = false;

    async function loadMessages() {
      setLoading(true);
      setLoadError(false);
      try {
        const first = await fetchPage({
          caseId,
          page: 1,
          page_size: 100,
        }).unwrap();
        const loaded = [...first.items];
        for (let page = 2; loaded.length < first.total; page += 1) {
          const next = await fetchPage({
            caseId,
            page,
            page_size: 100,
          }).unwrap();
          if (!next.items.length) break;
          loaded.push(...next.items);
        }
        if (!cancelled)
          setMessages((current) => mergeMessages(current, loaded));
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadMessages();
    return () => {
      cancelled = true;
    };
  }, [caseId, fetchPage, refreshToken]);

  function upsertAssistant(id: string, nextContent: string) {
    setLiveReplyIds((current) => {
      if (current.has(id)) return current;
      return new Set(current).add(id);
    });
    setMessages((current) => {
      const existing = current.find((item) => item.id === id);
      const assistantMessage: CaseMessage = {
        id,
        role: 'assistant',
        content: nextContent,
        stream_status: 'streaming',
        created_at: existing?.created_at ?? new Date().toISOString(),
        client_message_id: null,
        can_retry: false,
      };
      return mergeMessages(current, [assistantMessage]);
    });
  }

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending || controller.current || closed) return;

    if (supportChat) {
      const abort = new AbortController();
      controller.current = abort;
      setSending(true);
      setSendError('');
      if (pendingFollowup.current?.content !== content) {
        pendingFollowup.current = { content, id: crypto.randomUUID() };
      }
      try {
        const message: CaseMessage = await api.followup(
          content,
          pendingFollowup.current.id,
          abort.signal,
        );
        setMessages((current) => mergeMessages(current, [message]));
        pendingFollowup.current = null;
        clearDraft();
      } catch {
        setSendError('ارسال پیام به پشتیبانی ناموفق بود. دوباره تلاش کنید.');
      } finally {
        controller.current = null;
        setSending(false);
      }
      return;
    }

    const clientMessageId = crypto.randomUUID();
    setMessages((current) =>
      mergeMessages(current, [
        {
          id: clientMessageId,
          role: 'passenger',
          content,
          stream_status: 'completed',
          created_at: new Date().toISOString(),
          client_message_id: clientMessageId,
          can_retry: false,
        },
      ]),
    );

    await streamReply({ content, client_message_id: clientMessageId }, true);
  }

  const streamReply = useCallback(
    async (body: StreamRequest, clearDraftOnAccept = false) => {
      if (controller.current) return;
      setRetryingId('message_id' in body ? body.message_id : null);
      const abortController = new AbortController();
      controller.current = abortController;
      setSendError('');
      setSending(true);
      let accepted = false;
      try {
        const id = await api.stream(
          body,
          abortController.signal,
          (messageId, text) => {
            if (clearDraftOnAccept && !accepted) {
              accepted = true;
              clearDraft();
            }
            upsertAssistant(messageId, text);
          },
        );
        setMessages((current) =>
          current.map((item) => {
            if (item.id === id) return { ...item, stream_status: 'completed' };
            if ('message_id' in body && item.id === body.message_id)
              return { ...item, can_retry: false };
            return item;
          }),
        );
      } catch (error) {
        setSendError(
          abortController.signal.aborted
            ? 'پاسخ را متوقف کردید.'
            : (error as Error).message,
        );
      } finally {
        if (controller.current === abortController) controller.current = null;
        setRetryingId(null);
        setSending(false);
        setRefreshToken((value) => value + 1);
      }
    },
    [api, clearDraft],
  );

  useEffect(() => {
    // Only creation navigation carries the key. Wait for persisted history
    // so StrictMode's initial mount cleanup cannot abort the POST.
    if (
      !initialClientId ||
      loading ||
      initialStarted.current ||
      messages.length !== 1
    )
      return;
    const first = messages[0];
    if (
      first.role !== 'passenger' ||
      first.client_message_id !== initialClientId
    )
      return;
    initialStarted.current = true;
    void streamReply({ initial_message_id: first.id });
  }, [initialClientId, loading, messages, streamReply]);

  useEffect(() => {
    if (sending || !messages.some((item) => item.stream_status === 'streaming'))
      return;
    const timer = window.setTimeout(
      () => setRefreshToken((value) => value + 1),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [messages, sending]);

  const visibleMessages = messages.filter(
    (message) =>
      !(
        message.role === 'assistant' &&
        !message.content.trim() &&
        message.stream_status !== 'streaming' &&
        message.can_retry !== true
      ),
  );

  if (loading && !messages.length) {
    return <LoadingState label="در حال دریافت پیام‌ها..." />;
  }

  if (loadError && !messages.length) {
    return (
      <div className="p-4">
        <ErrorState
          title="دریافت پیام‌ها ناموفق بود"
          message="بارگذاری گفت‌وگوی این پرونده با خطا مواجه شد."
          onRetry={() => setRefreshToken((value) => value + 1)}
          isRetrying={loading}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      <ol
        aria-label="پیام‌های پرونده"
        className="flex flex-1 flex-col gap-4 bg-gradient-to-b from-page/50 to-transparent p-4 md:p-5"
      >
        {!visibleMessages.length && (
          <li className="py-8 text-center text-sm text-muted">
            هنوز پیامی در این پرونده ثبت نشده است.
          </li>
        )}
        {visibleMessages.map((message) => {
          const isPassenger = message.role === 'passenger';
          const isAssistant = message.role === 'assistant';
          const isAgent = message.role === 'agent';
          const isEmptyAttempt =
            isAssistant &&
            !message.content.trim() &&
            message.stream_status !== 'streaming';
          const isInterrupted =
            isAssistant &&
            (message.stream_status === 'failed' ||
              message.stream_status === 'cancelled');
          const isRetryingThisMessage = retryingId === message.id;
          return (
            <li
              key={message.id}
              className={`flex max-w-[90%] flex-col gap-1.5 sm:max-w-[78%] ${
                isPassenger ? 'self-start items-start' : 'self-end items-end'
              }`}
            >
              <div className="flex items-center gap-1.5 px-1 text-[11px] text-muted">
                {!isPassenger && (
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-brand-soft text-brand">
                    {isAssistant ? (
                      <Bot size={12} aria-hidden="true" />
                    ) : isAgent ? (
                      <Headset size={12} aria-hidden="true" />
                    ) : (
                      <UserRound size={12} aria-hidden="true" />
                    )}
                  </span>
                )}
                <span className="font-medium">
                  {senderLabels[message.role] ?? message.role}
                </span>
                <span aria-hidden="true">·</span>
                <time dateTime={message.created_at}>
                  {formatTime(message.created_at)}
                </time>
              </div>
              <div
                className={`whitespace-pre-wrap px-4 py-3 text-sm leading-7 shadow-sm ${
                  isPassenger
                    ? 'rounded-2xl rounded-br-md bg-gradient-to-br from-brand to-brand-strong text-white'
                    : isInterrupted
                      ? 'rounded-2xl rounded-bl-md border border-amber-200/80 bg-amber-50/60 text-ink'
                      : 'rounded-2xl rounded-bl-md border border-line/80 bg-surface text-ink'
                }`}
              >
                {isEmptyAttempt ? (
                  <span className="flex items-start gap-2 text-amber-900">
                    <CircleAlert
                      size={16}
                      className="mt-1 shrink-0 text-amber-600"
                      aria-hidden="true"
                    />
                    <span>پاسخ ناتمام ماند؛ می‌توانید دوباره تلاش کنید.</span>
                  </span>
                ) : isAssistant ? (
                  <GeneratedText
                    text={message.content}
                    live={liveReplyIds.has(message.id)}
                    interrupted={Boolean(isInterrupted)}
                  />
                ) : (
                  message.content
                )}
                {isAssistant &&
                  !message.content.trim() &&
                  message.stream_status === 'streaming' && (
                    <span
                      role="status"
                      className="flex items-center gap-2 text-xs text-muted"
                    >
                      <LoaderCircle
                        size={14}
                        className="animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                      در حال پاسخ...
                    </span>
                  )}
                {isAssistant &&
                  message.content.trim() &&
                  message.stream_status === 'streaming' && (
                    <p
                      role="status"
                      className="mt-1 flex items-center gap-1.5 text-xs text-muted"
                    >
                      <LoaderCircle
                        size={14}
                        className="animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                      در حال پاسخ...
                    </p>
                  )}
                {isAssistant && message.can_retry === true && (
                  <div
                    className={`${isInterrupted ? 'mt-3 border-t border-amber-200/70 pt-3' : 'mt-2'} flex flex-wrap items-center gap-2.5`}
                  >
                    <Button
                      variant="primary"
                      className="min-w-36 px-3.5"
                      disabled={sending}
                      aria-busy={isRetryingThisMessage}
                      onClick={() =>
                        void streamReply({ message_id: message.id })
                      }
                    >
                      {isRetryingThisMessage ? (
                        <LoaderCircle
                          className="animate-spin motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                      ) : (
                        <RotateCw aria-hidden="true" />
                      )}
                      درخواست دوباره
                    </Button>
                    {isRetryingThisMessage && (
                      <span
                        role="status"
                        className="inline-flex items-center gap-1.5 text-xs text-amber-900"
                      >
                        <LoaderCircle
                          size={13}
                          className="animate-spin motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                        در حال تلاش دوباره...
                      </span>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {sendError && (
        <p role="alert" className="px-4 pb-2 text-xs text-red-600">
          {sendError}
        </p>
      )}

      <form
        onSubmit={handleSend}
        className="flex items-end gap-2 border-t border-line/80 bg-surface p-4"
      >
        <label htmlFor="message" className="sr-only">
          متن پیام
        </label>
        <textarea
          id="message"
          rows={1}
          value={draft}
          disabled={sending || closed}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="پیام خود را بنویسید..."
          className="min-h-12 flex-1 resize-none rounded-xl border border-line bg-page/50 px-4 py-3 text-sm leading-6 text-ink transition-colors placeholder:text-muted/60 hover:border-brand/30 focus:border-brand focus:bg-surface focus:outline-none focus:ring-4 focus:ring-brand/10 disabled:opacity-60"
        />
        {sending ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => controller.current?.abort()}
            className="shrink-0 px-3.5"
          >
            توقف
          </Button>
        ) : (
          <Button
            type="submit"
            disabled={closed || !draft.trim()}
            aria-label="ارسال پیام"
            className="shrink-0 px-3.5"
          >
            <Send aria-hidden="true" />
            <span className="hidden sm:inline">ارسال</span>
          </Button>
        )}
      </form>
    </div>
  );
}
