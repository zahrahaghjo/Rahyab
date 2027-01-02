import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { Provider } from 'react-redux';
import { describe, expect, it, vi } from 'vitest';

import { chatApi } from '../api/chat';
import { createAppStore } from '../app/store';
import { ChatThread } from '../features/chat/ChatThread';
import type { CaseMessage } from '../features/chat/types';

const caseId = 'case-1';
const messagesPath = `/api/v1/cases/${caseId}/messages`;
const streamPath = `/api/v1/cases/${caseId}/chat/stream`;
const retryPath = `/api/v1/cases/${caseId}/chat/retry`;

function makeMessage(
  overrides: Partial<CaseMessage> &
    Pick<CaseMessage, 'id' | 'role' | 'content'>,
): CaseMessage {
  return {
    stream_status: 'completed',
    created_at: '2026-01-01T10:00:00Z',
    client_message_id: null,
    can_retry: false,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sseResponse(events: Array<{ event: string; data: unknown }>) {
  const encoder = new TextEncoder();
  const payload = events
    .map(
      ({ event, data }) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
    )
    .join('');
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(payload));
        controller.close();
      },
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    },
  );
}

function controlledSseResponse(signal?: AbortSignal | null) {
  const encoder = new TextEncoder();
  let streamController: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
    },
    cancel() {
      closed = true;
    },
  });
  const close = () => {
    if (closed) return;
    closed = true;
    streamController.close();
  };
  const fail = () => {
    if (closed) return;
    closed = true;
    streamController.error(new Error('aborted'));
  };
  signal?.addEventListener('abort', fail, { once: true });
  if (signal?.aborted) fail();
  return {
    response: new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    }),
    send(event: string, data: unknown) {
      if (closed) return;
      streamController.enqueue(
        encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
      );
    },
    close,
  };
}

async function readJsonBody(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  if (typeof init?.body === 'string') {
    return JSON.parse(init.body) as Record<string, unknown>;
  }
  if (input instanceof Request) {
    return JSON.parse(await input.clone().text()) as Record<string, unknown>;
  }
  return {};
}

interface RecordedRequest {
  url: URL;
  path: string;
  method: string;
  body: Record<string, unknown>;
  signal?: AbortSignal | null;
}

interface ChatServer {
  messages: CaseMessage[];
  retryRequests: RecordedRequest[];
  streamRequests: RecordedRequest[];
  onRetry: (request: RecordedRequest) => Response | Promise<Response>;
  onStream: (request: RecordedRequest) => Response | Promise<Response>;
  fetchMock: ReturnType<typeof vi.fn>;
}

function createChatServer(
  messages: CaseMessage[],
  handlers?: {
    onRetry?: ChatServer['onRetry'];
    onStream?: ChatServer['onStream'];
  },
): ChatServer {
  const server: ChatServer = {
    messages: [...messages],
    retryRequests: [],
    streamRequests: [],
    onRetry:
      handlers?.onRetry ??
      (() =>
        jsonResponse(
          { error: { code: 'NOT_RETRYABLE', message: 'No', details: null } },
          409,
        )),
    onStream:
      handlers?.onStream ??
      (() =>
        jsonResponse(
          { error: { code: 'STREAM_ACTIVE', message: 'No', details: null } },
          409,
        )),
    fetchMock: vi.fn(),
  };

  server.fetchMock.mockImplementation(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      const signal =
        init?.signal ?? (input instanceof Request ? input.signal : null);

      if (url.pathname === messagesPath && method === 'GET') {
        return jsonResponse({
          items: [...server.messages].reverse(),
          total: server.messages.length,
          page: 1,
          page_size: 100,
        });
      }

      if (url.pathname === retryPath && method === 'POST') {
        const request = {
          url,
          path: url.pathname,
          method,
          body: await readJsonBody(input, init),
          signal,
        };
        server.retryRequests.push(request);
        return await server.onRetry(request);
      }

      if (url.pathname === streamPath && method === 'POST') {
        const request = {
          url,
          path: url.pathname,
          method,
          body: await readJsonBody(input, init),
          signal,
        };
        server.streamRequests.push(request);
        return await server.onStream(request);
      }

      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
        404,
      );
    },
  );

  return server;
}

