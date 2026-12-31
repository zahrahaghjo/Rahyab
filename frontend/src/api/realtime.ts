import type { CaseStatus, CaseSummary, Operator } from '../features/cases/types';
import type { CaseMessage } from '../features/chat/types';
import { notifyUnauthorized } from '../features/auth/sessionEvents';
import { resolveApiBaseUrl } from './apiBaseUrl';

export type RealtimeEventType =
  | 'case.created'
  | 'message.created'
  | 'case.assignment_changed'
  | 'case.status_changed';

interface RealtimeEventBase {
  event_id: string;
  case_id: string;
  occurred_at: string;
  sequence: number;
}

export interface CaseCreatedEvent extends RealtimeEventBase {
  event_type: 'case.created';
  case: CaseSummary;
}

export interface MessageCreatedEvent extends RealtimeEventBase {
  event_type: 'message.created';
  message: CaseMessage & { visibility?: 'public' | 'internal' };
}

export interface CaseAssignmentChangedEvent extends RealtimeEventBase {
  event_type: 'case.assignment_changed';
  assigned_agent: Operator | null;
  previous_assigned_agent_id: string | null;
  revision: number;
}

export interface CaseStatusChangedEvent extends RealtimeEventBase {
  event_type: 'case.status_changed';
  status: CaseStatus;
  revision: number;
}

export type CaseRealtimeEvent =
  | CaseAssignmentChangedEvent
  | CaseStatusChangedEvent;

export type RealtimeEvent =
  | CaseCreatedEvent
  | MessageCreatedEvent
  | CaseAssignmentChangedEvent
  | CaseStatusChangedEvent;

interface ParsedFrame {
  id: string | null;
  event: string;
  data: string;
}

export type RealtimeListener = (event: RealtimeEvent) => void;

const DEFAULT_BASE_URL = resolveApiBaseUrl();
const DEFAULT_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 15_000;
const MAX_SEEN_EVENT_IDS = 1_000;

export function createSseParser(onFrame: (frame: ParsedFrame) => void) {
  let buffer = '';
  return (chunk: string) => {
    buffer += chunk;
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? '';
    for (const raw of frames) {
      let id: string | null = null;
      let event = '';
      const data: string[] = [];
      for (const line of raw.split(/\r?\n/)) {
        if (!line || line.startsWith(':')) continue;
        const separator = line.indexOf(':');
        const field = separator === -1 ? line : line.slice(0, separator);
        let value = separator === -1 ? '' : line.slice(separator + 1);
        if (value.startsWith(' ')) value = value.slice(1);
        if (field === 'id') id = value;
        if (field === 'event') event = value;
        if (field === 'data') data.push(value);
      }
      if (event && data.length) {
        onFrame({ id, event, data: data.join('\n') });
      }
    }
  };
}

function parseRealtimeEvent(data: string): RealtimeEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const eventType = record.event_type;
  if (
    typeof record.event_id !== 'string' ||
    typeof record.case_id !== 'string' ||
    typeof record.occurred_at !== 'string' ||
    !Number.isInteger(record.sequence)
  ) {
    return null;
  }
  if (eventType === 'case.created') {
    const createdCase = record.case;
    if (
      typeof createdCase !== 'object' ||
      createdCase === null ||
      typeof (createdCase as Record<string, unknown>).id !== 'string'
    ) {
      return null;
    }
    return value as CaseCreatedEvent;
  }
  if (eventType === 'message.created') {
    if (typeof record.message !== 'object' || record.message === null) {
      return null;
    }
    return value as MessageCreatedEvent;
  }
  if (eventType === 'case.assignment_changed') {
    if (
      typeof record.revision !== 'number' ||
      !('assigned_agent' in record) ||
      !('previous_assigned_agent_id' in record)
    ) {
      return null;
    }
    return value as CaseAssignmentChangedEvent;
  }
  if (eventType === 'case.status_changed') {
    if (typeof record.revision !== 'number' || typeof record.status !== 'string') {
      return null;
    }
    return value as CaseStatusChangedEvent;
  }
  return null;
}

export interface RealtimeConnectionOptions {
  baseUrl?: string;
  fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  random?: () => number;
}

