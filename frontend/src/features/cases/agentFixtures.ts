import type { CaseStatus, ItemType, Operator } from './types';

export type AgentQueue = 'waiting' | 'assigned' | 'closed';

export interface AgentCaseFixture {
  id: string;
  tracking_code: string;
  title: string;
  item_type: ItemType;
  description: string;
  status: CaseStatus;
  queue: AgentQueue;
  passenger_name: string;
  assigned_operator: Operator | null;
  latest_public_message: string;
  updated_at: string;
}

// Static UI fixtures only. These records do not represent persisted or live cases.
export const agentCaseFixtures: AgentCaseFixture[] = [
  {
    id: 'agent-case-101',
    tracking_code: 'RY-842615',
    title: 'کوله‌پشتی مشکی',
    item_type: 'bag',
    description: 'کوله‌پشتی مشکی با زیپ نقره‌ای که نزدیک صندلی شماره ۱۲ جا مانده است.',
    status: 'waiting_agent',
    queue: 'waiting',
    passenger_name: 'ندا ک.',
    assigned_operator: null,
    latest_public_message: 'بعد از پیاده‌شدن از خودرو متوجه شدم کوله‌پشتی‌ام نیست.',
    updated_at: '2026-12-29T08:42:00Z',
  },
  {
    id: 'agent-case-102',
    tracking_code: 'RY-517304',
    title: 'پوشه مدارک آبی',
    item_type: 'documents',
    description: 'پوشه‌ای آبی‌رنگ که مدارک سفر داخل آن بوده است.',
    status: 'waiting_agent',
    queue: 'waiting',
    passenger_name: 'آرمان د.',
    assigned_operator: null,
    latest_public_message: 'احتمال می‌دهم زیر صندلی عقب جا مانده باشد.',
    updated_at: '2026-12-29T07:25:00Z',
  },
  {
    id: 'agent-case-103',
    tracking_code: 'RY-693180',
    title: 'هندزفری بی‌سیم',
    item_type: 'electronics',
    description: 'هندزفری بی‌سیم سفیدرنگ با محفظه شارژ کوچک.',
    status: 'waiting_agent',
    queue: 'waiting',
    passenger_name: 'مینا ر.',
    assigned_operator: null,
    latest_public_message: 'روی درِ محفظه یک خط کوچک وجود دارد.',
    updated_at: '2026-12-28T20:10:00Z',
  },
  {
    id: 'agent-case-104',
    tracking_code: 'RY-482913',
    title: 'کوله‌پشتی مشکی',
    item_type: 'bag',
    description: 'کوله‌پشتی مشکی با زیپ نقره‌ای و یک دفترچه درون آن.',
    status: 'in_progress',
    queue: 'assigned',
    passenger_name: 'سارا م.',
    assigned_operator: { id: 'agent-demo-1', username: 'agent-demo' },
    latest_public_message: 'جلد دفترچه سبزرنگ است.',
    updated_at: '2026-12-29T08:05:00Z',
  },
  {
    id: 'agent-case-105',
    tracking_code: 'RY-731054',
    title: 'کیف مدارک سفر',
    item_type: 'documents',
    description: 'کیف مدارک قهوه‌ای با کارت مشخصات در جیب جلویی.',
    status: 'in_progress',
    queue: 'assigned',
    passenger_name: 'امید پ.',
    assigned_operator: { id: 'agent-demo-1', username: 'agent-demo' },
    latest_public_message: 'کارت مشخصات هنوز داخل کیف است.',
    updated_at: '2026-12-28T18:35:00Z',
  },
  {
    id: 'agent-case-106',
    tracking_code: 'RY-604817',
    title: 'چتر مشکی',
    item_type: 'other',
    description: 'چتر تاشوی مشکی که در قسمت صندوق خودرو جا مانده است.',
    status: 'closed',
    queue: 'closed',
    passenger_name: 'لیلا ه.',
    assigned_operator: { id: 'agent-demo-2', username: 'agent-demo-2' },
    latest_public_message: 'ممنون که موضوع را پیگیری کردید.',
    updated_at: '2026-12-27T16:30:00Z',
  },
  {
    id: 'agent-case-107',
    tracking_code: 'RY-295748',
    title: 'شال‌گردن خاکستری',
    item_type: 'clothing',
    description: 'شال‌گردن نرم خاکستری با یک خط باریک آبی.',
    status: 'closed',
    queue: 'closed',
    passenger_name: 'رضا ت.',
    assigned_operator: { id: 'agent-demo-2', username: 'agent-demo-2' },
    latest_public_message: 'وسیله را تحویل گرفتم؛ پرونده را می‌توان بست.',
    updated_at: '2026-12-26T12:15:00Z',
  },
];

export const agentItemTypeLabels: Record<ItemType, string> = {
  bag: 'کیف و کوله‌پشتی',
  documents: 'مدارک',
  electronics: 'وسایل الکترونیکی',
  clothing: 'پوشاک',
  other: 'سایر',
};

export const agentQueueLabels: Record<AgentQueue, string> = {
  waiting: 'در انتظار کارشناس',
  assigned: 'پرونده‌های ارجاع‌شده به من',
  closed: 'پرونده‌های بسته‌شده',
};
