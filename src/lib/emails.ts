import type { EmailCheck, EmailConfig, EmailDraft, EmailTemplate, Lead, OfferDecision } from './types';
import { offerDef } from './scoring';
import { currencyForLead, priceFor, priceLabelFor } from './rules';
import { demoSentence, monthlySentence, noEmailHook } from './channels';

// The writer is a template engine, not a language model: zero model tokens, zero
// model cost. The field is stored per email so a later writer can report usage.
const MODEL_TOKENS = 0;

export function subjectStyle(subject: string, lead: Lead): string {
  if (subject.includes('?')) return 'question';
  if (subject.toLowerCase().startsWith(lead.business.toLowerCase().slice(0, 8))) return 'name-first';
  if (subject.length <= 40) return 'short';
  return 'plain';
}

export function openingStyle(body: string, lead: Lead): string {
  const first = body.split('\n').map((l) => l.trim()).filter(Boolean)[0] ?? '';
  if (first.toLowerCase().includes(lead.business.toLowerCase())) return 'name-first';
  if (first.toLowerCase().startsWith('hi')) return 'greeting';
  return 'observation';
}

export function signature(cfg: EmailConfig): string {
  const lines = [cfg.sender.name, cfg.sender.business, cfg.sender.email];
  if (cfg.sender.address) lines.push(cfg.sender.address);
  return lines.join('\n');
}

const known = (n: number | undefined | null): n is number => typeof n === 'number' && Number.isFinite(n);

// Returns a sentence only when the lead's own data supports it. Otherwise null.
export function observationFor(lead: Lead, manyUnanswered = 3): string | null {
  const w = lead.website.status;
  if (w === 'none') return `I could not find a website for ${lead.business} when I looked.`;
  if (w === 'broken') return `The website link I found for ${lead.business} does not load.`;
  if (w === 'not_mobile') return `Your website does not resize for a phone screen, so it is hard to read on a phone.`;
  if (w === 'outdated') return `Your website looks out of date next to other ${lead.category} sites in ${lead.neighborhood}.`;
  if (known(lead.google.unansweredReviews) && lead.google.unansweredReviews >= manyUnanswered) {
    return `You have ${lead.google.unansweredReviews} Google reviews with no reply from you.`;
  }
  if (lead.social.known && !lead.social.platforms.length) return `I could not find an Instagram or Facebook page for ${lead.business}.`;
  if (lead.social.known && lead.social.lastPostDays !== null && lead.social.lastPostDays > 90) {
    return `Your last post on ${lead.social.platforms[0] ?? 'social media'} was ${lead.social.lastPostDays} days ago.`;
  }
  if (lead.branding.logo === false) return `Your Google listing has no logo I could find.`;
  if (known(lead.branding.photos) && lead.branding.photos < 8) return `Your listing shows only ${lead.branding.photos} photos.`;
  if (known(lead.google.rating) && lead.google.rating < 4) {
    return `Your Google rating is ${lead.google.rating.toFixed(1)} from ${lead.google.reviews ?? 'a few'} reviews.`;
  }
  if (known(lead.google.reviews) && known(lead.google.categoryMedianReviews) && lead.google.reviews < lead.google.categoryMedianReviews) {
    return `You have ${lead.google.reviews} Google reviews, fewer than most ${lead.category} businesses nearby.`;
  }
  if (known(lead.google.reviews)) {
    const rating = known(lead.google.rating) ? ` at ${lead.google.rating.toFixed(1)} stars` : '';
    return `Your listing shows ${lead.google.reviews} Google reviews${rating}.`;
  }
  return null;
}

interface CopyParts {
  observation: string;
  noEmail: string;
  monthly: string;
  demo: string;
}

function fill(text: string, lead: Lead, parts: CopyParts, cfg: EmailConfig, offer?: OfferDecision): string {
  return text
    .replaceAll('{{business}}', lead.business)
    .replaceAll('{{neighborhood}}', lead.neighborhood)
    .replaceAll('{{category}}', lead.category)
    .replaceAll('{{observation}}', parts.observation)
    .replaceAll('{{noEmail}}', parts.noEmail ? `${parts.noEmail} ` : '')
    .replaceAll('{{monthly}}', parts.monthly ? `${parts.monthly} ` : '')
    .replaceAll('{{demo}}', parts.demo ? `${parts.demo} ` : '')
    .replaceAll('{{offer}}', offer?.label ?? '')
    .replaceAll('{{price}}', offer?.priceLabel ?? '')
    .replaceAll('{{priceNote}}', offer?.priceNote ?? '')
    .replaceAll('{{country}}', lead.country ?? '')
    .replaceAll('{{currency}}', offer?.currency ?? '')
    .replaceAll('{{signature}}', signature(cfg))
    .replaceAll('{{optOut}}', cfg.optOut);
}

