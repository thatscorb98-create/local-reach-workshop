export type WebsiteStatus = 'none' | 'broken' | 'outdated' | 'not_mobile' | 'ok' | 'unknown';
export type LeadStatus = 'new' | 'contacted' | 'replied' | 'bounced' | 'opted_out';
export type LeadSource = 'search' | 'csv' | 'supabase';
export type OfferId = 'website' | 'reviews' | 'social' | 'design';
export type SignalId = 'website' | 'google' | 'unanswered' | 'social' | 'contact' | 'offerFit' | 'distance';
export type Currency = 'USD' | 'CAD' | 'GBP' | 'EUR' | 'AUD' | 'NZD';
export type EmailStatus = 'verified' | 'unverified';
export type Channel = 'call' | 'email' | 'form' | 'social';

export interface EmailInfo {
  address: string;
  status: EmailStatus;
  reason: string;
  sourceUrl?: string;
}

export interface ChannelOption {
  channel: Channel;
  label: string;
  value: string;
  reason: string;
  score: number;
}

export interface ChannelPlanRow {
  lead: Lead;
  option: ChannelOption;
}

export interface ChannelPlan {
  rows: ChannelPlanRow[];
  counts: Record<Channel | 'none', number>;
  label: string;
}

export interface ContactFormInfo {
  url: string;
  fields: string[];
}

export interface SocialPageInfo {
  platform: 'Facebook' | 'Instagram';
  url: string;
}

export interface FormLogEntry {
  at: string;
  channel: 'form' | 'social';
  note: string;
}

export interface ReplyRecord {
  at: string;
  from: string;
  subject: string;
  text: string;
  asksPrice: boolean;
  asksCall: boolean;
  draft: string;
  answeredAt?: string;
}

export interface LeadNote {
  id: string;
  at: string;
  text: string;
}

export interface BuildForm {
  detail1: string;
  detail2: string;
  notes: string;
}

export interface BuildRecord {
  id: string;
  kind: OfferId;
  at: string;
  form: BuildForm;
}

export interface LeadSourceRef {
  url: string;
  title?: string;
  seenAt: string;
  provider?: string;
}

export interface PageFetch {
  url: string;
  status: number | null;
  ok: boolean;
  fetchedAt: string;
  kind: 'site' | 'contact' | 'about' | 'listing';
  note?: string;
}

export interface Enrichment {
  fetchedAt: string;
  pages: PageFetch[];
  noEmailFound: boolean;
  noPhoneFound: boolean;
  https: boolean | null;
  mobileViewport: boolean | null;
  contactForm: boolean | null;
  contactFormUrl?: string;
  contactFormFields?: string[];
  socialUrl?: string;
  socialPlatform?: 'Facebook' | 'Instagram';
  emailChecks?: EmailInfo[];
  copyrightYear?: number;
  oldCopyright: boolean | null;
  hours?: string;
  emailsFound: string[];
  phonesFound: string[];
}

export interface Lead {
  id: string;
  business: string;
  category: string;
  neighborhood: string;
  country?: string;
  countryCode?: string;
  currency?: Currency;
  address?: string;
  distanceMiles?: number;
  phone?: string;
  email?: string;
  emailStatus?: EmailStatus;
  emailReason?: string;
  emailSource?: string;
  contactForm?: ContactFormInfo;
  socialPage?: SocialPageInfo;
  hoursListed?: boolean;
  openedAt?: string;
  website: { status: WebsiteStatus; url?: string };
  google: {
    reviews?: number;
    rating?: number;
    verified?: boolean;
    photos?: number;
    categoryMedianReviews?: number;
    unansweredReviews?: number;
  };
  social: { platforms: string[]; lastPostDays: number | null; known: boolean };
  branding: { logo?: boolean; photos?: number };
  sources: LeadSourceRef[];
  fetchedAt: string;
  source: LeadSource;
  status: LeadStatus;
  contactedAt?: string;
  lastSentAt?: string;
  repliedAt?: string;
  bouncedAt?: string;
  doNotContact?: boolean;
  followUps: number;
  replies?: ReplyRecord[];
  notes?: LeadNote[];
  builds?: BuildRecord[];
  pages?: PageFetch[];
  enrichment?: Enrichment;
  variety?: DraftVariety;
  lastSubject?: string;
}

export interface SignalResult {
  id: SignalId;
  label: string;
  value: number;
  weight: number;
  points: number;
  why: string;
}

export interface OfferDef {
  id: OfferId;
  label: string;
  price: number;
  priceLabel: string;
  priceNote: string;
  pitch: string;
  deliverable: string;
  prices: Record<Currency, number>;
  form: {
    detail1Label: string;
    detail1Placeholder: string;
    detail2Label: string;
    detail2Placeholder: string;
  };
}

export interface OfferRule {
  offer: OfferId;
  when: string;
  test: string;
  reason: string;
}

