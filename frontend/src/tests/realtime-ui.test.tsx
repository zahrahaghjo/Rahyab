import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useGetCaseByIdQuery } from '../api/casesApi';
import { createAppStore } from '../app/store';
import { AuthProvider } from '../features/auth';
import { ChatThread } from '../features/chat';
import type { CaseMessage } from '../features/chat';
import { RealtimeProvider, realtimeConnection } from '../features/realtime';
import type { RealtimeEvent } from '../features/realtime';

const encoder = new TextEncoder();

function waitUntil(check: () => boolean, timeout = 2000) {
  return new Promise<void>((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (check()) {
        resolve();
        return;
      }
      if (Date.now() - started > timeout) {
        reject(new Error('Timed out waiting for condition'));
        return;
      }
      setTimeout(tick, 5);
    };
    tick();
  });
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function frame(event: RealtimeEvent) {
  return encoder.encode(
    `id: ${event.sequence}\nevent: ${event.event_type}\ndata: ${JSON.stringify(event)}\n\n`,
  );
}

function createEventStream() {
  let controller: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    start(value) {
      controller = value;
    },
  });
  return {
    stream,
    send(event: RealtimeEvent) {
      if (!closed) controller.enqueue(frame(event));
    },
    close() {
      if (!closed) {
        closed = true;
        controller.close();
      }
    },
  };
}

let activeStream: ReturnType<typeof createEventStream> | null = null;

