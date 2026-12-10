import scoringJson from '../../config/scoring.json';
import offersJson from '../../config/offers.json';
import emailJson from '../../config/email.json';
import type {
  EmailConfig,
  Lead,
  OfferDecision,
  OfferDef,
  OfferId,
  OffersConfig,
  ScoringConfig,
  SignalResult,
  ScoreResult,
  Weights,
} from './types';
import { floorFor, priceFor, priceLabelFor } from './rules';
import { hasVerifiedEmail } from './channels';

export const scoringConfig = scoringJson as unknown as ScoringConfig;
export const offersConfig = offersJson as unknown as OffersConfig;
export const emailConfig = emailJson as unknown as EmailConfig;

const known = (n: number | undefined | null): n is number => typeof n === 'number' && Number.isFinite(n);

export function offerDef(id: OfferId): OfferDef {
  const found = offersConfig.offers.find((o) => o.id === id);
  if (!found) throw new Error(`Unknown offer: ${id}`);
  return found;
}

export function genericInbox(email?: string): boolean {
  if (!email) return false;
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  return scoringConfig.thresholds.genericInboxPrefixes.some((p) => local === p || local.startsWith(`${p}.`) || local.startsWith(`${p}-`) || local.startsWith(`${p}_`));
}

export function websiteLabel(lead: Lead): string {
  switch (lead.website.status) {
    case 'none':
      return 'No website found';
    case 'broken':
      return 'Website link is broken';
    case 'outdated':
      return 'Website looks outdated';
    case 'not_mobile':
      return 'Website does not work on a phone';
    case 'ok':
      return 'Website found';
    default:
      return 'Website not known';
  }
}

function hasEmail(lead: Lead): boolean {
  return hasVerifiedEmail(lead);
}

function hasPhone(lead: Lead): boolean {
  return Boolean(lead.phone && lead.phone.trim());
}

export function websiteGapValue(lead: Lead): number {
  switch (lead.website.status) {
    case 'none':
    case 'broken':
      return 1;
    case 'outdated':
      return 0.7;
    case 'not_mobile':
      return 0.55;
    // A map or directory record that carries no website is a gap: no site was
    // found for this business. A stored address that was not read yet is not.
    case 'unknown':
      return lead.website.url ? 0 : 0.8;
    default:
      return 0;
  }
}

export function googlePresenceValue(lead: Lead): number {
  const t = scoringConfig.thresholds;
  const parts: number[] = [];
  const g = lead.google;
  if (known(g.reviews) && known(g.categoryMedianReviews)) {
    parts.push(Math.min(Math.max(1 - g.reviews / Math.max(g.categoryMedianReviews, 1), 0), 1));
  }
  if (known(g.rating)) parts.push(Math.min(Math.max((t.lowRating - g.rating) / 1, 0), 1));
  if (g.verified === false) parts.push(1);
  else if (g.verified === true) parts.push(0);
  if (known(g.photos)) parts.push(Math.min(Math.max(1 - g.photos / t.fewPhotos, 0), 1));
  if (!parts.length) return 0;
  return parts.reduce((a, b) => a + b, 0) / parts.length;
}

export function unansweredValue(lead: Lead): number {
  const g = lead.google;
  if (!known(g.reviews) || !known(g.unansweredReviews) || g.reviews <= 0) return 0;
  return Math.min(Math.max(g.unansweredReviews / g.reviews, 0), 1);
}

export function socialValue(lead: Lead): number {
  if (!lead.social.known) return 0;
  if (!lead.social.platforms.length) return 1;
  if (lead.social.lastPostDays === null) return 1;
  const days = lead.social.lastPostDays;
  const [d30, d60, d90] = scoringConfig.thresholds.dormantDays;
  if (days > d90) return 0.9;
  if (days > d60) return 0.65;
  if (days > d30) return 0.4;
  return 0;
}

export function contactValue(lead: Lead): number {
  let lost = 0;
  if (!hasEmail(lead)) lost += 0.3;
  if (!hasPhone(lead)) lost += 0.3;
  if (lead.hoursListed !== true) lost += 0.2;
  if (hasEmail(lead) && genericInbox(lead.email)) lost += 0.2;
  if (lead.email && lead.emailStatus !== 'verified') lost += 0.1;
  return Math.max(1 - lost, 0);
}

export function distanceValue(lead: Lead): number {
  // Leads are global now. Distance only matters when it is known; unknown is neutral.
  if (!known(lead.distanceMiles)) return 0.5;
  return Math.min(Math.max(1 - lead.distanceMiles / scoringConfig.maxMiles, 0), 1);
}

