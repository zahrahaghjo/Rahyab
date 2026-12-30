export type MessageRole = 'passenger' | 'agent' | 'assistant' | 'system';

export type MessageVisibility = 'public' | 'internal';

export type MessageStreamStatus =
  'streaming' | 'completed' | 'cancelled' | 'failed';

export interface CaseMessage {
  id: string;
  role: MessageRole;
  content: string;
  stream_status: MessageStreamStatus;
  created_at: string;
  client_message_id: string | null;
  can_retry: boolean;
}

export interface MessageListResponse {
  items: CaseMessage[];
  total: number;
  page: number;
  page_size: number;
}

export interface InternalNote {
  id: string;
  role: MessageRole;
  author_id?: string | null;
  content: string;
  created_at: string;
  client_message_id: string | null;
  author_username: string | null;
}

export interface InternalNoteListResponse {
  items: InternalNote[];
  total: number;
  page: number;
  page_size: number;
}
