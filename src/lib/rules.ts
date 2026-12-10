import rulesJson from '../../config/rules.json';
import limitsJson from '../../config/limits.json';
import leadsJson from '../../config/leads.json';
import offersJson from '../../config/offers.json';
import scoringJson from '../../config/scoring.json';
import emailJson from '../../config/email.json';
import experimentsJson from '../../config/experiments.json';
import type { CallSheetConfig, Currency, OfferId, ScoringConfig } from './types';

export interface MarketConfig {
  code: string;
  country: string;
  currency: Currency;
  locale: string;
  regions: { id: string; name: string; cities: string[] }[];
}

export interface LeadsConfig {
  output: string;
  maxResultsPerQuery: number;
  maxQueriesPerRun: number;
  markets: MarketConfig[];
  categories: { id: string; label: string; queries: string[] }[];
  directoryHosts: string[];
  notes?: string;
}

export interface LeadQualityConfig {
  maxLocations: number;
  nameMaxWords: number;
  titleMaxWords: number;
  minPhoneDigits: number;
  rejectTitlePatterns: string[];
  newsTitlePatterns: string[];
  genericTitleWords: string[];
  rejectNamePatterns: string[];
  commaAreaPattern: string;
  chainNames: string[];
  franchiseWords: string[];
  genericInboxPrefixes: string[];
  socialHosts: string[];
  listingHosts: string[];
  aggregatorPathPatterns: string[];
}

export interface EnrichmentConfig {
  timeoutMs: number;
  maxPages: number;
  cacheHours: number;
  requestGapMs: number;
  paths: string[];
  maxEmailsPerLead: number;
  maxPhonesPerLead: number;
  oldCopyrightYears: number;
  ignoreEmails: string[];
  ignoreEmailsLocal: string[];
}

export interface EmailTrustConfig {
  minTokenLength: number;
  personalDomains: string[];
  blockedDomains: string[];
}

export interface EconomicsConfig {
  pContact: Record<'email' | 'phone', number>;
  pReply: Record<OfferId, number>;
  pClose: Record<OfferId, number>;
  needGate: number;
  upsellRate: number;
  costPerEmailUsd: number;
  costPerCallUsd: number;
  modelCostPer1kTokensUsd: number;
  currencyToUsd: Record<Currency, number>;
}

export interface LearningConfig {
  minSendsPerBucket: number;
  retireMargin: number;
  buckets: string[];
  neverChange: string[];
  outcomes: string[];
}

export interface ChannelsConfig {
  order: Record<'call' | 'form' | 'email' | 'social', number>;
  planLimit: number;
}

export interface MoneyModelConfig {
  doorOffer: OfferId;
  monthlyOffer: OfferId;
  minMonths: number;
  minMonthsWords: string;
}

// One demo per trade group. A lead gets the demo of its own group only.
// The empty guard stays as a safety net if a URL is removed by mistake.
export interface DemoSitesConfig {
  note: string;
  placeholder: boolean;
  groups: Record<string, string>;
}

export type SearchProvider = 'ddg' | 'tavily' | 'bing';

// The finder talks to one provider at a time, in this order, with a gap between
// requests. No key is needed for ddg or bing; tavily runs only with a key.
export interface SearchConfig {
  order: SearchProvider[];
  resultsPerPage: number;
  delayMinMs: number;
  delayMaxMs: number;
  maxTries: number;
  backoffMs: number;
  timeoutMs: number;
  userAgent: string;
  hardStopOnBlock: boolean;
  tavilyKeyEnv: string;
}

// The automatic lead top-up. A callable pool at or below belowPool makes the
// top-up run the finder until addLeads new callable leads exist, or until
// maxMinutes have passed.
export interface TopupConfig {
  belowPool: number;
  addLeads: number;
  maxMinutes: number;
}