function factsFor(lead: Lead, offer: OfferDecision, cfg: EmailConfig, observation: string, parts: CopyParts) {
  const rows = [
    { label: 'Business', value: `${lead.business} — ${lead.category}, ${lead.neighborhood}` },
    { label: 'Observation used', value: observation },
    { label: 'Website', value: lead.website.status === 'unknown' ? 'unknown' : lead.website.status.replace('_', ' ') },
    {
      label: 'Google',
      value:
        known(lead.google.rating) || known(lead.google.reviews)
          ? `${known(lead.google.rating) ? lead.google.rating.toFixed(1) : '?'} stars, ${known(lead.google.reviews) ? lead.google.reviews : '?'} reviews`
          : 'unknown',
    },
    { label: 'Unanswered reviews', value: known(lead.google.unansweredReviews) ? String(lead.google.unansweredReviews) : 'unknown' },
    {
      label: 'Social',
      value: lead.social.known
        ? lead.social.platforms.length
          ? `${lead.social.platforms.join(', ')} — last post ${lead.social.lastPostDays ?? 'unknown'} days ago`
          : 'no profiles found'
        : 'unknown',
    },
    { label: 'Best offer', value: `${offer.label} at ${offer.priceLabel}` },
    { label: 'Source', value: lead.sources[0]?.url ?? 'none' },
    { label: 'Opt-out line', value: cfg.optOut },
    { label: 'Sender', value: `${cfg.sender.name}, ${cfg.sender.business}, ${cfg.sender.email}${cfg.sender.address ? `, ${cfg.sender.address}` : ''}` },
  ];
  if (parts.noEmail) rows.push({ label: 'No-email line', value: parts.noEmail });
  if (parts.demo) rows.push({ label: 'Demo link', value: parts.demo });
  return rows;
}

export function buildDraft(
  lead: Lead,
  offer: OfferDecision,
  cfg: EmailConfig,
  variantIndex = 0,
  manyUnanswered = 3,
): EmailDraft | null {
  const observation = observationFor(lead, manyUnanswered);
  if (!observation) return null;
  const templates: EmailTemplate[] = cfg.templates[offer.id] ?? cfg.templates.website;
  const variant = ((variantIndex % templates.length) + templates.length) % templates.length;
  const template = templates[variant];
  const parts: CopyParts = {
    observation,
    noEmail: noEmailHook(lead),
    monthly: monthlySentence(offer, lead),
    demo: demoSentence(lead),
  };
  const body = fill(template.body, lead, parts, cfg, offer);
  const subject = fill(template.subject, lead, parts, cfg, offer).replaceAll('\n', ' ').trim();
  const allFacts = factsFor(lead, offer, cfg, observation, parts);
  const facts = allFacts.filter((f) =>
    ['Observation used', 'No-email line', 'Demo link', 'Opt-out line', 'Sender'].includes(f.label) ||
    template.facts.some((key) => key === 'business' ? f.label === 'Business' : f.label.toLowerCase().includes(key === 'price' || key === 'offer' ? 'offer' : key)),
  );
  return {
    leadId: lead.id,
    kind: 'first',
    subject,
    body,
    offer,
    observation,
    facts,
    variant,
    templateId: template.id,
    modelTokens: MODEL_TOKENS,
    subjectStyle: subjectStyle(subject, lead),
    openingStyle: openingStyle(body, lead),
    noEmailHook: parts.noEmail || undefined,
    monthly: parts.monthly,
    demoUrl: parts.demo || undefined,
  };
}

export function buildFollowUpDraft(lead: Lead, offer: OfferDecision, cfg: EmailConfig, manyUnanswered = 3): EmailDraft | null {
  const observation = observationFor(lead, manyUnanswered);
  if (!observation) return null;
  const template = cfg.followUp;
  const parts: CopyParts = {
    observation,
    noEmail: noEmailHook(lead),
    monthly: monthlySentence(offer, lead),
    demo: demoSentence(lead),
  };
  const body = fill(template.body, lead, parts, cfg, offer);
  const subject = fill(template.subject, lead, parts, cfg, offer).replaceAll('\n', ' ').trim();
  return {
    leadId: lead.id,
    kind: 'follow-up',
    subject,
    body,
    offer,
    observation,
    facts: factsFor(lead, offer, cfg, observation, parts).filter((f) => ['Business', 'Observation used', 'Best offer', 'No-email line', 'Demo link', 'Opt-out line', 'Sender'].includes(f.label)),
    variant: 0,
    templateId: template.id,
    modelTokens: MODEL_TOKENS,
    subjectStyle: subjectStyle(subject, lead),
    openingStyle: openingStyle(body, lead),
    noEmailHook: parts.noEmail || undefined,
    monthly: parts.monthly,
    demoUrl: parts.demo || undefined,
  };
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function firstLines(body: string, n: number): string {
  return body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, n)
    .join(' ');
}

function priceLabelsIn(body: string): string[] {
  return body.match(/[$£€]\s?[\d,]+|(?:CA|A|NZ)\$\s?[\d,]+/g)?.map((s) => s.replace(/\s/g, '')) ?? [];
}

