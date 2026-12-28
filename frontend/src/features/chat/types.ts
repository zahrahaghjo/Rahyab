export type MessageSender =
  'passenger' | 'driver' | 'support_agent' | 'assistant';

export type MessageType = 'text' | 'system' | 'internal_note';

export interface CaseMessage {
  id: string;
  case_id: string;
  sender: MessageSender;
  message_type: MessageType;
  sender_name: string;
  content: string;
  created_at: string;
}
