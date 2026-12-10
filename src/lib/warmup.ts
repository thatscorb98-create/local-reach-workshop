import { limitsConfig } from './rules';
import { rampStep } from './ramp';
import type { Lead, SentRecord } from './types';

const DAY_MS = 86_400_000;

export interface WarmupStatus {
  enabled: boolean;
  stage: number;
  base: number;
  allowed: number;
  sentToday: number;
  remaining: number;
  warm: boolean;
  holding: boolean;
  holdUntil?: string;
  bounces: number;
  note: string;
}

function isoDate(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function startOfDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

// Warm-up ramp: 5 sends a day for 3 days, +5 every 3 days, up to 50.
// A bounce or complaint drops the step by 10 and pauses sending for 3 days.
// Once warm, a weekday keeps at least 10 sends.
export function budgetWarmup(cap: number, remaining: number): number {
  return Math.max(0, Math.min(cap, remaining));
}


export function warmupStatus(sent: SentRecord[], leads: Lead[], now = new Date()): WarmupStatus {
  const w = limitsConfig.warmup;
  const dailyCap = limitsConfig.daily.emailCap;
  if (!w.enabled) {
    return { enabled: false, stage: 0, base: dailyCap, allowed: dailyCap, sentToday: 0, remaining: dailyCap, warm: true, holding: false, bounces: 0, note: 'Warm-up is off.' };
  }

  const dates = sent.map((s) => s.date).sort();
  const start = w.startDate ?? dates[0] ?? isoDate(now);
  const startMs = new Date(`${start}T00:00:00Z`).getTime();
  const days = Math.max(0, Math.floor((startOfDay(now) - startMs) / DAY_MS));
  const steps = Math.floor(days / Math.max(1, w.stepDays));
  const base = Math.min(w.startSends + steps * w.stepSends, w.maxSends);
  const warm = base >= w.maxSends;

  const bounces = leads.filter((l) => l.bouncedAt).map((l) => new Date(l.bouncedAt as string));
  const holdStart = new Date(startOfDay(now) - w.holdDays * DAY_MS);
  const inHold = bounces.filter((d) => d.getTime() >= holdStart.getTime()).sort((a, b) => b.getTime() - a.getTime())[0];
  const holding = Boolean(inHold);
  const holdUntil = inHold ? isoDate(new Date(inHold.getTime() + w.holdDays * DAY_MS)) : undefined;

  let allowed = holding ? 0 : base - bounces.filter((d) => now.getTime() - d.getTime() <= w.holdDays * DAY_MS).length * w.bounceDrop;
  const weekday = now.getDay() >= 1 && now.getDay() <= 5;
  if (warm && weekday && !holding) allowed = Math.max(allowed, w.weekdayFloor);
  allowed = Math.max(0, Math.min(allowed, w.maxSends, dailyCap, rampStep().current.cap));

  const today = isoDate(now);
  const sentToday = sent.filter((s) => s.date === today).length;
  const stage = warm ? 0 : Math.floor((base - w.startSends) / Math.max(1, w.stepSends)) + 1;
  const note = holding
    ? `Holding until ${holdUntil}: a bounce or complaint drops the step by ${w.bounceDrop} and pauses sending for ${w.holdDays} days.`
    : warm
      ? `Warm: ${w.maxSends} a day. A weekday keeps at least ${w.weekdayFloor}.`
      : `Stage ${stage}: ${allowed} sends a day today, then +${w.stepSends} every ${w.stepDays} days. Ramp: the cap is ${rampStep().current.cap}, and the next step is ${rampStep().next?.cap ?? rampStep().current.cap} after a clean day.`;

  return { enabled: true, stage, base, allowed, sentToday, remaining: Math.max(0, allowed - sentToday), warm, holding, holdUntil, bounces: bounces.length, note };
}
