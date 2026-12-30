import type { Reservation } from '../reservations/types';
import type { Trip } from '../trips/types';

export type CaseStatus =
  'ai_handling' | 'waiting_agent' | 'in_progress' | 'closed';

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
  revision: number;
  created_at: string;
  updated_at: string;
  passenger?: Operator;
}

export interface CaseDetail extends CaseSummary {
  trip: Trip;
}

export interface AgentCaseSummary extends CaseSummary {
  passenger: Operator;
  latest_public_message: string | null;
}

export interface AgentCaseDetail extends AgentCaseSummary {
  trip: Trip;
  assignment_version: number;
  reservation: Reservation | null;
}

export interface AgentCaseListResponse {
  items: AgentCaseSummary[];
  total: number;
  page: number;
  page_size: number;
}

export interface CaseListResponse {
  items: CaseSummary[];
  total: number;
  page: number;
  page_size: number;
}

export interface CreateCaseInput {
  trip_id: string;
  item_type: ItemType;
  description: string;
  client_message_id: string;
}
