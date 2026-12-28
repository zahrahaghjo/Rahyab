import { Briefcase, FileText, Headphones, Package } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import type { BadgeTone } from '../../components/common/Badge';
import type { CaseStatus, ItemType } from './types';

export const caseStatusMeta: Record<
  CaseStatus,
  {
    label: string;
    tone: BadgeTone;
    accentClass: string;
  }
> = {
  ai_handling: {
    label: 'در حال بررسی',
    tone: 'info',
    accentClass: 'bg-brand',
  },
  waiting_agent: {
    label: 'در انتظار پشتیبانی',
    tone: 'warning',
    accentClass: 'bg-amber-400',
  },
  in_progress: {
    label: 'در حال پیگیری',
    tone: 'info',
    accentClass: 'bg-sky-400',
  },
  closed: {
    label: 'بسته شده',
    tone: 'success',
    accentClass: 'bg-emerald-500',
  },
};

export const itemTypeMeta: Record<
  ItemType,
  { label: string; icon: LucideIcon }
> = {
  bag: { label: 'کوله پشتی و کیف', icon: Briefcase },
  documents: { label: 'مدارک', icon: FileText },
  electronics: { label: 'لوازم الکترونیکی', icon: Headphones },
  clothing: { label: 'پوشاک', icon: Package },
  other: { label: 'سایر', icon: Package },
};

export const itemTypes = Object.entries(itemTypeMeta).map(([value, meta]) => ({
  value: value as ItemType,
  label: meta.label,
}));