export function checkEmail(draft: EmailDraft, lead: Lead, bestOffer: OfferDecision, cfg: EmailConfig): EmailCheck {
  const failures: string[] = [];
  const body = draft.body;
  const subject = draft.subject;
  const words = countWords(body);

  if (!firstLines(body, 2).toLowerCase().includes(lead.business.toLowerCase())) {
    failures.push('Business name is not in the first two lines.');
  }

  const expectedObservation = observationFor(lead);
  if (!draft.observation || draft.observation !== expectedObservation) {
    failures.push('The observation does not match this lead’s current data.');
  } else if (!body.includes(draft.observation)) {
    failures.push('The email does not include the specific observation.');
  }

  if (draft.offer.id !== bestOffer.id) {
    failures.push(`The offer does not match the rule (rule says ${bestOffer.label}).`);
  }

  const def = offerDef(draft.offer.id);
  const currency = currencyForLead(lead);
  const expectedPrice = priceFor(def.id, currency);
  const expectedLabel = priceLabelFor(def.id, currency);
  if (draft.offer.price !== expectedPrice || draft.offer.currency !== currency) {
    failures.push(`The offer price is wrong for ${def.label} in ${currency}.`);
  }
  if (!body.includes(expectedLabel)) {
    failures.push(`The price line is missing (${expectedLabel} for ${def.label}).`);
  }

  // One clear thing at one clear price, plus the one monthly next step.
  const monthly = monthlySentence(draft.offer, lead);
  if (!body.includes(monthly)) {
    failures.push('The monthly option, with its three month minimum, is missing.');
  }
  if (/\b(a|per)\s+month\b/i.test(body) && !/three month minimum/i.test(body)) {
    failures.push('A monthly service must name the three month minimum.');
  }
  const monthlyLabel = priceLabelFor('social', currency);
  const allowed = new Set([expectedLabel.replace(/\s/g, ''), monthlyLabel.replace(/\s/g, '')]);
  const extraPrices = priceLabelsIn(body).filter((p) => !allowed.has(p));
  if (extraPrices.length) {
    failures.push(`More than one offer price is named: ${[...new Set(extraPrices)].join(', ')}.`);
  }

  // The no-email line appears only when it is true for this lead.
  const hook = noEmailHook(lead);
  if (hook && !body.includes(hook)) failures.push('The no-email line is missing for a lead with no email and no form.');
  if (!hook && /could not find an email address/i.test(body)) failures.push('The email claims there is no address, but this lead has one on the page.');

  // One demo link at most, only when the owner allowed it for this category.
  const demo = demoSentence(lead);
  if (demo && !body.includes(demo)) failures.push('The approved demo link is missing.');
  const links = body.match(/https?:\/\/[^\s)]+/g) ?? [];
  for (const link of links) {
    if (!demo || !demo.includes(link)) failures.push(`Link ${link} is not the approved demo link.`);
  }
  if (demo && /\b(this|that)\s+is\s+your\b|\byour\s+new\s+site\b/i.test(body)) {
    failures.push('The demo must never be described as the lead’s own site.');
  }

  if (!body.includes(cfg.optOut)) {
    failures.push('The exact opt-out line is missing.');
  }

  const sig = signature(cfg);
  if (!body.includes(sig)) {
    failures.push('The sender name, business or email is missing or wrong.');
  }

  if (!subject.trim()) failures.push('The subject is empty.');
  if (subject.length > cfg.checks.subjectMaxLength) failures.push(`The subject is longer than ${cfg.checks.subjectMaxLength} characters.`);
  if (subject === subject.toUpperCase() && /[A-Za-z]/.test(subject)) failures.push('The subject is in all caps.');
  const bangs = (subject.match(/!/g) ?? []).length + (body.match(/!/g) ?? []).length;
  if (bangs > cfg.checks.maxExclamation) failures.push(`More than ${cfg.checks.maxExclamation} exclamation mark in the subject and body.`);

  const lower = `${subject}\n${body}`.toLowerCase();
  const hits = cfg.checks.bannedWords.filter((word) => lower.includes(word.toLowerCase()));
  if (hits.length) failures.push(`Banned hype words: ${hits.join(', ')}.`);

  if (words >= cfg.checks.maxWords) failures.push(`Too long: ${words} words, limit is under ${cfg.checks.maxWords}.`);

  const questions = (body.match(/\?/g) ?? []).length;
  if (questions !== 1) failures.push('The email needs exactly one clear ask (one question).');

  return { ok: failures.length === 0, failures, words };
}

export function emailsToCsv(rows: { draft: EmailDraft | null; lead: Lead; check: EmailCheck; sentAt?: string }[]): string {
  const esc = (v: string | number | undefined) => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const header = ['business', 'to', 'subject', 'body', 'offer', 'price', 'status', 'failures', 'sent_at'];
  const lines = rows.map(({ draft, lead, check, sentAt }) =>
    [
      lead.business,
      lead.email ?? '',
      draft?.subject ?? '',
      draft?.body ?? '',
      draft ? `${draft.offer.label} ${draft.offer.priceLabel}` : '',
      draft?.offer.price ?? '',
      check.ok ? (sentAt ? 'sent' : 'ready') : 'held',
      check.failures.join(' | '),
      sentAt ?? '',
    ]
      .map(esc)
      .join(','),
  );
  return [header.join(','), ...lines].join('\n');
}