export function offerFitValue(lead: Lead, offer: OfferDecision): number {
  const base = offer.id === 'website' ? 0.9 : offer.id === 'reviews' ? 0.85 : offer.id === 'social' ? 0.8 : 0.75;
  return Math.min(base + (hasEmail(lead) ? 0.15 : 0) + (hasPhone(lead) ? 0.05 : 0), 1);
}

function decision(id: OfferId, reason: string, lead: Lead): OfferDecision {
  void lead;
  const def = offerDef(id);
  // The shop sells in the United States only: every offer is priced in USD.
  const currency = 'USD' as const;
  return {
    id,
    label: def.label,
    price: priceFor(id, currency),
    priceLabel: priceLabelFor(id, currency),
    priceNote: def.priceNote,
    reason,
    currency,
    floor: floorFor(id, currency),
  };
}

export function decideOffer(lead: Lead): OfferDecision {
  const t = scoringConfig.thresholds;
  let id: OfferId = offersConfig.fallback.offer;
  let reason = offersConfig.fallback.reason;
  const ruleFor = (offer: OfferId) => offersConfig.rules.find((r) => r.offer === offer)?.reason ?? reason;

  if (lead.website.status === 'none' || lead.website.status === 'broken') {
    id = 'website';
    reason = ruleFor('website');
  } else if (known(lead.google.unansweredReviews) && lead.google.unansweredReviews >= t.manyUnanswered) {
    id = 'reviews';
    reason = ruleFor('reviews');
  } else if (lead.social.known && (!lead.social.platforms.length || (lead.social.lastPostDays ?? 0) > t.dormantDays[2])) {
    id = 'social';
    reason = ruleFor('social');
  } else if (lead.branding.logo === false || (known(lead.branding.photos) && lead.branding.photos < t.fewPhotos)) {
    id = 'design';
    reason = ruleFor('design');
  }
  return decision(id, reason, lead);
}

export function offerEvidence(lead: Lead, id: OfferId): boolean {
  const t = scoringConfig.thresholds;
  if (id === 'website') return lead.website.status === 'none' || lead.website.status === 'broken';
  if (id === 'reviews') return known(lead.google.unansweredReviews) && lead.google.unansweredReviews >= t.manyUnanswered;
  if (id === 'social') return lead.social.known && (!lead.social.platforms.length || (lead.social.lastPostDays ?? 0) > t.dormantDays[2]);
  return lead.branding.logo === false || (known(lead.branding.photos) && lead.branding.photos < t.fewPhotos);
}

export interface RankedOffer {
  offer: OfferDecision;
  rank: number;
  fit: number;
  reason: string;
  evidence: boolean;
}

