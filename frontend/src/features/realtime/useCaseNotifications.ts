import { useEffect, useRef } from 'react';
import { toast } from '@yusufceng1z/ding-react';

import type { RealtimeEvent } from '../../api/realtime';
import type { CaseSummary } from '../cases/types';
import type { AuthUser } from '../auth';
import { useRealtimeEvent } from './useRealtime';

type NotificationType = 'success' | 'info' | 'warning';

export interface CaseNotification {
  type: NotificationType;
  title: string;
  description?: string;
  duration: number;
  action?: {
    label: string;
    onClick: () => void;
  };
}

const MAX_SEEN_EVENT_IDS = 200;

function openAgentCase(caseId: string) {
  window.location.assign(`/agent/cases/${caseId}`);
}

export function getCaseNotification(
  event: RealtimeEvent,
  user: AuthUser,
): CaseNotification | null {
  if (user.role !== 'agent') return null;

  if (event.event_type === 'case.created') {
    const createdCase = event.case as Partial<CaseSummary> | undefined;
    const trackingCode =
      typeof createdCase?.tracking_code === 'string'
        ? createdCase.tracking_code.trim()
        : '';
    const caseId =
      typeof createdCase?.id === 'string' ? createdCase.id : '';
    return {
      type: 'info',
      title: 'پرونده جدیدی ایجاد شد',
      description: trackingCode ? `کد پیگیری: ${trackingCode}` : undefined,
      duration: 6000,
      action: caseId
        ? { label: 'مشاهده پرونده', onClick: () => openAgentCase(caseId) }
        : undefined,
    };
  }

  if (event.event_type === 'case.assignment_changed') {
    const assignedAgent = event.assigned_agent;
    const assignedId =
      typeof assignedAgent?.id === 'string' ? assignedAgent.id : null;
    const rawPreviousId = event.previous_assigned_agent_id;
    const previousId = typeof rawPreviousId === 'string' ? rawPreviousId : null;
    if (assignedId && assignedId === previousId) return null;

    if (assignedId === user.id) {
      return previousId
        ? {
            type: 'success',
            title: 'یک پرونده جدید به شما اختصاص داده شد',
            duration: 5000,
          }
        : {
            type: 'success',
            title: 'پرونده با موفقیت به شما اختصاص داده شد',
            duration: 5000,
          };
    }
    if (previousId === user.id) {
      return assignedId
        ? {
            type: 'warning',
            title: 'مسئولیت این پرونده به کارشناس دیگری منتقل شد',
            duration: 5000,
          }
        : {
            type: 'warning',
            title: 'مسئولیت این پرونده از شما گرفته شد',
            duration: 5000,
          };
    }
    if (rawPreviousId === null && assignedId) {
      return {
        type: 'info',
        title: 'این پرونده توسط کارشناس دیگری دریافت شد',
        duration: 5000,
      };
    }
  }

  return null;
}

export function useCaseNotifications(user: AuthUser | null) {
  const seenEventIds = useRef(new Set<string>());

  useEffect(() => {
    seenEventIds.current.clear();
  }, [user?.id]);

  useRealtimeEvent((event) => {
    if (!user || user.role !== 'agent') return;
    const eventKey =
      event.event_id || `${event.event_type}:${event.case_id}:${event.sequence}`;
    if (!eventKey || seenEventIds.current.has(eventKey)) return;
    const notification = getCaseNotification(event, user);
    if (!notification) return;
    seenEventIds.current.add(eventKey);
    if (seenEventIds.current.size > MAX_SEEN_EVENT_IDS) {
      const oldest = seenEventIds.current.values().next().value;
      if (oldest !== undefined) seenEventIds.current.delete(oldest);
    }
    toast[notification.type](notification.title, {
      ...(notification.description
        ? { description: notification.description }
        : {}),
      ...(notification.action ? { action: notification.action } : {}),
      duration: notification.duration,
    });
  });
}
