import type { AppState, Lead, SentRecord } from './types';
import { experimentsConfig, rulesConfig, type ExperimentsConfig } from './rules';

export interface LearningSend {
  category: string;
  country: string;
  offer: string;
  variant: string;
  weekday: string;
  hour: string;
  subjectStyle: string;
  openingStyle: string;
  outcome: 'replied' | 'bounced' | 'no_reply';
}

export interface BucketCell {
  value: string;
  sends: number;
  replies: number;
  rate: number;
}

export interface BucketSummary {
  bucket: string;
  cells: BucketCell[];
  sends: number;
  ready: boolean;
  winner?: BucketCell;
  worst?: BucketCell;
}

export function sendsToLearning(sent: SentRecord[], leads: Lead[]): LearningSend[] {
  return sent
    .map((record) => {
      const lead = leads.find((l) => l.id === record.leadId);
      if (!lead) return null;
      const at = new Date(record.at);
      const outcome: LearningSend['outcome'] = lead.status === 'replied' ? 'replied' : lead.status === 'bounced' ? 'bounced' : 'no_reply';
      return {
        category: lead.category,
        country: lead.countryCode ?? lead.country ?? 'unknown',
        offer: record.offerId ?? 'unknown',
        variant: String(record.variant ?? 0),
        weekday: at.toLocaleDateString('en-US', { weekday: 'long' }),
        hour: String(at.getHours()),
        subjectStyle: record.subjectStyle ?? 'plain',
        openingStyle: record.openingStyle ?? 'greeting',
        outcome,
      } as LearningSend;
    })
    .filter((r): r is LearningSend => Boolean(r));
}

export function summarizeBuckets(sent: LearningSend[]): BucketSummary[] {
  return rulesConfig.learning.buckets.map((bucket) => {
    const counts = new Map<string, BucketCell>();
    for (const send of sent) {
      const value = (send as unknown as Record<string, string>)[bucket];
      if (!value) continue;
      const cell = counts.get(value) ?? { value, sends: 0, replies: 0, rate: 0 };
      cell.sends += 1;
      if (send.outcome === 'replied') cell.replies += 1;
      counts.set(value, cell);
    }
    const cells = [...counts.values()].map((c) => ({ ...c, rate: c.sends ? c.replies / c.sends : 0 })).sort((a, b) => b.rate - a.rate);
    const total = cells.reduce((n, c) => n + c.sends, 0);
    const ready = cells.some((c) => c.sends >= rulesConfig.learning.minSendsPerBucket);
    return {
      bucket,
      cells,
      sends: total,
      ready,
      winner: ready ? cells.find((c) => c.sends >= rulesConfig.learning.minSendsPerBucket) : undefined,
      worst: ready ? [...cells].reverse().find((c) => c.sends >= rulesConfig.learning.minSendsPerBucket) : undefined,
    };
  });
}

// One changer at a time: for each bucket with enough sends, promote the winner
// and log the before/after numbers. Never touches a price or a floor.
export function learn(sent: LearningSend[], current: ExperimentsConfig, now = new Date()): ExperimentsConfig {
  const next: ExperimentsConfig = { ...current, active: { ...current.active }, log: [...current.log] };
  for (const summary of summarizeBuckets(sent)) {
    if (!summary.ready || !summary.winner) continue;
    const active = next.active[summary.bucket];
    const winner = summary.winner;
    if (active?.value === winner.value) continue;
    if (winner.sends < rulesConfig.learning.minSendsPerBucket) continue;
    const before = active?.metric ?? 0;
    next.active[summary.bucket] = { value: winner.value, metric: winner.rate, sends: winner.sends, since: now.toISOString() };
    next.log.push({
      at: now.toISOString(),
      bucket: summary.bucket,
      action: 'promote',
      from: active?.value,
      to: winner.value,
      before,
      after: winner.rate,
      sends: winner.sends,
      reason: `Best reply rate in ${summary.bucket} after ${winner.sends} sends.`,
    });
    const worst = summary.worst;
    if (worst && worst.value !== winner.value && winner.rate - worst.rate >= rulesConfig.learning.retireMargin) {
      next.log.push({
        at: now.toISOString(),
        bucket: summary.bucket,
        action: 'retire',
        from: worst.value,
        to: winner.value,
        before: worst.rate,
        after: winner.rate,
        sends: worst.sends,
        reason: `Worst reply rate in ${summary.bucket}; ${winner.value} is ${Math.round((winner.rate - worst.rate) * 100)} points better.`,
      });
    }
  }
  next.updatedAt = now.toISOString();
  return next;
}

export function experimentsForSite(state: AppState): { log: ExperimentsConfig['log']; ready: number; total: number } {
  const sent = sendsToLearning(state.sent, state.leads);
  const summaries = summarizeBuckets(sent);
  return {
    log: experimentsConfig.log,
    ready: summaries.filter((s) => s.ready).length,
    total: sent.length,
  };
}