export interface OfferDecision {
  id: OfferId;
  label: string;
  price: number;
  priceLabel: string;
  priceNote: string;
  reason: string;
  currency: Currency;
  floor: number;
}

export interface Band {
  id: string;
  label: string;
  min: number;
  max: number;
}

export interface ScoreResult {
  score: number;
  band: Band;
  signals: SignalResult[];
  bestOffer: OfferDecision;
}

export type Weights = Record<SignalId, number>;

export interface ScoringConfig {
  version: string;
  base: { label: string; zip: string };
  maxMiles: number;
  weights: Weights;
  presets: { id: string; label: string; description: string; weights: Weights }[];
  signals: Record<SignalId, { label: string; short: string; definition: string; scale: { when: string; value: string | number }[] }>;
  thresholds: {
    lowRating: number;
    fewPhotos: number;
    lowReviewRatio: number;
    manyUnanswered: number;
    dormantDays: number[];
    genericInboxPrefixes: string[];
  };
  bands: Band[];
  offerRulesNote: string;
}

export interface OffersConfig {
  offers: OfferDef[];
  rules: OfferRule[];
  fallback: { offer: OfferId; reason: string };
}

export interface EmailTemplate {
  id: string;
  subject: string;
  body: string;
  facts: string[];
}

export interface EmailConfig {
  sender: { name: string; business: string; email: string; address?: string };
  optOut: string;
  daily: {
    emailCap: number;
    callBatch: number;
    leadBatch: number;
    sendDelaySeconds: number;
    followUpAfterDays: number;
    followUpDelaySeconds: number;
  };
  checks: {
    maxWords: number;
    maxExclamation: number;
    subjectMaxLength: number;
    bannedWords: string[];
  };
  templates: Record<OfferId, EmailTemplate[]>;
  followUp: EmailTemplate;
  reply: {
    thanks: string;
    priceLine: string;
    callLine: string;
    previewLine: string;
    signOff: string;
  };
  send: {
    providerOrder: string[];
    fromNameEnv: string;
    fromEmailEnv: string;
    replyToEnv: string;
  };
}

export type EmailKind = 'first' | 'follow-up';

export interface DraftVariety {
  group: string;
  opening: string;
  offer: string;
  ask: string;
  observation: string;
}

export interface EmailDraft {
  leadId: string;
  kind: EmailKind;
  subject: string;
  body: string;
  offer: OfferDecision;
  observation: string;
  facts: { label: string; value: string }[];
  variant: number;
  templateId: string;
  modelTokens: number;
  subjectStyle: string;
  openingStyle: string;
  noEmailHook?: string;
  monthly?: string;
  demoUrl?: string;
  variety?: DraftVariety;
}

export interface EmailCheck {
  ok: boolean;
  failures: string[];
  words: number;
}

export interface ScoredLead {
  lead: Lead;
  result: ScoreResult;
}

export interface SentRecord {
  leadId: string;
  date: string;
  at: string;
  provider: string;
  id?: string;
  subject?: string;
  kind: EmailKind;
  tokens?: number;
  costUsd?: number;
  offerId?: OfferId;
  variant?: number;
  subjectStyle?: string;
  openingStyle?: string;
}

export interface OutreachInfo {
  leadId: string;
  contactedAt?: string;
  lastSentAt?: string;
  sends: number;
  followUps: number;
  repliedAt?: string;
  bouncedAt?: string;
  optedOutAt?: string;
  lastSubject?: string;
  lastProvider?: string;
}

export interface SheetSlot {
  leadId: string;
  score: number;
  kind: 'hot' | 'warm';
  at: string;
}

export interface SheetEvent {
  at: string;
  kind: 'fill' | 'swap' | 'tick' | 'untick';
  inId: string;
  inBusiness: string;
  inScore: number;
  outId?: string;
  outBusiness?: string;
  outScore?: number;
  reason: string;
}

export interface SheetState {
  date: string;
  slots: SheetSlot[];
  events: SheetEvent[];
  short: boolean;
  createdAt: string;
}

export interface CallLogEntry {
  at: string;
  outcome: string;
  note: string;
  next: string;
}

export interface CallSheetConfig {
  size: number;
  hotMin: number;
  warmMin: number;
  swapMargin: number;
  swapReason: string;
}

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface AppState {
  leads: Lead[];
  weights: Weights;
  presetId: string;
  emails: Record<string, number>;
  sent: SentRecord[];
  calls: Record<string, { done: Record<string, boolean>; notes: Record<string, string> }>;
  outreach: Record<string, OutreachInfo>;
  sheets: Record<string, SheetState>;
  callLog: Record<string, CallLogEntry[]>;
  formLog: Record<string, FormLogEntry[]>;
  loadStatus: LoadStatus;
  loadSource?: 'supabase' | 'file';
  loadError?: string;
  lastLoadedAt?: string;
  importedAt?: string;
}