// Every offer for one business, with where it ranks and why.
export function rankOffers(lead: Lead): RankedOffer[] {
  const t = scoringConfig.thresholds;
  const brandGap = lead.branding.logo === false ? 1 : known(lead.branding.photos) ? Math.min(Math.max(1 - lead.branding.photos / t.fewPhotos, 0), 1) : 0;
  const fit: Record<OfferId, number> = {
    website: websiteGapValue(lead),
    reviews: unansweredValue(lead),
    social: socialValue(lead),
    design: brandGap,
  };
  const ids = offersConfig.offers.map((o) => o.id);
  return ids
    .map((id) => {
      const evidence = offerEvidence(lead, id);
      const rule = offersConfig.rules.find((r) => r.offer === id);
      const reason = evidence
        ? rule?.reason ?? 'This gap is visible in the source data.'
        : `No clear ${offerDef(id).label.toLowerCase()} gap in the source data, so this ranks below a real gap.`;
      return { offer: decision(id, reason, lead), rank: 0, fit: evidence ? 0.5 + fit[id] / 2 : fit[id] / 2, reason, evidence };
    })
    .sort((a, b) => b.fit - a.fit)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

function whyWebsite(lead: Lead): string {
  switch (lead.website.status) {
    case 'none':
      return 'No website found in the search result or on the page.';
    case 'broken':
      return 'The site link does not load.';
    case 'outdated':
      return 'The site looks old (old copyright year or dated markup).';
    case 'not_mobile':
      return 'The site has no phone viewport.';
    case 'ok':
      return 'A current, mobile-friendly site was found.';
    default:
      return 'The source record shows no website for this business.';
  }
}

function whyGoogle(lead: Lead): string {
  const g = lead.google;
  const parts: string[] = [];
  if (known(g.rating)) parts.push(`${g.rating.toFixed(1)} stars`);
  if (known(g.reviews)) parts.push(`${g.reviews} reviews`);
  if (known(g.photos)) parts.push(`${g.photos} photos`);
  if (g.verified === false) parts.push('listing not verified');
  if (known(g.reviews) && known(g.categoryMedianReviews) && g.reviews < g.categoryMedianReviews) {
    parts.push(`median for ${lead.category} is ${g.categoryMedianReviews}`);
  }
  return parts.length ? `${parts.join(', ')}.` : 'No rating or review data in the source.';
}

function whyUnanswered(lead: Lead): string {
  const g = lead.google;
  if (!known(g.reviews) || !known(g.unansweredReviews)) return 'No unanswered review data in the source.';
  if (g.reviews === 0) return 'No reviews found, so nothing answered.';
  return `${g.unansweredReviews} of ${g.reviews} ${g.reviews === 1 ? 'review has' : 'reviews have'} no owner reply.`;
}

function whySocial(lead: Lead): string {
  if (!lead.social.known) return 'No social profile data in the source.';
  if (!lead.social.platforms.length) return 'No social profiles found.';
  if (lead.social.lastPostDays === null) return 'Profiles exist but no post date is visible.';
  const p = lead.social.platforms[0] ?? 'social';
  return `Last ${p} post was ${lead.social.lastPostDays} days ago.`;
}

function whyContact(lead: Lead): string {
  const missing: string[] = [];
  if (!hasEmail(lead)) missing.push('no email');
  if (!hasPhone(lead)) missing.push('no phone');
  if (lead.hoursListed !== true) missing.push('no hours');
  if (hasEmail(lead) && genericInbox(lead.email)) missing.push('generic inbox');
  if (!missing.length) return 'Email, phone and hours are all on file.';
  return `Missing: ${missing.join(', ')}.`;
}

function whyDistance(lead: Lead): string {
  if (!known(lead.distanceMiles)) return 'Distance not known. Global lead, so distance is neutral.';
  return `${lead.distanceMiles.toFixed(1)} miles from ${scoringConfig.base.label}.`;
}

function whyOfferFit(lead: Lead, offer: OfferDecision): string {
  const reach = hasEmail(lead) ? 'email on file' : 'no email';
  return `${offer.label} at ${offer.priceLabel} is the first rule that matches (${reach}).`;
}

export function scoreLead(lead: Lead, weights: Weights = scoringConfig.weights): ScoreResult {
  const offer = decideOffer(lead);
  const values: { id: keyof Weights; value: number; why: string }[] = [
    { id: 'website', value: websiteGapValue(lead), why: whyWebsite(lead) },
    { id: 'google', value: googlePresenceValue(lead), why: whyGoogle(lead) },
    { id: 'unanswered', value: unansweredValue(lead), why: whyUnanswered(lead) },
    { id: 'social', value: socialValue(lead), why: whySocial(lead) },
    { id: 'contact', value: contactValue(lead), why: whyContact(lead) },
    { id: 'offerFit', value: offerFitValue(lead, offer), why: whyOfferFit(lead, offer) },
    { id: 'distance', value: distanceValue(lead), why: whyDistance(lead) },
  ];

  const totalWeight = Object.values(weights).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  const signals: SignalResult[] = values.map((v) => {
    const weight = Number.isFinite(weights[v.id]) ? weights[v.id] : 0;
    return {
      id: v.id,
      label: scoringConfig.signals[v.id].label,
      value: v.value,
      weight,
      points: totalWeight > 0 ? (weight * v.value * 100) / totalWeight : 0,
      why: v.why,
    };
  });

  const raw = signals.reduce((sum, s) => sum + s.points, 0);
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const band = scoringConfig.bands.find((b) => score >= b.min && score <= b.max) ?? scoringConfig.bands[scoringConfig.bands.length - 1];
  return { score, band, signals, bestOffer: offer };
}

export function scoreAll(leads: Lead[], weights: Weights = scoringConfig.weights) {
  return leads.map((lead) => ({ lead, result: scoreLead(lead, weights) }));
}

export function bandOf(score: number) {
  return scoringConfig.bands.find((b) => score >= b.min && score <= b.max) ?? scoringConfig.bands[scoringConfig.bands.length - 1];
}

export const signalsInOrder = (Object.keys(scoringConfig.weights) as (keyof Weights)[]).filter(
  (k) => k in scoringConfig.signals,
);
