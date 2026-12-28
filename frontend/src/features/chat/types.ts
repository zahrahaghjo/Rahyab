export type MessageRole = 'passenger' | 'agent' | 'assistant' | 'system';

export type MessageVisibility = 'public' | 'internal';

export interface CaseMessage {
  id: string;
  case_id: string;
  role: MessageRole;
  visibility: MessageVisibility;
  sender_name: string;
  content: string;
  created_at: string;
}