export interface RulesConfig {
  version: string;
  channels: ChannelsConfig;
  search: SearchConfig;
  moneyModel: MoneyModelConfig;
  demoSites: DemoSitesConfig;
  leadQuality: LeadQualityConfig;
  callSheet: CallSheetConfig;
  topup: TopupConfig;
  enrichment: EnrichmentConfig;
  emailTrust: EmailTrustConfig;
  economics: EconomicsConfig;
  learning: LearningConfig;
  markets: { perDay: number; englishFirst: string[]; denylist: Record<string, string> };
  sender: {
    signatureName: string;
    signatureBusiness: string;
    signatureEmail: string;
    signatureAddress: string;
    followUpAfterDays: number;
    maxEmailsPerBusiness: number;
    replyStopHours: number;
    bounceStopsSending: boolean;
  };
}

export interface LimitsConfig {
  version: string;
  warmup: {
    enabled: boolean;
    startDate: string | null;
    startSends: number;
    stepSends: number;
    stepDays: number;
    maxSends: number;
    weekdayFloor: number;
    bounceDrop: number;
    holdDays: number;
    holdAfterComplaint: boolean;
  };
  daily: { emailCap: number; callBatch: number; leadBatch: number };
  history: unknown[];
}

export interface ExperimentsConfig {
  version: string;
  active: Record<string, { value: string; metric: number; sends: number; since: string }>;
  log: {
    at: string;
    bucket: string;
    action: 'promote' | 'retire';
    from?: string;
    to: string;
    before: number;
    after: number;
    sends: number;
    reason: string;
  }[];
  updatedAt: string | null;
}

export const rulesConfig = rulesJson as unknown as RulesConfig;
export const limitsConfig = limitsJson as unknown as LimitsConfig;
export const leadsConfig = leadsJson as unknown as LeadsConfig;
export const experimentsConfig = experimentsJson as unknown as ExperimentsConfig;

interface PricingConfig {
  pricing: { symbols: Record<Currency, string>; defaultCurrency: Currency; floorPct: number };
  offers: { id: OfferId; label: string; prices: Record<Currency, number> }[];
}

const pricingConfig = offersJson as unknown as PricingConfig;
const scoringConfig = scoringJson as unknown as ScoringConfig;

export const currencies = ['USD', 'CAD', 'GBP', 'EUR', 'AUD', 'NZD'] as const;

export function marketByCode(code?: string): MarketConfig | undefined {
  return leadsConfig.markets.find((m) => m.code === code);
}

export function currencyForLead(lead: { currency?: string; countryCode?: string }): Currency {
  if (lead.currency && currencies.includes(lead.currency as Currency)) return lead.currency as Currency;
  return marketByCode(lead.countryCode)?.currency ?? pricingConfig.pricing.defaultCurrency;
}

export function marketForLead(lead: { countryCode?: string; country?: string }): MarketConfig | undefined {
  return marketByCode(lead.countryCode) ?? leadsConfig.markets.find((m) => m.country === lead.country);
}

export function priceFor(id: OfferId, currency: Currency = 'USD'): number {
  const offer = pricingConfig.offers.find((o) => o.id === id);
  return offer?.prices[currency] ?? offer?.prices[pricingConfig.pricing.defaultCurrency] ?? 0;
}

export function priceLabelFor(id: OfferId, currency: Currency = 'USD'): string {
  const symbol = pricingConfig.pricing.symbols[currency] ?? '$';
  return `${symbol}${priceFor(id, currency).toLocaleString('en-US')}`;
}

export function floorFor(id: OfferId, currency: Currency = 'USD'): number {
  return Math.round(priceFor(id, currency) * pricingConfig.pricing.floorPct);
}

export function floorPct(): number {
  return pricingConfig.pricing.floorPct;
}

export interface ConfigIssue {
  keyA: string;
  valueA: unknown;
  keyB: string;
  valueB: unknown;
  message: string;
}

