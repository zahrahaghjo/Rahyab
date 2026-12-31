export type SummaryStatus = 'draft' | 'approved' | 'rejected' | 'stale';

export interface SupportSummary {
  id: string;
  case_id: string;
  item_specifications: string;
  missing_information: string;
  suggested_question: string;
  version: number;
  status: SummaryStatus;
  source_message_count: number;
  is_stale: boolean;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
}
