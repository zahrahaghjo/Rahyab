import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { toast } from '@yusufceng1z/ding-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAppStore } from '../app/store';
import { AuthProvider } from '../features/auth';
import type { AuthUser } from '../features/auth';
import type { CaseSummary } from '../features/cases';
import { RealtimeProvider, realtimeConnection } from '../features/realtime';
import type { RealtimeEvent } from '../features/realtime';

const encoder = new TextEncoder();

const agentOne: AuthUser = {
  id: 'agent-1',
  username: 'agent-one',
  role: 'agent',
};
const agentTwo: AuthUser = {
  id: 'agent-2',
  username: 'agent-two',
  role: 'agent',
};
const agentThree: AuthUser = {
  id: 'agent-3',
  username: 'agent-three',
  role: 'agent',
};
const passenger: AuthUser = {
  id: 'passenger-1',
  username: 'passenger-one',
  role: 'passenger',
};

function waitUntil(check: () => boolean, timeout = 4000) {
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
      setTimeout(tick, 10);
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

function setupFetch(
  user: AuthUser,
  streamOverride?: (call: number) => Response | null,
) {
  const streams: {
    stream: ReturnType<typeof createEventStream>;
    after: string | null;
  }[] = [];
  let streamCalls = 0;
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      if (path === '/api/v1/auth/me' && method === 'GET') {
        return jsonResponse(user);
      }
      if (path === '/api/v1/events/stream' && method === 'GET') {
        streamCalls += 1;
        const override = streamOverride?.(streamCalls);
        if (override) return override;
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

function renderProvider(user: AuthUser) {
  setupFetch(user);
  return render(
    <Provider store={createAppStore()}>
      <AuthProvider>
        <RealtimeProvider>
          <div>app</div>
        </RealtimeProvider>
      </AuthProvider>
    </Provider>,
  );
}

const baseEvent = {
  event_id: 'event-1',
  case_id: 'case-1',
  occurred_at: '2026-01-01T10:01:00Z',
};

const caseSummary: CaseSummary = {
  id: 'case-new',
  tracking_code: 'RY-654321',
  trip_id: 'trip-1',
  title: 'کیف تازه',
  item_type: 'bag',
  description: 'توضیح پرونده تازه',
  status: 'ai_handling',
  assigned_operator: null,
  revision: 0,
  created_at: '2026-01-01T10:02:00Z',
  updated_at: '2026-01-01T10:02:00Z',
};

async function waitForStream() {
  await waitUntil(() => activeStream !== null);
}

afterEach(() => {
  toast.dismiss();
  activeStream?.close();
  activeStream = null;
  realtimeConnection.stop();
  vi.restoreAllMocks();
});

describe('Realtime case notifications', () => {
  it('notifies agents when a new case is created with its tracking code', async () => {
    const infoSpy = vi.spyOn(toast, 'info');
    renderProvider(agentOne);
    await waitForStream();

    activeStream!.send({
      ...baseEvent,
      event_id: 'created-1',
      case_id: 'case-new',
      event_type: 'case.created',
      sequence: 1,
      case: caseSummary,
    });

    await waitForStream();
    expect(
      await screen.findAllByText('پرونده جدیدی ایجاد شد'),
    ).not.toHaveLength(0);
    expect(screen.getByText('کد پیگیری: RY-654321')).not.toBeNull();
    expect(infoSpy).toHaveBeenCalledWith(
      'پرونده جدیدی ایجاد شد',
      expect.objectContaining({
        description: 'کد پیگیری: RY-654321',
        action: expect.objectContaining({ label: 'مشاهده پرونده' }),
      }),
    );
  });

  it('confirms a successful claim to the new assignee', async () => {
    const successSpy = vi.spyOn(toast, 'success');
    renderProvider(agentOne);
    await waitForStream();

    activeStream!.send({
      ...baseEvent,
      event_id: 'claimed-self',
      event_type: 'case.assignment_changed',
      sequence: 1,
      assigned_agent: { id: agentOne.id, username: agentOne.username },
      previous_assigned_agent_id: null,
      revision: 1,
    });

    expect(
      await screen.findAllByText('پرونده با موفقیت به شما اختصاص داده شد'),
    ).not.toHaveLength(0);
    expect(successSpy).toHaveBeenCalledWith(
      'پرونده با موفقیت به شما اختصاص داده شد',
      expect.any(Object),
    );
  });

  it('informs other agents when another agent claims a case', async () => {
    const infoSpy = vi.spyOn(toast, 'info');
    renderProvider(agentTwo);
    await waitForStream();

    activeStream!.send({
      ...baseEvent,
      event_id: 'claimed-other',
      event_type: 'case.assignment_changed',
      sequence: 1,
      assigned_agent: { id: agentOne.id, username: agentOne.username },
      previous_assigned_agent_id: null,
      revision: 1,
    });

    expect(
      await screen.findAllByText('این پرونده توسط کارشناس دیگری دریافت شد'),
    ).not.toHaveLength(0);
    expect(infoSpy).toHaveBeenCalledWith(
      'این پرونده توسط کارشناس دیگری دریافت شد',
      expect.any(Object),
    );
  });

  it('warns the previous assignee when a case is reassigned', async () => {
    const warningSpy = vi.spyOn(toast, 'warning');
    renderProvider(agentOne);
    await waitForStream();

    activeStream!.send({
      ...baseEvent,
      event_id: 'reassigned-previous',
      event_type: 'case.assignment_changed',
      sequence: 1,
      assigned_agent: { id: agentTwo.id, username: agentTwo.username },
      previous_assigned_agent_id: agentOne.id,
      revision: 2,
    });

    expect(
      await screen.findAllByText('مسئولیت این پرونده به کارشناس دیگری منتقل شد'),
    ).not.toHaveLength(0);
    expect(warningSpy).toHaveBeenCalledWith(
      'مسئولیت این پرونده به کارشناس دیگری منتقل شد',
      expect.any(Object),
    );
  });

  it('notifies the new assignee when a case is reassigned to them', async () => {
    const successSpy = vi.spyOn(toast, 'success');
    renderProvider(agentTwo);
    await waitForStream();

    activeStream!.send({
      ...baseEvent,
      event_id: 'reassigned-new',
      event_type: 'case.assignment_changed',
      sequence: 1,
      assigned_agent: { id: agentTwo.id, username: agentTwo.username },
      previous_assigned_agent_id: agentOne.id,
      revision: 2,
    });

    expect(
      await screen.findAllByText('یک پرونده جدید به شما اختصاص داده شد'),
    ).not.toHaveLength(0);
    expect(successSpy).toHaveBeenCalledWith(
      'یک پرونده جدید به شما اختصاص داده شد',
      expect.any(Object),
    );
  });

  it('does not notify passengers about agent case events', async () => {
    const infoSpy = vi.spyOn(toast, 'info');
    const successSpy = vi.spyOn(toast, 'success');
    const warningSpy = vi.spyOn(toast, 'warning');
    renderProvider(passenger);
    await waitForStream();

    activeStream!.send({
      ...baseEvent,
      event_id: 'passenger-created',
      event_type: 'case.created',
      sequence: 1,
      case: caseSummary,
    });
    activeStream!.send({
      ...baseEvent,
      event_id: 'passenger-assigned',
      event_type: 'case.assignment_changed',
      sequence: 2,
      assigned_agent: { id: agentOne.id, username: agentOne.username },
      previous_assigned_agent_id: null,
      revision: 1,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(infoSpy).not.toHaveBeenCalled();
    expect(successSpy).not.toHaveBeenCalled();
    expect(warningSpy).not.toHaveBeenCalled();
  });

  it('ignores reassignment events for unrelated agents and same-agent updates', async () => {
    const infoSpy = vi.spyOn(toast, 'info');
    const successSpy = vi.spyOn(toast, 'success');
    const warningSpy = vi.spyOn(toast, 'warning');
    renderProvider(agentThree);
    await waitForStream();

    activeStream!.send({
      ...baseEvent,
      event_id: 'unrelated-reassign',
      event_type: 'case.assignment_changed',
      sequence: 1,
      assigned_agent: { id: agentTwo.id, username: agentTwo.username },
      previous_assigned_agent_id: agentOne.id,
      revision: 2,
    });
    activeStream!.send({
      ...baseEvent,
      event_id: 'same-agent',
      event_type: 'case.assignment_changed',
      sequence: 2,
      assigned_agent: { id: agentOne.id, username: agentOne.username },
      previous_assigned_agent_id: agentOne.id,
      revision: 3,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(infoSpy).not.toHaveBeenCalled();
    expect(successSpy).not.toHaveBeenCalled();
    expect(warningSpy).not.toHaveBeenCalled();
  });

  it('does not duplicate a notification after reconnect and resync', async () => {
    const infoSpy = vi.spyOn(toast, 'info');
    const { streams } = setupFetch(agentOne, (call) =>
      call === 2 ? new Response(null, { status: 410 }) : null,
    );

    render(
      <Provider store={createAppStore()}>
        <AuthProvider>
          <RealtimeProvider>
            <div>app</div>
          </RealtimeProvider>
        </AuthProvider>
      </Provider>,
    );
    await waitForStream();

    const event: RealtimeEvent = {
      ...baseEvent,
      event_id: 'reconnect-1',
      event_type: 'case.created',
      sequence: 1,
      case: caseSummary,
    };
    activeStream!.send(event);
    await waitUntil(() => infoSpy.mock.calls.length === 1);

    activeStream!.close();
    await waitUntil(() => streams.length === 2, 5000);
    activeStream!.send(event);
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(infoSpy).toHaveBeenCalledTimes(1);
  });

  it('renders notifications when optional fields are missing', async () => {
    const infoSpy = vi.spyOn(toast, 'info');
    renderProvider(agentOne);
    await waitForStream();

    activeStream!.send({
      ...baseEvent,
      event_id: 'missing-fields',
      event_type: 'case.created',
      sequence: 1,
      case: { id: 'case-new' } as CaseSummary,
    });

    expect(
      await screen.findAllByText('پرونده جدیدی ایجاد شد'),
    ).not.toHaveLength(0);
    expect(screen.queryByText(/undefined/)).toBeNull();
    expect(infoSpy.mock.calls[0][1]).not.toHaveProperty('description');
  });
});