export class ConfigConflictError extends Error {
  issues: ConfigIssue[];
  constructor(issues: ConfigIssue[]) {
    super(
      issues
        .map((i) => `Config conflict: ${i.keyA}=${JSON.stringify(i.valueA)} vs ${i.keyB}=${JSON.stringify(i.valueB)}. ${i.message}`)
        .join('\n'),
    );
    this.name = 'ConfigConflictError';
    this.issues = issues;
  }
}

const between = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;

const wholePositive = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n > 0;

// The top-up numbers, checked apart from the file so a bad value can be proven
// to fail without editing config/rules.json.
export function topupIssues(cfg: TopupConfig): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const add = (keyA: string, valueA: unknown, message: string) =>
    issues.push({ keyA, valueA, keyB: 'rules.topup', valueB: cfg, message });
  if (!wholePositive(cfg?.belowPool)) {
    add('rules.topup.belowPool', cfg?.belowPool, 'The top-up pool floor must be a positive whole number.');
  }
  if (!wholePositive(cfg?.addLeads)) {
    add('rules.topup.addLeads', cfg?.addLeads, 'The top-up must add a positive whole number of leads.');
  }
  if (!between(cfg?.maxMinutes, 1, 4)) {
    add('rules.topup.maxMinutes', cfg?.maxMinutes, 'The top-up must stop between 1 and 4 minutes.');
  }
  return issues;
}

