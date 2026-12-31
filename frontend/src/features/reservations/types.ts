export type ReservationStatus = 'active' | 'cancelled' | 'delivered';

export interface Reservation {
  id: string;
  found_item_id: string;
  found_report_id: string | null;
  case_id: string;
  case_revision: number;
  agent_id: string;
  status: ReservationStatus;
  reason: string;
  cancelled_reason: string | null;
  reserved_at: string;
  cancelled_at: string | null;
  delivered_at: string | null;
}

export interface HandoverResponse {
  reservation: Reservation;
  case: {
    case_id: string;
    status: 'closed';
    revision: number;
  };
}

export interface CloseCaseResponse {
  case_id: string;
  status: 'closed';
  revision: number;
}
