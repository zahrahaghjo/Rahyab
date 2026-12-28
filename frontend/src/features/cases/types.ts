export type CaseStatus =
  | 'open'
  | 'waiting_for_user'
  | 'waiting_for_support'
  | 'in_progress'
  | 'resolved'
  | 'closed';

export type ItemCategory =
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
  item_category: ItemCategory;
  description: string;
  status: CaseStatus;
  assigned_operator: Operator | null;
  created_at: string;
  updated_at: string;
}
