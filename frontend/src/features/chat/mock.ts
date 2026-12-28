import { mockCases } from '../cases';
import type { CaseMessage } from './types';

export const mockCaseMessages: Record<string, CaseMessage[]> = {};

for (const item of mockCases) {
  mockCaseMessages[item.id] = [
    {
      id: `${item.id}-initial`,
      case_id: item.id,
      sender: 'passenger',
      message_type: 'text',
      sender_name: 'شما',
      content: item.description,
      created_at: item.created_at,
    },
  ];
}

mockCaseMessages['case-1'].push(
  {
    id: 'case-1-msg-2',
    case_id: 'case-1',
    sender: 'assistant',
    message_type: 'text',
    sender_name: 'دستیار هوشمند',
    content:
      'پرونده شما ثبت شد. لطفاً مشخص کنید کوله پشتی چه نشانه یا برچسب خاصی دارد تا جست‌وجو دقیق‌تر انجام شود.',
    created_at: '2026-12-27T13:10:15Z',
  },
  {
    id: 'case-1-msg-3',
    case_id: 'case-1',
    sender: 'passenger',
    message_type: 'text',
    sender_name: 'شما',
    content: 'روی بند کوله یک آویز کوچک آبی رنگ وجود دارد.',
    created_at: '2026-12-27T13:12:00Z',
  },
  {
    id: 'case-1-msg-4',
    case_id: 'case-1',
    sender: 'support_agent',
    message_type: 'text',
    sender_name: 'سارا احمدی',
    content:
      'سلام، پرونده شما را بررسی کردم. با راننده سفر تماس گرفته شد و در حال پیگیری مدارک هستیم. به‌زودی نتیجه را اطلاع می‌دهم.',
    created_at: '2026-12-27T14:05:00Z',
  },
);

mockCaseMessages['case-2'].push({
  id: 'case-2-msg-2',
  case_id: 'case-2',
  sender: 'assistant',
  message_type: 'text',
  sender_name: 'دستیار هوشمند',
  content: 'اطلاعات ثبت شد. به محض تخصیص اپراتور، بررسی پرونده آغاز خواهد شد.',
  created_at: '2026-12-26T19:00:20Z',
});

mockCaseMessages['case-3'].push({
  id: 'case-3-msg-2',
  case_id: 'case-3',
  sender: 'assistant',
  message_type: 'text',
  sender_name: 'دستیار هوشمند',
  content: 'پرونده شما ثبت شد و در انتظار بررسی قرار گرفت.',
  created_at: '2026-12-24T11:30:20Z',
});

mockCaseMessages['case-4'].push({
  id: 'case-4-msg-2',
  case_id: 'case-4',
  sender: 'support_agent',
  message_type: 'text',
  sender_name: 'رضا نوری',
  content: 'چتر پیدا شد و به مسافر تحویل داده شد. پرونده بسته شد.',
  created_at: '2026-12-22T16:30:00Z',
});

export function getMockCaseMessages(caseId: string | undefined): CaseMessage[] {
  return caseId ? (mockCaseMessages[caseId] ?? []) : [];
}

export function createPassengerMessage(
  caseId: string,
  content: string,
): CaseMessage {
  return {
    id: `msg-${Date.now()}`,
    case_id: caseId,
    sender: 'passenger',
    message_type: 'text',
    sender_name: 'شما',
    content,
    created_at: new Date().toISOString(),
  };
}

export function addMockCaseMessage(caseId: string, message: CaseMessage) {
  if (!mockCaseMessages[caseId]) {
    mockCaseMessages[caseId] = [];
  }
  mockCaseMessages[caseId].push(message);
}
