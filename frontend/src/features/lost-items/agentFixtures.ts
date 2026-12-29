import type { ItemType } from '../cases/types';

export type FoundItemStatus = 'free' | 'reserved' | 'delivered';

export interface PossibleCaseMatch {
  case_id: string;
  tracking_code: string;
  case_title: string;
  reason: string;
}

export interface FoundItemReportFixture {
  id: string;
  report_code: string;
  item_type: ItemType;
  title: string;
  description: string;
  location: string;
  vehicle: string;
  found_at: string;
  item_status: FoundItemStatus;
  possible_matches: PossibleCaseMatch[];
}

// Static UI fixtures only. They are separate from passenger mock reports and are not persisted.
export const agentFoundItemFixtures: FoundItemReportFixture[] = [
  {
    id: 'found-report-201',
    report_code: 'FI-284193',
    item_type: 'bag',
    title: 'کوله‌پشتی مشکی',
    description: 'کوله‌پشتی مشکی با زیپ نقره‌ای؛ یک دفترچه سبز داخل آن است.',
    location: 'صندلی عقب، سمت راست',
    vehicle: 'پژو ۲۰۷ · ۴۵ ب ۳۲۱ ایران ۶۸',
    found_at: '2026-12-29T08:20:00Z',
    item_status: 'free',
    possible_matches: [
      {
        case_id: 'agent-case-104',
        tracking_code: 'RY-482913',
        case_title: 'کوله‌پشتی مشکی',
        reason: 'رنگ کوله‌پشتی و وجود دفترچه سبز با توضیحات پرونده هم‌خوان است.',
      },
      {
        case_id: 'agent-case-101',
        tracking_code: 'RY-842615',
        case_title: 'کوله‌پشتی مشکی',
        reason: 'نوع و رنگ وسیله مشابه است؛ جزئیات دفترچه در پرونده ذکر نشده.',
      },
    ],
  },
  {
    id: 'found-report-202',
    report_code: 'FI-657120',
    item_type: 'documents',
    title: 'پوشه مدارک آبی',
    description: 'پوشه آبی با چند برگه و یک کارت شناسایی داخل جیب جلویی.',
    location: 'زیر صندلی عقب',
    vehicle: 'سمند · ۲۱ ج ۷۴۱ ایران ۴۴',
    found_at: '2026-12-28T17:35:00Z',
    item_status: 'reserved',
    possible_matches: [
      {
        case_id: 'agent-case-102',
        tracking_code: 'RY-517304',
        case_title: 'پوشه مدارک آبی',
        reason: 'رنگ پوشه و محل پیدا شدن با شرح پرونده هم‌خوان است.',
      },
    ],
  },
  {
    id: 'found-report-203',
    report_code: 'FI-915638',
    item_type: 'electronics',
    title: 'هندزفری بی‌سیم سفید',
    description: 'هندزفری سفید داخل محفظه شارژ کوچک؛ روی در محفظه خطی باریک دیده می‌شود.',
    location: 'ردیف آخر خودرو',
    vehicle: 'دنا پلاس · ۷۸ د ۹۰۲ ایران ۱۱',
    found_at: '2026-12-28T12:10:00Z',
    item_status: 'free',
    possible_matches: [
      {
        case_id: 'agent-case-103',
        tracking_code: 'RY-693180',
        case_title: 'هندزفری بی‌سیم',
        reason: 'رنگ هندزفری و خط روی محفظه با توضیحات پرونده مطابقت دارد.',
      },
    ],
  },
  {
    id: 'found-report-204',
    report_code: 'FI-361074',
    item_type: 'other',
    title: 'چتر تاشوی مشکی',
    description: 'چتر تاشوی مشکی، بدون نشان یا نوشته قابل‌مشاهده.',
    location: 'قسمت بار خودرو',
    vehicle: 'تیبا ۲ · ۱۹ الف ۵۴۰ ایران ۲۲',
    found_at: '2026-12-27T09:50:00Z',
    item_status: 'delivered',
    possible_matches: [],
  },
];

export const foundItemStatusLabels: Record<FoundItemStatus, string> = {
  free: 'آزاد برای بررسی',
  reserved: 'رزروشده',
  delivered: 'تحویل‌شده',
};

export const foundItemStatusTones = {
  free: 'success',
  reserved: 'warning',
  delivered: 'neutral',
} as const;