function renderThread(server: ChatServer, initialClientId?: string) {
  vi.stubGlobal('fetch', server.fetchMock);
  const store = createAppStore();
  return render(
    <Provider store={store}>
      <ChatThread caseId={caseId} initialClientId={initialClientId} />
    </Provider>,
  );
}

function generatedText(content: string) {
  return (_: string, element: Element | null) =>
    Boolean(
      element?.classList.contains('text-generate') &&
      element.textContent === content,
    );
}

function messageItem(content: string) {
  const item = (
    screen.queryByText(content) ?? screen.getByText(generatedText(content))
  ).closest('li');
  if (!item) throw new Error('Message item not found');
  return item;
}

describe('ChatThread retry', () => {
  it('streams the saved report once by its persisted message ID', async () => {
    const server = createChatServer([
      makeMessage({
        id: 'report',
        role: 'passenger',
        content: 'bag',
        client_message_id: 'original',
      }),
    ]);
    renderThread(server, 'original');
    await waitFor(() => expect(server.streamRequests).toHaveLength(1));
    expect(server.streamRequests[0].body).toEqual({ initial_message_id: 'report' });
  });

  it('shows retry only for assistant messages with can_retry true', async () => {
    const server = createChatServer([
      makeMessage({
        id: 'passenger-1',
        role: 'passenger',
        content: 'Retryable passenger message',
        can_retry: true,
        created_at: '2026-01-01T10:00:00Z',
      }),
      makeMessage({
        id: 'assistant-retryable',
        role: 'assistant',
        content: 'Retryable assistant message',
        stream_status: 'failed',
        can_retry: true,
        created_at: '2026-01-01T10:01:00Z',
      }),
      makeMessage({
        id: 'assistant-disabled',
        role: 'assistant',
        content: 'Non-retryable assistant message',
        stream_status: 'failed',
        can_retry: false,
        created_at: '2026-01-01T10:02:00Z',
      }),
      makeMessage({
        id: 'assistant-missing',
        role: 'assistant',
        content: 'Undefined retry assistant message',
        stream_status: 'failed',
        can_retry: undefined as unknown as boolean,
        created_at: '2026-01-01T10:03:00Z',
      }),
      makeMessage({
        id: 'agent-1',
        role: 'agent',
        content: 'Retryable agent message',
        can_retry: true,
        created_at: '2026-01-01T10:04:00Z',
      }),
    ]);
    renderThread(server);

    await screen.findByText(generatedText('Retryable assistant message'));
    expect(
      screen.getAllByRole('button', { name: 'درخواست دوباره' }),
    ).toHaveLength(1);
    expect(
      within(messageItem('Retryable assistant message')).getByRole('button', {
        name: 'درخواست دوباره',
      }),
    ).not.toBeNull();
    for (const content of [
      'Retryable passenger message',
      'Non-retryable assistant message',
      'Undefined retry assistant message',
      'Retryable agent message',
    ]) {
      expect(
        within(messageItem(content)).queryByRole('button', {
          name: 'درخواست دوباره',
        }),
      ).toBeNull();
    }
  });

  it('retries the existing assistant message without resubmitting the question', async () => {
    const server = createChatServer(
      [
        makeMessage({
          id: 'passenger-1',
          role: 'passenger',
          content: 'Where is my bag?',
          client_message_id: 'client-1',
          created_at: '2026-01-01T10:00:00Z',
        }),
        makeMessage({
          id: 'assistant-1',
          role: 'assistant',
          content: 'Partial answer',
          stream_status: 'failed',
          can_retry: true,
          created_at: '2026-01-01T10:01:00Z',
        }),
      ],
      {
        onRetry: () => {
          const target = server.messages.find(
            (message) => message.id === 'assistant-1',
          );
          if (!target) throw new Error('Target message missing');
          target.content = 'Complete retried answer';
          target.stream_status = 'completed';
          target.can_retry = false;
          return sseResponse([
            {
              event: 'message_start',
              data: { message_id: 'assistant-1' },
            },
            {
              event: 'text_delta',
              data: { text: 'Complete retried answer' },
            },
            {
              event: 'message_end',
              data: { message_id: 'assistant-1' },
            },
          ]);
        },
      },
    );
    renderThread(server);

    await screen.findByText(generatedText('Partial answer'));
    fireEvent.click(screen.getByRole('button', { name: 'درخواست دوباره' }));

    expect(
      await screen.findByText(generatedText('Complete retried answer')),
    ).not.toBeNull();
    await waitFor(() =>
      expect(screen.queryByText(generatedText('Partial answer'))).toBeNull(),
    );
    expect(server.retryRequests).toHaveLength(1);
    const [request] = server.retryRequests;
    expect(request.path).toBe(retryPath);
    expect(request.method).toBe('POST');
    expect(request.body).toEqual({ message_id: 'assistant-1' });
    expect(Object.keys(request.body)).toEqual(['message_id']);
    expect(server.streamRequests).toHaveLength(0);
    expect(screen.getAllByText('Where is my bag?')).toHaveLength(1);
    expect(screen.getAllByText('دستیار هوشمند')).toHaveLength(1);
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'درخواست دوباره' }),
      ).toBeNull(),
    );
  });

  it('keeps the previous message and retry action when retry fails', async () => {
    const server = createChatServer(
      [
        makeMessage({
          id: 'passenger-1',
          role: 'passenger',
          content: 'Where is my bag?',
          created_at: '2026-01-01T10:00:00Z',
        }),
        makeMessage({
          id: 'assistant-1',
          role: 'assistant',
          content: 'Original partial answer',
          stream_status: 'failed',
          can_retry: true,
          created_at: '2026-01-01T10:01:00Z',
        }),
      ],
      {
        onRetry: () =>
          jsonResponse(
            {
              error: {
                code: 'NOT_RETRYABLE',
                message: 'Not retryable',
                details: null,
              },
            },
            409,
          ),
      },
    );
    renderThread(server);

    await screen.findByText(generatedText('Original partial answer'));
    fireEvent.click(screen.getByRole('button', { name: 'درخواست دوباره' }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'وضعیت پاسخ را دوباره بررسی کنید.',
      ),
    );
    expect(
      screen.getAllByText(generatedText('Original partial answer')),
    ).toHaveLength(1);
    expect(screen.getAllByText('Where is my bag?')).toHaveLength(1);
    expect(screen.getAllByText('دستیار هوشمند')).toHaveLength(1);
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'درخواست دوباره' }),
      ).not.toBeNull(),
    );
    expect(server.retryRequests).toHaveLength(1);
  });

  it('prevents repeated clicks from creating duplicate retry requests', async () => {
    let activeStream: ReturnType<typeof controlledSseResponse> | undefined;
    const server = createChatServer(
      [
        makeMessage({
          id: 'assistant-1',
          role: 'assistant',
          content: 'Failed answer',
          stream_status: 'failed',
          can_retry: true,
        }),
      ],
      {
        onRetry: ({ signal }) => {
          activeStream = controlledSseResponse(signal);
          return activeStream.response;
        },
      },
    );
    renderThread(server);

    await screen.findByText(generatedText('Failed answer'));
    const retryButton = screen.getByRole('button', { name: 'درخواست دوباره' });
    fireEvent.click(retryButton);
    await waitFor(() => expect(server.retryRequests).toHaveLength(1));
    expect(screen.getByText('در حال تلاش دوباره...')).not.toBeNull();
    fireEvent.click(retryButton);
    fireEvent.click(retryButton);
    expect(server.retryRequests).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'توقف' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'پاسخ را متوقف کردید.',
      ),
    );
    expect(activeStream).toBeDefined();
  });

  it('stops a retry stream and keeps the new response retryable', async () => {
    let activeStream: ReturnType<typeof controlledSseResponse> | undefined;
    const server = createChatServer(
      [
        makeMessage({
          id: 'assistant-1',
          role: 'assistant',
          content: 'Old failed answer',
          stream_status: 'failed',
          can_retry: true,
          created_at: '2026-01-01T10:01:00Z',
        }),
      ],
      {
        onRetry: ({ signal }) => {
          activeStream = controlledSseResponse(signal);
          signal?.addEventListener('abort', () => {
            const previous = server.messages.find(
              (message) => message.id === 'assistant-1',
            );
            if (previous) previous.can_retry = false;
            server.messages.push(
              makeMessage({
                id: 'assistant-2',
                role: 'assistant',
                content: 'Tracked retry attempt',
                stream_status: 'cancelled',
                can_retry: true,
                created_at: '2026-01-01T10:02:00Z',
              }),
            );
            activeStream?.close();
          });
          return activeStream.response;
        },
      },
    );
    renderThread(server);

    await screen.findByText(generatedText('Old failed answer'));
    fireEvent.click(screen.getByRole('button', { name: 'درخواست دوباره' }));
    await waitFor(() => expect(server.retryRequests).toHaveLength(1));

    activeStream?.send('message_start', { message_id: 'assistant-2' });
    activeStream?.send('text_delta', { text: 'Streaming retry attempt' });
    await screen.findByText(generatedText('Streaming retry attempt'));
    fireEvent.click(screen.getByRole('button', { name: 'توقف' }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'پاسخ را متوقف کردید.',
      ),
    );
    expect(server.retryRequests[0].signal?.aborted).toBe(true);
    await screen.findByText(generatedText('Tracked retry attempt'));
    const newRetryItem = messageItem('Tracked retry attempt');
    expect(
      within(newRetryItem).getByRole('button', { name: 'درخواست دوباره' }),
    ).not.toBeNull();
    expect(
      within(messageItem('Old failed answer')).queryByRole('button', {
        name: 'درخواست دوباره',
      }),
    ).toBeNull();
    expect(screen.getAllByText('دستیار هوشمند')).toHaveLength(2);
  });

  it('hides superseded empty attempts and shows one placeholder for the latest failure', async () => {
    const server = createChatServer([
      makeMessage({
        id: 'passenger-1',
        role: 'passenger',
        content: 'Where is my bag?',
        created_at: '2026-01-01T10:00:00Z',
      }),
      makeMessage({
        id: 'assistant-1',
        role: 'assistant',
        content: '',
        stream_status: 'failed',
        can_retry: false,
        created_at: '2026-01-01T10:01:00Z',
      }),
      makeMessage({
        id: 'assistant-2',
        role: 'assistant',
        content: '',
        stream_status: 'failed',
        can_retry: false,
        created_at: '2026-01-01T10:02:00Z',
      }),
      makeMessage({
        id: 'assistant-3',
        role: 'assistant',
        content: '',
        stream_status: 'failed',
        can_retry: true,
        created_at: '2026-01-01T10:03:00Z',
      }),
    ]);
    renderThread(server);

    await screen.findByText('پاسخ ناتمام ماند؛ می‌توانید دوباره تلاش کنید.');
    expect(screen.getAllByText('دستیار هوشمند')).toHaveLength(1);
    expect(
      screen.getAllByRole('button', { name: 'درخواست دوباره' }),
    ).toHaveLength(1);
  });

  it('renders separate SSE deltas before the response ends', async () => {
    let activeStream: ReturnType<typeof controlledSseResponse> | undefined;
    const server = createChatServer([], {
      onStream: ({ signal }) => {
        activeStream = controlledSseResponse(signal);
        return activeStream.response;
      },
    });
    renderThread(server);

    await screen.findByText('هنوز پیامی در این پرونده ثبت نشده است.');
    fireEvent.change(screen.getByLabelText('متن پیام'), {
      target: { value: 'Check streaming in multiple deltas' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پیام' }));
    await waitFor(() => expect(activeStream).toBeDefined());

    activeStream?.send('message_start', { message_id: 'assistant-stream' });
    activeStream?.send('text_delta', { text: 'First chunk' });
    await screen.findByText(generatedText('First chunk'));

    await new Promise((resolve) => window.setTimeout(resolve, 50));
    expect(screen.getByText(generatedText('First chunk'))).not.toBeNull();
    expect(
      screen.queryByText(generatedText('First chunk second delta')),
    ).toBeNull();

    activeStream?.send('text_delta', { text: ' second delta' });
    await screen.findByText(generatedText('First chunk second delta'));
    activeStream?.send('message_end', { message_id: 'assistant-stream' });
    activeStream?.close();
  });

  it('keeps existing send and stop-stream behavior working', async () => {
    const server = createChatServer([], {
      onStream: ({ body, signal }) => {
        const clientMessageId = String(body.client_message_id);
        server.messages.push(
          makeMessage({
            id: 'passenger-server-1',
            role: 'passenger',
            content: String(body.content),
            client_message_id: clientMessageId,
            created_at: '2026-01-01T10:00:00Z',
          }),
          makeMessage({
            id: 'assistant-server-1',
            role: 'assistant',
            content: 'Streamed reply',
            created_at: '2026-01-01T10:01:00Z',
          }),
        );
        const stream = controlledSseResponse(signal);
        stream.send('message_start', {
          message_id: 'assistant-server-1',
        });
        stream.send('text_delta', { text: 'Streamed reply' });
        stream.send('message_end', {
          message_id: 'assistant-server-1',
        });
        stream.close();
        return stream.response;
      },
    });
    renderThread(server);

    await screen.findByText('هنوز پیامی در این پرونده ثبت نشده است.');
    fireEvent.change(screen.getByLabelText('متن پیام'), {
      target: { value: 'New passenger question' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پیام' }));

    await screen.findByText(generatedText('Streamed reply'));
    expect(server.streamRequests).toHaveLength(1);
    expect(server.streamRequests[0].path).toBe(streamPath);
    expect(server.streamRequests[0].method).toBe('POST');
    expect(server.streamRequests[0].body.content).toBe(
      'New passenger question',
    );
    expect(typeof server.streamRequests[0].body.client_message_id).toBe(
      'string',
    );
    expect(
      String(server.streamRequests[0].body.client_message_id).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText('New passenger question')).toHaveLength(1);
    expect(screen.getAllByText(generatedText('Streamed reply'))).toHaveLength(
      1,
    );
  });

  it('stops an active send stream', async () => {
    let activeStream: ReturnType<typeof controlledSseResponse> | undefined;
    const server = createChatServer([], {
      onStream: ({ body, signal }) => {
        server.messages.push(
          makeMessage({
            id: 'passenger-server-1',
            role: 'passenger',
            content: String(body.content),
            client_message_id: String(body.client_message_id),
            created_at: '2026-01-01T10:00:00Z',
          }),
        );
        activeStream = controlledSseResponse(signal);
        return activeStream.response;
      },
    });
    renderThread(server);

    await screen.findByText('هنوز پیامی در این پرونده ثبت نشده است.');
    fireEvent.change(screen.getByLabelText('متن پیام'), {
      target: { value: 'Question to stop' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پیام' }));
    const stopButton = await screen.findByRole('button', { name: 'توقف' });
    activeStream?.send('message_start', { message_id: 'assistant-server-1' });
    fireEvent.click(stopButton);

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        'پاسخ را متوقف کردید.',
      ),
    );
    expect(server.streamRequests[0].signal?.aborted).toBe(true);
    await screen.findByText('Question to stop');
    expect(screen.queryByRole('button', { name: 'توقف' })).toBeNull();
  });
});

it('starts the saved report once in StrictMode and recognizes fragmented Persian SSE', async () => {
  const question = makeMessage({
    id: 'q',
    role: 'passenger',
    client_message_id: 'key',
    content: 'کیف چرمی',
  });
  const reply = makeMessage({
    id: 'r',
    role: 'assistant',
    content: 'چه رنگی؟',
  });
  const server = createChatServer([question], {
    onStream() {
      const bytes = new TextEncoder().encode(
        'event: message_start\r\ndata: {"message_id":"r"}\r\n\r\n' +
          'event: text_delta\ndata: {"text":"چه "}\n\n' +
          'event: text_delta\ndata: {"text":"رنگی؟"}\n\nevent: message_end\ndata: {"message_id":"r"}\n\n',
      );
      server.messages.push(reply);
      return new Response(
        new ReadableStream({
          start(c) {
            const split = bytes.findIndex((b) => b > 127) + 1;
            c.enqueue(bytes.slice(0, split));
            c.enqueue(bytes.slice(split));
            c.close();
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    },
  });
  vi.stubGlobal('fetch', server.fetchMock);
  const mount = () =>
    render(
      <StrictMode>
        <Provider store={createAppStore()}>
          <ChatThread caseId={caseId} initialClientId="key" />
        </Provider>
      </StrictMode>,
    );
  const first = mount();
  await screen.findByText(generatedText(reply.content));
  expect(screen.getAllByText(question.content)).toHaveLength(1);
  expect(screen.queryByText(/ناتمام|ارتباط قطع/)).toBeNull();
  first.unmount();
  mount();
  await screen.findByText(generatedText(reply.content));
  expect(server.streamRequests.map((r) => r.body)).toEqual([
    { initial_message_id: 'q' },
  ]);
});

it('keeps a failed passenger draft in account-scoped storage until streaming is accepted', async () => {
  window.localStorage.clear();
  try {
    const server = createChatServer([]);
    const first = renderThread(server);
    await screen.findByText('هنوز پیامی در این پرونده ثبت نشده است.');
    const textarea = screen.getByLabelText('متن پیام');
    fireEvent.change(textarea, { target: { value: 'پیام ذخیره‌نشده' } });
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پیام' }));

    await waitFor(() =>
      expect(
        screen.getByRole('alert').textContent,
      ).toContain('وضعیت پاسخ را دوباره بررسی کنید.'),
    );
    expect((screen.getByLabelText('متن پیام') as HTMLTextAreaElement).value).toBe(
      'پیام ذخیره‌نشده',
    );
    expect(
      window.localStorage.getItem('rahyab:draft:anonymous:case:case-1:chat'),
    ).toBe('پیام ذخیره‌نشده');
    first.unmount();

    server.onStream = () =>
      sseResponse([
        { event: 'message_start', data: { message_id: 'assistant-1' } },
        { event: 'text_delta', data: { text: 'پاسخ' } },
        { event: 'message_end', data: { message_id: 'assistant-1' } },
      ]);
    renderThread(server);
    await screen.findByText('هنوز پیامی در این پرونده ثبت نشده است.');
    expect(
      (screen.getByLabelText('متن پیام') as HTMLTextAreaElement).value,
    ).toBe('پیام ذخیره‌نشده');
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پیام' }));
    await waitFor(() =>
      expect(
        (screen.getByLabelText('متن پیام') as HTMLTextAreaElement).value,
      ).toBe(''),
    );
    expect(
      window.localStorage.getItem('rahyab:draft:anonymous:case:case-1:chat'),
    ).toBeNull();
  } finally {
    window.localStorage.clear();
  }
});

it('rejects premature EOF after text without a matching message_end', async () => {
  const server = createChatServer([], {
    onStream: () =>
      sseResponse([
        { event: 'message_start', data: { message_id: 'reply' } },
        { event: 'text_delta', data: { text: 'ناتمام' } },
        { event: 'message_end', data: { message_id: 'different' } },
      ]),
  });
  vi.stubGlobal('fetch', server.fetchMock);
  await expect(
    chatApi(caseId).stream(
      { initial_message_id: 'question' },
      new AbortController().signal,
      vi.fn(),
    ),
  ).rejects.toThrow('ارتباط قطع شد.');
});
