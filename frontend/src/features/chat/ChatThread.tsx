import {
  Bot,
  CircleAlert,
  Headset,
  LoaderCircle,
  RotateCw,
  Send,
  UserRound,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { useLazyGetCaseMessagesQuery } from '../../api/casesApi';
import { chatApi } from '../../api/chat';
import { Button } from '../../components/common/Button';
import { ErrorState } from '../../components/common/ErrorState';
import { LoadingState } from '../../components/common/LoadingState';
import { useRealtimeEvent, useRealtimeResync } from '../realtime';
import { formatTime } from '../../utils/formatDate';
import { GeneratedText } from './GeneratedText';
import { mergeMessages } from './messages';
import type { CaseMessage } from './types';

interface ChatThreadProps {
  caseId: string;
  initialMessageId?: string;
}

const senderLabels = {
  passenger: 'شما',
  agent: 'پشتیبان',
  assistant: 'دستیار هوشمند',
  system: 'سامانه',
};

export function ChatThread({ caseId, initialMessageId }: ChatThreadProps) {
  const [fetchPage] = useLazyGetCaseMessagesQuery();
  const api = useMemo(() => chatApi(caseId), [caseId]);
  const [messages, setMessages] = useState<CaseMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [sending, setSending] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [sendError, setSendError] = useState('');
  const [refreshToken, setRefreshToken] = useState(0);
  const controller = useRef<AbortController | null>(null);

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

  const upsertAssistant = useCallback((id: string, nextContent: string) => {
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
  }, []);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending || controller.current) return;

    const clientMessageId = crypto.randomUUID();
    setDraft('');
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

    await streamQuestion(content, clientMessageId);
  }

  const streamQuestion = useCallback(
    async (content: string, clientMessageId: string) => {
      const abortController = new AbortController();
      controller.current = abortController;
      setSendError('');
      setSending(true);
      try {
        await api.stream(
          { content, client_message_id: clientMessageId },
          abortController.signal,
          upsertAssistant,
        );
      } catch (error) {
        setSendError(
          abortController.signal.aborted
            ? 'پاسخ را متوقف کردید.'
            : (error as Error).message,
        );
      } finally {
        if (controller.current === abortController) controller.current = null;
        setSending(false);
        setRefreshToken((value) => value + 1);
      }
    },
    [api, upsertAssistant],
  );

  const initialStarted = useRef(false);
  useEffect(() => {
    const report = messages[0];
    if (
      !initialMessageId ||
      initialStarted.current ||
      loading ||
      controller.current ||
      messages.length !== 1 ||
      report?.role !== 'passenger' ||
      report.client_message_id !== initialMessageId
    )
      return;
    initialStarted.current = true;
    void streamQuestion(report.content, initialMessageId);
  }, [initialMessageId, loading, messages, streamQuestion]);

  async function handleRetry(message: CaseMessage) {
    if (
      message.role !== 'assistant' ||
      message.can_retry !== true ||
      controller.current
    )
      return;

    const abortController = new AbortController();
    controller.current = abortController;
    setSendError('');
    setSending(true);
    setRetryingId(message.id);

    try {
      await api.stream(
        { message_id: message.id },
        abortController.signal,
        upsertAssistant,
      );
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, can_retry: false } : item,
        ),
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
  }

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
                  <GeneratedText text={message.content} />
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
                      onClick={() => void handleRetry(message)}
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
          disabled={sending}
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
            disabled={!draft.trim()}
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
