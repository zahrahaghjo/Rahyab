export type AgentReservationStatus = 'active' | 'cancelled' | 'delivered';

export interface AgentReservationFixture {
  id: string;
  case_id: string;
  found_report_id: string;
  report_code: string;
  item_title: string;
  status: AgentReservationStatus;
  reason: string;
  created_at: string;
  agent_username: string;
  cancellation_reason?: string;
  handed_over_at?: string;
}

// Static UI fixture only; this reservation is not loaded from or saved to an API.
export const agentReservationFixtures: AgentReservationFixture[] = [
  {
    id: 'preview-reservation-302',
    case_id: 'agent-case-102',
    found_report_id: 'found-report-202',
    report_code: 'FI-657120',
    item_title: 'پوشه مدارک آبی',
    status: 'active',
    reason: 'رنگ پوشه و محل پیدا شدن با شرح پرونده هم‌خوان است.',
    created_at: '2026-12-29T09:10:00Z',
    agent_username: 'agent-demo',
  },
];

export const reservationStatusLabels: Record<AgentReservationStatus, string> = {
  active: 'رزرو فعال',
  cancelled: 'رزرو لغوشده',
  delivered: 'تحویل‌شده',
};
