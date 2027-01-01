import type { CaseMessage } from './types';

function isOptimistic(message: CaseMessage) {
  return (
    message.client_message_id !== null &&
    message.id === message.client_message_id
  );
}

function preferMessage(
  existing: CaseMessage | undefined,
  candidate: CaseMessage,
) {
  if (!existing) return candidate;
  if (
    candidate.stream_status === 'streaming' &&
    (existing.stream_status !== 'streaming' ||
      existing.content.length > candidate.content.length)
  )
    return existing;
  if (isOptimistic(existing) && !isOptimistic(candidate)) return candidate;
  if (!isOptimistic(existing) && isOptimistic(candidate)) return existing;
  if (
    existing.stream_status === 'completed' &&
    candidate.stream_status !== 'completed'
  ) {
    return existing;
  }
  if (
    candidate.stream_status === 'completed' &&
    existing.stream_status !== 'completed'
  ) {
    return candidate;
  }
  return candidate;
}

export function sortMessages(messages: CaseMessage[]) {
  return [...messages].sort(
    (left, right) =>
      new Date(left.created_at).getTime() -
        new Date(right.created_at).getTime() || left.id.localeCompare(right.id),
  );
}

export function mergeMessages(...lists: CaseMessage[][]): CaseMessage[] {
  const byKey = new Map<string, CaseMessage>();
  for (const list of lists) {
    for (const message of list) {
      const key = message.client_message_id
        ? `client:${message.client_message_id}`
        : `id:${message.id}`;
      byKey.set(key, preferMessage(byKey.get(key), message));
    }
  }
  return sortMessages([...byKey.values()]);
}
