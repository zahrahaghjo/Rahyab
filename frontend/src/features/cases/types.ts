export type CaseStatus =
  'ai_handling' | 'waiting_agent' | 'in_progress' | 'closed';

// Temporary presentation values until the backend item_type vocabulary is agreed.
export type ItemType =
  'bag' | 'documents' | 'electronics' | 'clothing' | 'other';

export interface Operator {
  id: string;
  username: string;
}

export interface CaseSummary {
  id: string;
  tracking_code: string;
  trip_id: string;
  title: string;
  item_type: ItemType;
  description: string;
  status: CaseStatus;
  assigned_operator: Operator | null;
  created_at: string;
  updated_at: string;
}
