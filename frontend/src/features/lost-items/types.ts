import type { CaseStatus, ItemType } from '../cases/types';

export type FoundItemStatus = 'free' | 'reserved' | 'delivered';
export type FoundReportStatus = 'active' | 'merged';

export interface VehicleOption {
  id: string;
  model: string;
  plate_number: string;
}

export interface MatchReason {
  field: string;
  message: string;
}

export interface FoundReport {
  id: string;
  tracking_code: string;
  found_item_id: string;
  item_status: FoundItemStatus;
  vehicle_id: string;
  item_type: ItemType;
  description: string;
  location: string;
  found_at: string;
  status: FoundReportStatus;
  merged_into_id: string | null;
}

export interface FoundItem {
  id: string;
  vehicle_id: string;
  item_type: ItemType;
  description: string;
  location: string;
  private_marker: string;
  status: FoundItemStatus;
  found_at: string;
  created_at: string;
  reports: FoundReport[];
}

export interface FoundItemListResponse {
  items: FoundItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface FoundReportListResponse {
  items: FoundReport[];
  total: number;
  page: number;
  page_size: number;
}

export interface FoundItemCreatedResponse {
  found_item_id: string;
  found_report: FoundReport;
}

export interface FoundItemCreateInput {
  vehicle_id: string;
  item_type: ItemType;
  description: string;
  location: string;
  private_marker: string;
  found_at: string;
}

export interface FoundItemUpdateInput {
  vehicle_id?: string;
  item_type?: ItemType;
  description?: string;
  location?: string;
  private_marker?: string;
  found_at?: string;
}

export interface FoundReportUpdateInput {
  vehicle_id?: string;
  item_type?: ItemType;
  description?: string;
  location?: string;
  found_at?: string;
}

export interface CaseMatchesResponse {
  case_id: string;
  items: {
    found_item: FoundItem;
    score: number;
    reasons: MatchReason[];
  }[];
  total: number;
}

export interface ReportCaseMatch {
  case_id: string;
  tracking_code: string;
  title: string;
  item_type: ItemType;
  status: CaseStatus;
  passenger_username: string;
  score: number;
  reasons: MatchReason[];
}

export interface ReportMatchesResponse {
  report_id: string;
  items: ReportCaseMatch[];
  total: number;
}

export interface DuplicateCandidate {
  report: FoundReport;
  score: number;
  reasons: MatchReason[];
}

export interface DuplicateCandidatesResponse {
  source_report: FoundReport;
  candidates: DuplicateCandidate[];
}

export interface MergeReportsResponse {
  canonical_found_item_id: string;
  canonical_tracking_code: string;
  tracking_codes: string[];
  item_status: FoundItemStatus;
  merged: boolean;
}
