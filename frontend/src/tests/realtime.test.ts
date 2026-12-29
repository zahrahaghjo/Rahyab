import { describe, expect, it, vi } from 'vitest';

import { createSseParser, RealtimeConnection } from '../api/realtime';
import type { RealtimeEvent } from '../api/realtime';
import { mergeMessages } from '../features/chat/messages';
import type { CaseMessage } from '../features/chat/types';
import { setUnauthorizedHandler } from '../features/auth/sessionEvents';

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

function messageEvent(sequence: number, id = `evt-${sequence}`): RealtimeEvent {
  return {
    event_id: id,
    event_type: 'message.created',
    case_id: 'case-1',
    occurred_at: '2026-01-01T10:00:00Z',
    sequence,
    message: {
      id: `message-${sequence}`,
      role: 'agent',
      content: 'live',
      stream_status: 'completed',
      created_at: '2026-01-01T10:00:00Z',
      client_message_id: null,
      can_retry: false,
    },
  };
}

function frame(event: RealtimeEvent) {
  return `id: ${event.sequence}\nevent: ${event.event_type}\ndata: ${JSON.stringify(event)}\n\n`;
}

function sseResponse(frames: string[]) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const item of frames) controller.enqueue(encoder.encode(item));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('SSE parser', () => {
  it('parses split chunks, comments, and multiline data', () => {
    const frames: { event: string; id: string | null; data: string }[] = [];
    const parse = createSseParser((item) => frames.push(item));
    parse(': keep-alive\n\nid: 1\nevent: message.created\nda');
    parse('ta: {"a":\ndata: 1}\n\n');
    expect(frames).toEqual([
      { id: '1', event: 'message.created', data: '{"a":\n1}' },
    ]);
  });
});

describe('mergeMessages', () => {
  const base: CaseMessage = {
    id: 'persisted-1',
    role: 'passenger',
    content: 'hello',
    stream_status: 'completed',
    created_at: '2026-01-01T10:00:00Z',
    client_message_id: 'client-1',
    can_retry: false,
  };

  it('reconciles an optimistic message with the persisted one exactly once', () => {
    const optimistic: CaseMessage = {
      ...base,
      id: 'client-1',
      created_at: '2026-01-01T10:00:01Z',
    };
    const merged = mergeMessages([optimistic], [base], [base]);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('persisted-1');
  });

  it('deduplicates by id and keeps chronological order', () => {
    const first: CaseMessage = {
      ...base,
      client_message_id: null,
      created_at: '2026-01-01T10:00:00Z',
    };
    const second: CaseMessage = {
      ...base,
      id: 'persisted-2',
      client_message_id: null,
      created_at: '2026-01-01T10:01:00Z',
    };
    const merged = mergeMessages([second], [first], [second]);
    expect(merged.map((item) => item.id)).toEqual(['persisted-1', 'persisted-2']);
  });
});

describe('RealtimeConnection', () => {
  it('deduplicates repeated events and reconnects from the last sequence', async () => {
    const first = messageEvent(1);
    const second = messageEvent(2);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        sseResponse([frame(first), frame(first), frame(second)]),
      )
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    let unauthorized = false;
    const clearHandler = setUnauthorizedHandler(() => {
      unauthorized = true;
    });
    const connection = new RealtimeConnection({
      baseUrl: 'http://test/api/v1',
      fetchImpl: fetchMock,
      baseBackoffMs: 5,
      maxBackoffMs: 5,
      random: () => 1,
    });
    const events: RealtimeEvent[] = [];
    connection.subscribe((event) => events.push(event));
    connection.start();
    try {
      await waitUntil(() => unauthorized);
    } finally {
      connection.stop();
      clearHandler();
    }
    expect(events.map((event) => event.sequence)).toEqual([1, 2]);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://test/api/v1/events/stream?after=0',
    );
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://test/api/v1/events/stream?after=2',
    );
  });

  it('resets the cursor and notifies resync on 410', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(sseResponse([frame(messageEvent(2))]))
      .mockResolvedValueOnce(new Response(null, { status: 410 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    let resyncCount = 0;
    let unauthorized = false;
    const clearHandler = setUnauthorizedHandler(() => {
      unauthorized = true;
    });
    const connection = new RealtimeConnection({
      baseUrl: 'http://test/api/v1',
      fetchImpl: fetchMock,
      baseBackoffMs: 5,
      maxBackoffMs: 5,
      random: () => 1,
    });
    connection.onResync(() => {
      resyncCount += 1;
    });
    connection.start();
    try {
      await waitUntil(() => unauthorized);
    } finally {
      connection.stop();
      clearHandler();
    }
    expect(resyncCount).toBe(1);
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://test/api/v1/events/stream?after=2',
    );
    expect(fetchMock.mock.calls[2][0]).toBe(
      'http://test/api/v1/events/stream?after=0',
    );
  });
});
