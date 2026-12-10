export type WebsiteStatus = 'none' | 'broken' | 'outdated' | 'not_mobile' | 'ok';
export type LeadStatus = 'new' | 'contacted' | 'opted_out';
export type LeadSource = 'sample' | 'csv' | 'live';
export type OfferId = 'website' | 'reviews' | 'social' | 'design';
export type SignalId = 'website' | 'google' | 'unanswered' | 'social' | 'contact' | 'offerFit' | 'distance';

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

export interface Lead {
  id: string;
  business: string;
  category: string;
  neighborhood: string;
  address: string;
  distanceMiles: number;
  phone?: string;
  email?: string;
  hoursListed: boolean;
  website: { status: WebsiteStatus; url?: string };
  google: {
    reviews: number;
    rating: number;
    verified: boolean;
    photos: number;
    categoryMedianReviews: number;
    unansweredReviews: number;
  };
  social: { platforms: string[]; lastPostDays: number | null };
  branding: { logo: boolean; photos: number };
  source: LeadSource;
  status: LeadStatus;
  contactedAt?: string;
  notes?: LeadNote[];
  builds?: BuildRecord[];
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
  sender: { name: string; business: string; email: string };
  optOut: string;
  daily: { emailCap: number; callBatch: number; leadBatch: number; sendDelaySeconds: number };
  checks: {
    maxWords: number;
    maxExclamation: number;
    subjectMaxLength: number;
    bannedWords: string[];
  };
  templates: Record<OfferId, EmailTemplate[]>;
  send: {
    providerOrder: string[];
    fromNameEnv: string;
    fromEmailEnv: string;
    replyToEnv: string;
  };
}

export interface EmailDraft {
  leadId: string;
  subject: string;
  body: string;
  offer: OfferDecision;
  observation: string;
  facts: { label: string; value: string }[];
  variant: number;
  templateId: string;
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
}

export interface AppState {
  leads: Lead[];
  weights: Weights;
  presetId: string;
  emails: Record<string, number>;
  sent: SentRecord[];
  calls: Record<string, { done: Record<string, boolean>; notes: Record<string, string> }>;
  importedAt?: string;
  liveMergedAt?: string;
}