function setupFetch(options: {
  messages?: unknown[];
  caseDetail?: unknown;
}) {
  const streams: {
    stream: ReturnType<typeof createEventStream>;
    after: string | null;
  }[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      if (path === '/api/v1/auth/me' && method === 'GET') {
        return jsonResponse({
          id: 'passenger-id',
          username: 'passenger-a',
          role: 'passenger',
        });
      }
      if (path.endsWith('/messages') && method === 'GET') {
        const items = options.messages ?? [];
        return jsonResponse({
          items,
          total: items.length,
          page: 1,
          page_size: 100,
        });
      }
      if (path === '/api/v1/cases/case-1' && method === 'GET') {
        return jsonResponse(options.caseDetail);
      }
      if (path === '/api/v1/events/stream' && method === 'GET') {
        const stream = createEventStream();
        activeStream = stream;
        streams.push({
          stream,
          after: new URL(url).searchParams.get('after'),
        });
        init?.signal?.addEventListener('abort', () => stream.close());
        return new Response(stream.stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, streams };
}

function renderWithProviders(ui: React.ReactNode) {
  const store = createAppStore();
  return render(
    <Provider store={store}>
      <AuthProvider>
        <RealtimeProvider>{ui}</RealtimeProvider>
      </AuthProvider>
    </Provider>,
  );
}

afterEach(() => {
  activeStream?.close();
  activeStream = null;
  realtimeConnection.stop();
});

const message = (
  id: string,
  role: 'passenger' | 'agent',
  content: string,
  createdAt: string,
  clientMessageId: string | null = null,
): CaseMessage => ({
  id,
  role,
  content,
  stream_status: 'completed',
  created_at: createdAt,
  client_message_id: clientMessageId,
  can_retry: false,
});

const baseEvent = {
  event_id: 'event-0',
  case_id: 'case-1',
  occurred_at: '2026-01-01T10:01:00Z',
};

describe('Realtime frontend integration', () => {
  it('shows live messages once and keeps the draft untouched', async () => {
    setupFetch({
      messages: [
        message(
          'message-1',
          'passenger',
          'پیام قبلی',
          '2026-01-01T10:00:00Z',
          'client-0',
        ),
      ],
    });
    renderWithProviders(<ChatThread caseId="case-1" />);
    await screen.findByText('پیام قبلی');
    await waitUntil(() => activeStream !== null);

    const input = screen.getByLabelText('متن پیام') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'پیش‌نویس من' } });

    const event: RealtimeEvent = {
      ...baseEvent,
      event_id: 'event-1',
      event_type: 'message.created',
      sequence: 1,
      message: message(
        'message-2',
        'agent',
        'پاسخ زنده',
        '2026-01-01T10:01:00Z',
      ),
    };
    const started = Date.now();
    activeStream!.send(event);
    activeStream!.send(event);

    await waitUntil(() => screen.queryByText('پاسخ زنده') !== null);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(screen.getAllByText('پاسخ زنده')).toHaveLength(1);
    expect(input.value).toBe('پیش‌نویس من');
  });

  it('recovers missed events after reconnect without losing the draft or duplicating messages', async () => {
    const { streams } = setupFetch({
      messages: [
        message(
          'message-1',
          'passenger',
          'پیام قبلی',
          '2026-01-01T10:00:00Z',
          'client-0',
        ),
      ],
    });
    renderWithProviders(<ChatThread caseId="case-1" />);
    await screen.findByText('پیام قبلی');
    await waitUntil(() => streams.length === 1);

    const input = screen.getByLabelText('متن پیام') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'پیش‌نویس پایدار' } });

    streams[0].stream.send({
      ...baseEvent,
      event_id: 'event-1',
      event_type: 'message.created',
      sequence: 1,
      message: message(
        'message-2',
        'agent',
        'پیام اول',
        '2026-01-01T10:01:00Z',
      ),
    });
    await screen.findByText('پیام اول');
    expect(input.value).toBe('پیش‌نویس پایدار');

    streams[0].stream.close();
    await waitUntil(() => streams.length === 2, 4000);
    expect(streams[1].after).toBe('1');

    streams[1].stream.send({
      ...baseEvent,
      event_id: 'event-2',
      event_type: 'case.assignment_changed',
      sequence: 2,
      assigned_agent: { id: 'agent-1', username: 'agent-live' },
      previous_assigned_agent_id: null,
      revision: 2,
    });
    streams[1].stream.send({
      ...baseEvent,
      event_id: 'event-3',
      event_type: 'message.created',
      sequence: 3,
      message: message(
        'message-3',
        'agent',
        'پیام جامانده',
        '2026-01-01T10:02:00Z',
      ),
    });
    streams[1].stream.send({
      ...baseEvent,
      event_id: 'event-3',
      event_type: 'message.created',
      sequence: 3,
      message: message(
        'message-3',
        'agent',
        'پیام جامانده',
        '2026-01-01T10:02:00Z',
      ),
    });

    await screen.findByText('پیام جامانده');
    expect(screen.getAllByText('پیام جامانده')).toHaveLength(1);
    expect(input.value).toBe('پیش‌نویس پایدار');
  });

  it('updates cached case assignment and status within revision order', async () => {
    setupFetch({
      caseDetail: {
        id: 'case-1',
        tracking_code: 'RY-123456',
        trip_id: 'trip-1',
        title: 'کوله پشتی',
        item_type: 'bag',
        description: 'توضیح پرونده',
        status: 'waiting_agent',
        assigned_operator: null,
        revision: 1,
        created_at: '2026-01-01T10:00:00Z',
        updated_at: '2026-01-01T10:00:00Z',
        trip: {
          id: 'trip-1',
          vehicle: { id: 'v1', model: 'Volvo', plate_number: '11' },
          driver_name: 'Driver',
          started_at: '2026-01-01T09:00:00Z',
          ended_at: null,
        },
      },
    });

    function CaseProbe() {
      const { data } = useGetCaseByIdQuery('case-1');
      return (
        <output>
          {data?.assigned_operator?.username ?? 'none'}|
          {data?.status ?? 'loading'}|{data?.revision ?? 0}|
          {data?.description ?? ''}
        </output>
      );
    }

    renderWithProviders(<CaseProbe />);
    await screen.findByText('none|waiting_agent|1|توضیح پرونده');
    await waitUntil(() => activeStream !== null);

    activeStream!.send({
      ...baseEvent,
      event_id: 'event-1',
      event_type: 'case.assignment_changed',
      sequence: 1,
      assigned_agent: { id: 'agent-1', username: 'agent-live' },
      previous_assigned_agent_id: null,
      revision: 2,
    });
    await screen.findByText('agent-live|waiting_agent|2|توضیح پرونده');

    activeStream!.send({
      ...baseEvent,
      event_id: 'event-2',
      event_type: 'case.status_changed',
      sequence: 2,
      status: 'in_progress',
      revision: 3,
    });
    await screen.findByText('agent-live|in_progress|3|توضیح پرونده');

    activeStream!.send({
      ...baseEvent,
      event_id: 'event-3',
      event_type: 'case.assignment_changed',
      sequence: 3,
      assigned_agent: { id: 'agent-2', username: 'stale' },
      previous_assigned_agent_id: 'agent-1',
      revision: 1,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.getByText('agent-live|in_progress|3|توضیح پرونده'),
    ).toBeTruthy();
  });
});
