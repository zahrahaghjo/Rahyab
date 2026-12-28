import { itemCategoryMeta } from './presentation';
import type { CaseSummary, ItemCategory } from './types';

export const mockCases: CaseSummary[] = [
  {
    id: 'case-1',
    tracking_code: 'RY-482913',
    trip_id: 'trip-1',
    title: 'کوله پشتی',
    item_category: 'bag',
    description:
      'یک کوله پشتی مشکی با زیپ نقره‌ای در صندلی شماره ۱۲ جا گذاشته شده است. داخل آن لپ‌تاپ و دفترچه وجود دارد.',
    status: 'in_progress',
    assigned_operator: { id: 'agent-1', username: 'سارا احمدی' },
    created_at: '2026-12-27T13:10:00Z',
    updated_at: '2026-12-27T14:05:00Z',
  },
  {
    id: 'case-2',
    tracking_code: 'RY-731054',
    trip_id: 'trip-2',
    title: 'مدارک',
    item_category: 'documents',
    description:
      'پوشه آبی رنگ حاوی مدارک و کارت ملی روی صندلی عقب باقی مانده است.',
    status: 'waiting_for_support',
    assigned_operator: null,
    created_at: '2026-12-26T19:00:00Z',
    updated_at: '2026-12-26T19:00:00Z',
  },
  {
    id: 'case-3',
    tracking_code: 'RY-195620',
    trip_id: 'trip-3',
    title: 'لوازم الکترونیکی',
    item_category: 'electronics',
    description:
      'هدفون سفید رنگ به همراه کیس شارژ در ردیف آخر خودرو جا افتاده است.',
    status: 'open',
    assigned_operator: null,
    created_at: '2026-12-24T11:30:00Z',
    updated_at: '2026-12-24T11:30:00Z',
  },
  {
    id: 'case-4',
    tracking_code: 'RY-604817',
    trip_id: 'trip-1',
    title: 'سایر',
    item_category: 'other',
    description: 'چتر مشکی رنگ در قسمت بار خودرو جا گذاشته شده است.',
    status: 'closed',
    assigned_operator: { id: 'agent-2', username: 'رضا نوری' },
    created_at: '2026-12-20T09:00:00Z',
    updated_at: '2026-12-22T16:30:00Z',
  },
];

function generateTrackingCode(): string {
  let code: string;
  do {
    code = `RY-${Math.floor(100000 + Math.random() * 900000)}`;
  } while (mockCases.some((item) => item.tracking_code === code));
  return code;
}

export function getMockCase(
  caseId: string | undefined,
): CaseSummary | undefined {
  return mockCases.find((item) => item.id === caseId);
}

export function createMockCase(input: {
  trip_id: string;
  item_category: ItemCategory;
  description: string;
}): CaseSummary {
  const now = new Date().toISOString();
  const newCase: CaseSummary = {
    id: `case-${Date.now()}`,
    tracking_code: generateTrackingCode(),
    trip_id: input.trip_id,
    title: itemCategoryMeta[input.item_category].label,
    item_category: input.item_category,
    description: input.description,
    status: 'open',
    assigned_operator: null,
    created_at: now,
    updated_at: now,
  };
  mockCases.unshift(newCase);
  return newCase;
}
