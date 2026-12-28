import { useEffect, useMemo, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { chatApi, type Turn, type Send } from '../../api/chat';
import { Button } from '../../components/common/Button';

const labels = {
  passenger: 'شما',
  agent: 'پشتیبان',
  assistant: 'دستیار هوشمند',
  system: 'سامانه',
};

export function LiveChat({ caseId, token }: { caseId: string; token: string }) {
  const api = useMemo(() => chatApi(caseId, token), [caseId, token]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Send | null>(null);
  const [revision, setRevision] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (busy) return;
    const c = new AbortController();
    let timer: number;
    async function load() {
      try {
        const items = await api.history(c.signal);
        if (c.signal.aborted || controller.current) return;
        setTurns(items);
        setPending((old) =>
          old &&
          'client_message_id' in old &&
          items.some((m) => m.client_message_id === old.client_message_id)
            ? null
            : old,
        );
        if (items.some((t) => t.stream_status === 'streaming'))
          timer = window.setTimeout(load, 900);
      } catch (e) {
        if (!c.signal.aborted) setError((e as Error).message);
      } finally {
        if (!c.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => {
      c.abort();
      window.clearTimeout(timer);
    };
  }, [api, busy, revision]);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [turns]);
  async function send(body: Send) {
    if (controller.current) return;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError('');
    setPending(body);
    if ('content' in body) {
      setDraft('');
      setTurns((old) => [
        ...old.filter((m) => m.client_message_id !== body.client_message_id),
        {
          id: body.client_message_id,
          client_message_id: body.client_message_id,
          role: 'passenger',
          content: body.content,
          stream_status: 'completed',
        },
      ]);
    }
    try {
      await api.stream(body, c.signal, (id, content) => {
        setPending(null);
        setTurns((old) => [
          ...old.filter((t) => t.id !== id),
          { id, role: 'assistant', content, stream_status: 'streaming' },
        ]);
      });
    } catch (e) {
      setError(
        c.signal.aborted ? 'پاسخ را متوقف کردید.' : (e as Error).message,
      );
    } finally {
      controller.current = null;
      setBusy(false);
      setRevision((n) => n + 1);
    }
  }
  const waiting = busy || turns.some((t) => t.stream_status === 'streaming');
  return (
    <section
      className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-line bg-surface p-5"
      dir="rtl"
    >
      <h1 className="text-lg font-bold">گفت‌وگوی پرونده</h1>
      <div
        role="log"
        className="flex max-h-[58vh] flex-col gap-4 overflow-auto p-2"
      >
        {loading ? (
          <p>در حال دریافت پیام‌ها…</p>
        ) : (
          !turns.length && !error && <p>اولین پیام را بنویسید.</p>
        )}
        {turns.map((t) => (
          <article
            key={t.id}
            className={
              'max-w-[85%] rounded-2xl p-4 leading-7 [overflow-wrap:anywhere] ' +
              (t.role === 'passenger'
                ? 'self-start bg-brand text-white'
                : 'self-end bg-brand-soft')
            }
          >
            <strong className="text-xs">{labels[t.role]}</strong>
            <Markdown skipHtml disallowedElements={['img']}>
              {t.content}
            </Markdown>
            {t.stream_status === 'streaming' && <small>در حال پاسخ…</small>}
            {['cancelled', 'failed'].includes(t.stream_status) && (
              <div>
                پاسخ ناتمام
                {t.can_retry && (
                  <button
                    className="mx-3 underline"
                    disabled={waiting || !!pending}
                    onClick={() => void send({ message_id: t.id })}
                  >
                    درخواست دوباره
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
        <div ref={end} />
      </div>
      {error && (
        <div role="alert">
          {error}{' '}
          <button
            className="underline"
            onClick={() => {
              setError('');
              setRevision((n) => n + 1);
            }}
          >
            به‌روزرسانی
          </button>
        </div>
      )}
      {pending && !busy && (
        <div className="space-x-3">
          {'content' in pending && (
            <p>ذخیرهٔ پیام تأیید نشد — {pending.content}</p>
          )}
          <button className="underline" onClick={() => void send(pending)}>
            ارسال مجدد همان درخواست
          </button>
          <button
            onClick={() => {
              if ('content' in pending) setDraft(pending.content);
              setPending(null);
            }}
          >
            بازگشت
          </button>
        </div>
      )}
      <form
        className="flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!waiting && draft.trim() && !pending)
            void send({
              content: draft,
              client_message_id: crypto.randomUUID(),
            });
        }}
      >
        <textarea
          aria-label="متن پیام"
          placeholder="پیام خود را بنویسید…"
          className="min-w-0 flex-1 rounded-xl border border-line p-3"
          value={draft}
          disabled={loading || !!pending}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {busy ? (
          <Button type="button" onClick={() => controller.current?.abort()}>
            توقف
          </Button>
        ) : (
          <Button
            type="submit"
            disabled={waiting || loading || !!pending || !draft.trim()}
          >
            ارسال
          </Button>
        )}
      </form>
    </section>
  );
}

export function PassengerChat({ caseId }: { caseId: string }) {
  const [token, setToken] = useState('');
  if (token)
    return (
      <>
        <button className="mb-3 text-sm underline" onClick={() => setToken('')}>
          خروج از چت
        </button>
        <LiveChat token={token} caseId={caseId} />
      </>
    );
  return (
    <form
      className="mx-auto flex max-w-lg flex-col gap-4 rounded-2xl bg-surface p-6"
      onSubmit={(e) => {
        e.preventDefault();
        setToken(String(new FormData(e.currentTarget).get('token')).trim());
      }}
    >
      <label htmlFor="chat-token">توکن ورود مسافر</label>
      <input
        id="chat-token"
        className="rounded-xl border border-line p-3"
        name="token"
        type="password"
        dir="ltr"
        autoComplete="off"
        required
      />
      <Button type="submit">ورود به گفت‌وگو</Button>
    </form>
  );
}
