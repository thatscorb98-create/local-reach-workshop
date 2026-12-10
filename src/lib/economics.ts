import { currencyForLead, rulesConfig } from './rules';
import { scoreLead } from './scoring';
import { hasVerifiedEmail } from './channels';
import type { Lead, OfferDecision, ScoreResult } from './types';

const e = rulesConfig.economics;

export interface Economics {
  channel: 'email' | 'phone' | 'none';
  pContact: number;
  pReply: number;
  pClose: number;
  dealValueUsd: number;
  dealValueLocal: number;
  costUsd: number;
  expectedProfitUsd: number;
  expectedProfitLocal: number;
}

// One price, one currency, one place to convert for a combined money figure.
export function convertToUsd(amount: number, currency: string): number {
  const fx = e.currencyToUsd[currency as keyof typeof e.currencyToUsd] ?? 1;
  return amount * fx;
}

export function emailCost(tokens = 0): number {
  return e.costPerEmailUsd + (tokens / 1000) * e.modelCostPer1kTokensUsd;
}

// Expected profit = P(contact) x P(reply) x P(close) x deal value, minus the
// cost to reach. Deal value is the list price plus the usual upsell.
export function leadEconomics(lead: Lead, offer?: OfferDecision): Economics {
  const decision = offer ?? scoreLead(lead).bestOffer;
  const currency = currencyForLead(lead);
  const fx = e.currencyToUsd[currency] ?? 1;
  const channel: Economics['channel'] = hasVerifiedEmail(lead) ? 'email' : lead.phone ? 'phone' : 'none';
  const pContact = channel === 'none' ? 0 : e.pContact[channel];
  const pReply = e.pReply[decision.id] ?? 0;
  const pClose = e.pClose[decision.id] ?? 0;
  const dealValueLocal = Math.round(decision.price * (1 + e.upsellRate));
  const dealValueUsd = dealValueLocal * fx;
  const costUsd = channel === 'email' ? emailCost(0) : channel === 'phone' ? e.costPerCallUsd : 0;
  const expectedProfitUsd = pContact * pReply * pClose * dealValueUsd - costUsd;
  return {
    channel,
    pContact,
    pReply,
    pClose,
    dealValueUsd,
    dealValueLocal,
    costUsd,
    expectedProfitUsd,
    expectedProfitLocal: expectedProfitUsd / fx,
  };
}

export interface RankedLead {
  lead: Lead;
  result: ScoreResult;
  economics: Economics;
}

export function rankByProfit(leads: Lead[]): RankedLead[] {
  return leads
    .map((lead) => {
      const result = scoreLead(lead);
      return { lead, result, economics: leadEconomics(lead, result.bestOffer) };
    })
    .sort((a, b) => b.economics.expectedProfitUsd - a.economics.expectedProfitUsd);
}

export function totalExpectedProfit(rows: RankedLead[]): number {
  return rows.reduce((sum, r) => sum + r.economics.expectedProfitUsd, 0);
}

export function money(amount: number, currency = 'USD'): string {
  const symbols: Record<string, string> = { USD: '$', CAD: 'CA$', GBP: '£', EUR: '€', AUD: 'A$', NZD: 'NZ$' };
  const symbol = symbols[currency] ?? '$';
  return `${symbol}${amount.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}