export class RealtimeConnection {
  private readonly baseUrl: string;
  private readonly fetchImpl: (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Promise<Response>;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly random: () => number;
  private readonly listeners = new Set<RealtimeListener>();
  private readonly resyncListeners = new Set<() => void>();
  private controller: AbortController | null = null;
  private generation = 0;
  private running = false;
  private lastSequence = 0;
  private seenEventIds = new Set<string>();

  constructor(options: RealtimeConnectionOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
    this.fetchImpl =
      options.fetchImpl ??
      ((input, init) => fetch(input, init));
    this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BACKOFF_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? MAX_BACKOFF_MS;
    this.random = options.random ?? Math.random;
  }

  subscribe(listener: RealtimeListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onResync(listener: () => void) {
    this.resyncListeners.add(listener);
    return () => {
      this.resyncListeners.delete(listener);
    };
  }

  getLastSequence() {
    return this.lastSequence;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const generation = ++this.generation;
    void this.run(generation);
  }

  stop() {
    this.running = false;
    this.generation += 1;
    this.controller?.abort();
    this.controller = null;
    this.lastSequence = 0;
    this.seenEventIds.clear();
  }

  private active(generation: number) {
    return this.running && this.generation === generation;
  }

  private backoff(attempt: number) {
    const exponential =
      this.baseBackoffMs * 2 ** Math.max(0, attempt - 1);
    const capped = Math.min(exponential, this.maxBackoffMs);
    return capped * (0.5 + this.random() * 0.5);
  }

  private wait(ms: number, generation: number, signal: AbortSignal) {
    return new Promise<void>((resolve) => {
      if (!this.active(generation) || signal.aborted) {
        resolve();
        return;
      }
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        resolve();
      };
      const timer = setTimeout(finish, ms);
      signal.addEventListener('abort', finish, { once: true });
    });
  }

  private deliver(event: RealtimeEvent) {
    if (this.seenEventIds.has(event.event_id)) return;
    if (event.sequence <= this.lastSequence) return;
    try {
      for (const listener of this.listeners) {
        try {
          listener(event);
        } catch {
          // A broken UI listener must not stop the stream or other listeners.
        }
      }
    } finally {
      this.seenEventIds.add(event.event_id);
      if (this.seenEventIds.size > MAX_SEEN_EVENT_IDS) {
        const oldest = this.seenEventIds.values().next().value;
        if (oldest !== undefined) this.seenEventIds.delete(oldest);
      }
      this.lastSequence = Math.max(this.lastSequence, event.sequence);
    }
  }

  private notifyResync() {
    for (const listener of this.resyncListeners) {
      try {
        listener();
      } catch {
        // Resync listeners are UI callbacks; one failure should not block others.
      }
    }
  }

  private async run(generation: number) {
    let attempt = 0;
    while (this.active(generation)) {
      const controller = new AbortController();
      this.controller = controller;
      try {
        const cursor =
          this.lastSequence > 0 ? `?after=${this.lastSequence}` : '';
        const response = await this.fetchImpl(
          `${this.baseUrl}/events/stream${cursor}`,
          {
            credentials: 'include',
            cache: 'no-store',
            headers: { Accept: 'text/event-stream' },
            signal: controller.signal,
          },
        );
        if (!this.active(generation) || controller.signal.aborted) return;
        if (response.status === 401) {
          this.stop();
          notifyUnauthorized();
          return;
        }
        if (response.status === 410) {
          if (response.body) {
            await response.body.cancel().catch(() => undefined);
          }
          this.lastSequence = 0;
          this.seenEventIds.clear();
          this.notifyResync();
          attempt = 0;
          continue;
        }
        if (!response.ok || !response.body) {
          throw new Error('Realtime stream request failed');
        }
        attempt = 0;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const parse = createSseParser((frame) => {
          const event = parseRealtimeEvent(frame.data);
          if (event) this.deliver(event);
        });
        try {
          while (this.active(generation)) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) parse(decoder.decode(value, { stream: true }));
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
        if (!this.active(generation)) return;
        await this.wait(this.backoff(1), generation, controller.signal);
      } catch (error) {
        if (
          !this.active(generation) ||
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === 'AbortError')
        ) {
          return;
        }
        attempt += 1;
        await this.wait(this.backoff(attempt), generation, controller.signal);
      }
    }
  }
}

export const realtimeConnection = new RealtimeConnection();
