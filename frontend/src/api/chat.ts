import { notifyUnauthorized } from '../features/auth/sessionEvents';

export const assistantUnavailable =
  'در حال حاضر امکان پاسخ‌گویی وجود ندارد. لطفاً کمی بعد دوباره تلاش کنید.';

export class AssistantFailure extends Error {
  readonly replyId: string;
  constructor(replyId: string) {
    super(assistantUnavailable);
    this.replyId = replyId;
  }
}

const base =
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1';

export interface Turn {
  id: string;
  can_retry?: boolean;
  role: 'passenger' | 'assistant' | 'agent' | 'system';
  content: string;
  client_message_id?: string;
  stream_status: 'completed' | 'streaming' | 'cancelled' | 'failed';
}
export type Send =
  { content: string; client_message_id: string } | { message_id: string };

export function chatApi(caseId: string) {
  const root = base + '/cases/' + encodeURIComponent(caseId);
  async function request(path: string, signal: AbortSignal, body?: Send) {
    const res = await fetch(root + path, {
      signal,
      cache: 'no-store',
      credentials: 'include',
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const code = (await res.json().catch(() => null))?.error?.code;
      if (res.status === 401) {
        notifyUnauthorized();
        throw new Error('برای ادامه دوباره وارد شوید.');
      }
      if (code === 'AI_UNAVAILABLE' || code === 'CASE_CLOSED')
        throw new Error('پاسخ دستیار برای این پرونده فعال نیست.');
      if (code === 'STREAM_ACTIVE' || code === 'NOT_RETRYABLE')
        throw new Error('وضعیت پاسخ را دوباره بررسی کنید.');
      throw new Error('درخواست انجام نشد. دسترسی به پرونده را بررسی کنید.');
    }
    return res;
  }

  return {
    async history(signal: AbortSignal) {
      const result: Turn[] = [];
      for (let page = 1; ; page++) {
        const res = await request(
          '/messages?page_size=100&page=' + page,
          signal,
        );
        const data = await res.json();
        result.push(...data.items);
        if (result.length >= data.total || !data.items.length) break;
      }
      return [
        ...new Map(result.map((item) => [item.id, item])).values(),
      ].reverse();
    },
    async stream(
      body: Send,
      signal: AbortSignal,
      update: (id: string, text: string) => void,
    ) {
      const res = await request(
        'message_id' in body ? '/chat/retry' : '/chat/stream',
        signal,
        body,
      );
      if (!res.body) throw new Error('پاسخی دریافت نشد.');
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '',
        id = '',
        text = '';
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) throw new Error('ارتباط قطع شد.');
          buffer += value;
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const lines = frame.split(/\r?\n/);
            const event = lines
              .find((line) => line.startsWith('event:'))
              ?.slice(6)
              .trim();
            const data = lines
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5))
              .join('\n');
            if (!event || !data) continue;
            const payload = JSON.parse(data);
            if (event === 'message_start') {
              id = payload.message_id;
              update(id, '');
            }
            if (event === 'text_delta' && id) {
              text += payload.text;
              update(id, text);
            }
            if (event === 'message_end' && id && payload.message_id === id)
              return;
            if (
              event === 'error' &&
              (payload.code === 'AI_PROVIDER_ERROR' ||
                payload.code === 'STREAM_FAILED')
            )
              throw new AssistantFailure(id);
            if (event === 'error')
              throw new Error('پاسخ کامل نشد. وضعیت پیام را بررسی کنید.');
          }
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    },
  };
}
