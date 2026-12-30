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
  author_id: string;
  author_username: string;
  content: string;
  created_at: string;
  client_message_id: string | null;
}

export interface InternalNoteListResponse {
  items: InternalNote[];
  total: number;
  page: number;
  page_size: number;
}
