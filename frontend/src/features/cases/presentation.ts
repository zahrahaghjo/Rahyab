import { Briefcase, FileText, Headphones, Package } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import type { BadgeTone } from '../../components/common/Badge';
import type { CaseStatus, ItemCategory } from './types';

export const caseStatusMeta: Record<
  CaseStatus,
  {
    label: string;
    tone: BadgeTone;
    accentClass: string;
  }
> = {
  open: { label: 'باز', tone: 'info', accentClass: 'bg-sky-400' },
  waiting_for_user: {
    label: 'در انتظار پاسخ شما',
    tone: 'warning',
    accentClass: 'bg-amber-400',
  },
  waiting_for_support: {
    label: 'در انتظار پشتیبانی',
    tone: 'warning',
    accentClass: 'bg-amber-400',
  },
  in_progress: {
    label: 'در حال بررسی',
    tone: 'info',
    accentClass: 'bg-brand',
  },
  resolved: {
    label: 'حل شده',
    tone: 'success',
    accentClass: 'bg-emerald-500',
  },
  closed: {
    label: 'بسته شده',
    tone: 'success',
    accentClass: 'bg-emerald-500',
  },
};

export const itemCategoryMeta: Record<
  ItemCategory,
  { label: string; icon: LucideIcon }
> = {
  bag: { label: 'کوله پشتی و کیف', icon: Briefcase },
  documents: { label: 'مدارک', icon: FileText },
  electronics: { label: 'لوازم الکترونیکی', icon: Headphones },
  clothing: { label: 'پوشاک', icon: Package },
  other: { label: 'سایر', icon: Package },
};

export const itemCategories = Object.entries(itemCategoryMeta).map(
  ([value, meta]) => ({
    value: value as ItemCategory,
    label: meta.label,
  }),
);
