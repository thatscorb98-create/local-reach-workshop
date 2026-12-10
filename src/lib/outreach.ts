import type { Lead } from './types';
import { emailConfig } from './scoring';

const DAY_MS = 24 * 60 * 60 * 1000;

export function emailsDueLabel(lead: Lead): string {
  const last = lead.lastSentAt ?? lead.contactedAt;
  if (!last) return 'first email not sent';
  const due = new Date(new Date(last).getTime() + (emailConfig.daily.followUpAfterDays ?? 4) * DAY_MS);
  if (Date.now() >= due.getTime()) return 'follow-up due';
  return `follow-up on ${due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}
