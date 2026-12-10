// The phone dashboard reads its behaviour from config/dashboard.json and its
// offers and prices from config/offers.json. Nothing about money, outcomes or
// wording is hard-coded in a page.
import dashboardJson from '../../../config/dashboard.json';
import offersJson from '../../../config/offers.json';
import type { OfferDef, OfferId } from '../types';

export interface CallOutcome {
  id: string;
  label: string;
  dealStage: string | null;
  close: boolean;
  leadStatus?: string;
}

export interface DealStage {
  id: string;
  label: string;
  kind: 'quoted' | 'won' | 'lost';
}

export interface ReplyRules {
  maxWords: number;
  greeting: string;
  thanks: string;
  priceLine: string;
  callLine: string;
  previewLine: string;
  nextStepLine: string;
  signature: string[];
  optOut: string;
  banned: string[];
}

export interface DashboardConfig {
  version: string;
  business: { name: string; owner: string; email: string; address: string };
  signIn: { email: string; title: string; blurb: string; button: string; sent: string; invalid: string };
  money: { currency: string; symbol: string };
  calls: { perDay: number; minScore: number; note?: string };
  callOutcomes: CallOutcome[];
  dealStages: DealStage[];
  reply: ReplyRules;
  calendar: { weekStartsOn: number; timeZone: string };
}

export const dashConfig = dashboardJson as unknown as DashboardConfig;

export function callOutcome(id: string): CallOutcome | undefined {
  return dashConfig.callOutcomes.find((o) => o.id === id);
}

export function dealStage(id: string): DealStage | undefined {
  return dashConfig.dealStages.find((s) => s.id === id);
}

export function offerById(id: OfferId | string): OfferDef | undefined {
  return (offersJson as unknown as { offers: OfferDef[] }).offers.find((o) => o.id === id);
}

export function money(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  return `${dashConfig.money.symbol}${rounded.toLocaleString('en-US')}`;
}