export function configIssues(): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const add = (keyA: string, valueA: unknown, keyB: string, valueB: unknown, message: string) =>
    issues.push({ keyA, valueA, keyB, valueB, message });

  const sheet = rulesConfig.callSheet;
  issues.push(...topupIssues(rulesConfig.topup));
  const daily = limitsConfig.daily;
  const warm = limitsConfig.warmup;
  const bands = [...scoringConfig.bands].sort((a, b) => a.min - b.min);
  const hot = bands.find((b) => b.id === 'hot');
  const warmBand = bands.find((b) => b.id === 'warm');

  if (hot && hot.min !== sheet.hotMin) {
    add('rules.callSheet.hotMin', sheet.hotMin, 'scoring.bands.hot.min', hot.min, 'The hot band and the call sheet threshold must be the same number.');
  }
  if (warmBand && warmBand.min !== sheet.warmMin) {
    add('rules.callSheet.warmMin', sheet.warmMin, 'scoring.bands.warm.min', warmBand.min, 'The warm band and the fallback sheet threshold must match.');
  }
  for (let i = 1; i < bands.length; i++) {
    if (bands[i].min !== bands[i - 1].max + 1) {
      add(`scoring.bands.${bands[i - 1].id}.max`, bands[i - 1].max, `scoring.bands.${bands[i].id}.min`, bands[i].min, 'Score bands must join without a gap or overlap.');
    }
  }
  if (bands.length && (bands[0].min !== 0 || bands[bands.length - 1].max !== 100)) {
    add('scoring.bands[0].min', bands[0].min, 'scoring.bands[last].max', bands[bands.length - 1].max, 'Score bands must cover 0 to 100.');
  }
  if (sheet.size > daily.callBatch) {
    add('rules.callSheet.size', sheet.size, 'limits.daily.callBatch', daily.callBatch, 'The call sheet cannot be larger than the daily call batch.');
  }
  if (sheet.hotMin <= sheet.warmMin) {
    add('rules.callSheet.hotMin', sheet.hotMin, 'rules.callSheet.warmMin', sheet.warmMin, 'The hot threshold must be above the warm threshold.');
  }
  if (daily.emailCap !== emailJson.daily.emailCap) {
    add('limits.daily.emailCap', daily.emailCap, 'email.daily.emailCap', emailJson.daily.emailCap, 'There must be one daily email cap.');
  }
  if (emailJson.daily.followUpAfterDays !== rulesConfig.sender.followUpAfterDays) {
    add('email.daily.followUpAfterDays', emailJson.daily.followUpAfterDays, 'rules.sender.followUpAfterDays', rulesConfig.sender.followUpAfterDays, 'The follow-up wait has one value.');
  }
  if (rulesConfig.sender.maxEmailsPerBusiness !== 2) {
    add('rules.sender.maxEmailsPerBusiness', rulesConfig.sender.maxEmailsPerBusiness, 'batches.maxSends', 2, 'One first email plus one follow-up is the maximum.');
  }
  if (warm.maxSends > daily.emailCap) {
    add('limits.warmup.maxSends', warm.maxSends, 'limits.daily.emailCap', daily.emailCap, 'The warm-up ramp cannot pass the daily cap.');
  }
  if (warm.startSends > warm.maxSends) {
    add('limits.warmup.startSends', warm.startSends, 'limits.warmup.maxSends', warm.maxSends, 'The first warm-up step must be under the top step.');
  }
  if (warm.weekdayFloor > warm.maxSends) {
    add('limits.warmup.weekdayFloor', warm.weekdayFloor, 'limits.warmup.maxSends', warm.maxSends, 'The weekday floor must be under the top step.');
  }
  if (warm.bounceDrop > warm.maxSends) {
    add('limits.warmup.bounceDrop', warm.bounceDrop, 'limits.warmup.maxSends', warm.maxSends, 'The bounce drop must be under the top step.');
  }
  if (warm.stepDays <= 0 || warm.stepSends <= 0) {
    add('limits.warmup.stepDays', warm.stepDays, 'limits.warmup.stepSends', warm.stepSends, 'The warm-up step must be positive.');
  }
  if (rulesConfig.markets.perDay < 1 || rulesConfig.markets.perDay > leadsConfig.markets.length) {
    add('rules.markets.perDay', rulesConfig.markets.perDay, 'leads.markets.length', leadsConfig.markets.length, 'Each day needs at least one market and no more markets than exist.');
  }
  const codes = new Set<string>();
  for (const market of leadsConfig.markets) {
    if (codes.has(market.code)) {
      add('leads.markets[].code', market.code, 'leads.markets[].code', market.code, 'Market codes must be unique.');
    }
    codes.add(market.code);
    if (rulesConfig.markets.denylist[market.code]) {
      add('leads.markets[].code', market.code, `rules.markets.denylist.${market.code}`, true, 'A denied country cannot be a market.');
    }
    if (!market.regions.length || market.regions.some((r) => !r.cities.length)) {
      add(`leads.markets.${market.code}.regions`, market.regions.length, `leads.markets.${market.code}.cities`, 0, 'Every market needs city lists.');
    }
    for (const offer of pricingConfig.offers) {
      const price = offer.prices[market.currency];
      if (!Number.isFinite(price) || price <= 0) {
        add(`offers.${offer.id}.prices.${market.currency}`, price, `leads.markets.${market.code}.currency`, market.currency, 'Every offer needs a price in every market currency.');
      }
    }
    if (!pricingConfig.pricing.symbols[market.currency]) {
      add(`offers.pricing.symbols.${market.currency}`, undefined, `leads.markets.${market.code}.currency`, market.currency, 'Every currency needs a symbol.');
    }
  }
  for (const offer of pricingConfig.offers) {
    for (const currency of currencies) {
      const price = offer.prices[currency];
      if (!Number.isFinite(price) || price <= 0) add(`offers.${offer.id}.prices.${currency}`, price, 'offers.pricing.floorPct', pricingConfig.pricing.floorPct, 'Every offer needs a positive price.');
    }
  }
  if (!(pricingConfig.pricing.floorPct > 0 && pricingConfig.pricing.floorPct < 1)) {
    add('offers.pricing.floorPct', pricingConfig.pricing.floorPct, 'offers.offers[].prices', 'list price', 'The floor must be a share between 0 and 1.');
  }
  if (!leadsConfig.categories.length) {
    add('leads.categories', leadsConfig.categories.length, 'leads.markets', leadsConfig.markets.length, 'At least one category is required.');
  }
  const knownBuckets = new Set(rulesConfig.learning.buckets);
  for (const bucket of rulesConfig.learning.buckets) {
    if (!knownBuckets.has(bucket)) add('rules.learning.buckets', bucket, 'rules.learning.buckets', [...knownBuckets], 'Unknown bucket.');
  }
  if (rulesConfig.learning.minSendsPerBucket < 1) {
    add('rules.learning.minSendsPerBucket', rulesConfig.learning.minSendsPerBucket, 'rules.learning.buckets', rulesConfig.learning.buckets.length, 'A learning bucket needs sends.');
  }
  if (rulesConfig.enrichment.timeoutMs <= 0 || rulesConfig.enrichment.maxPages < 1) {
    add('rules.enrichment.timeoutMs', rulesConfig.enrichment.timeoutMs, 'rules.enrichment.maxPages', rulesConfig.enrichment.maxPages, 'The enricher needs a timeout and at least one page.');
  }
  if (!rulesConfig.emailTrust.personalDomains.length || !rulesConfig.emailTrust.blockedDomains.length) {
    add('rules.emailTrust.personalDomains', rulesConfig.emailTrust.personalDomains.length, 'rules.emailTrust.blockedDomains', rulesConfig.emailTrust.blockedDomains.length, 'Email trust needs personal and blocked domain lists.');
  }
  const personalAndBlocked = rulesConfig.emailTrust.personalDomains.filter((d) => rulesConfig.emailTrust.blockedDomains.includes(d));
  if (personalAndBlocked.length) {
    add('rules.emailTrust.personalDomains', personalAndBlocked, 'rules.emailTrust.blockedDomains', personalAndBlocked, 'One domain cannot be both personal and blocked.');
  }
  const channelOrder = rulesConfig.channels.order;
  const rankValues = [channelOrder.call, channelOrder.form, channelOrder.email, channelOrder.social];
  if (new Set(rankValues).size !== rankValues.length) {
    add('rules.channels.order', channelOrder, 'rules.channels.order', 'unique scores', 'Every channel needs its own rank score.');
  }
  if (!(channelOrder.call > channelOrder.form && channelOrder.form > channelOrder.email && channelOrder.email > channelOrder.social)) {
    add('rules.channels.order.call', channelOrder.call, 'rules.channels.order.social', channelOrder.social, 'Channels must rank call, form, email, social.');
  }
  if (rulesConfig.moneyModel.minMonths < 1) {
    add('rules.moneyModel.minMonths', rulesConfig.moneyModel.minMonths, 'rules.moneyModel.minMonthsWords', rulesConfig.moneyModel.minMonthsWords, 'A monthly service needs at least one month minimum.');
  }
  if (!rulesConfig.sender.signatureAddress.trim()) {
    add('rules.sender.signatureAddress', rulesConfig.sender.signatureAddress, 'email.sender.address', emailJson.sender.address ?? '', 'The signature needs a postal address.');
  }
  for (const [offerId, p] of Object.entries(rulesConfig.economics.pReply)) {
    if (!between(p, 0, 1)) add(`rules.economics.pReply.${offerId}`, p, 'probability range', '0..1', 'Probabilities must be between 0 and 1.');
  }
  for (const [channel, p] of Object.entries(rulesConfig.economics.pContact)) {
    if (!between(p, 0, 1)) add(`rules.economics.pContact.${channel}`, p, 'probability range', '0..1', 'Probabilities must be between 0 and 1.');
  }
  if (!between(rulesConfig.economics.needGate, 0, 100)) {
    add('rules.economics.needGate', rulesConfig.economics.needGate, 'scoring.bands[0].min', 0, 'The need gate must be a score between 0 and 100.');
  }
  return issues;
}

export function assertConfig(): void {
  const issues = configIssues();
  if (issues.length) throw new ConfigConflictError(issues);
}
