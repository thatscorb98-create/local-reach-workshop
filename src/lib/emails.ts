import type { EmailCheck, EmailConfig, EmailDraft, EmailTemplate, Lead, OfferDecision } from './types';
import { offerDef } from './scoring';

export function signature(cfg: EmailConfig): string {
  return `${cfg.sender.name}\n${cfg.sender.business}\n${cfg.sender.email}`;
}

export function observationFor(lead: Lead, manyUnanswered = 3): string {
  const w = lead.website.status;
  if (w === 'none') return `I could not find a website for ${lead.business} when I looked.`;
  if (w === 'broken') return `The website link on your Google listing for ${lead.business} does not load.`;
  if (w === 'not_mobile') return `Your website does not resize for a phone screen, so it is hard to read on a phone.`;
  if (w === 'outdated') return `Your website looks out of date next to other ${lead.category} sites in ${lead.neighborhood}.`;
  if (lead.google.unansweredReviews >= manyUnanswered) {
    return `You have ${lead.google.unansweredReviews} Google reviews with no reply from you.`;
  }
  if (!lead.social.platforms.length) return `I could not find an Instagram or Facebook page for ${lead.business}.`;
  if (lead.social.lastPostDays !== null && lead.social.lastPostDays > 90) {
    return `Your last post on ${lead.social.platforms[0] ?? 'social media'} was ${lead.social.lastPostDays} days ago.`;
  }
  if (!lead.branding.logo) return `Your Google listing has ${lead.google.photos} photos and no logo I could find.`;
  if (lead.branding.photos < 8) return `Your Google listing has only ${lead.google.photos} photos.`;
  if (lead.google.rating < 4) return `Your Google rating is ${lead.google.rating.toFixed(1)} from ${lead.google.reviews} reviews.`;
  if (lead.google.reviews < lead.google.categoryMedianReviews) {
    return `You have ${lead.google.reviews} Google reviews, fewer than most ${lead.category} businesses nearby.`;
  }
  return `You have ${lead.google.reviews} Google reviews at ${lead.google.rating.toFixed(1)} stars and ${lead.google.photos} photos on your listing.`;
}

function fill(text: string, lead: Lead, offer: OfferDecision, cfg: EmailConfig, observation: string): string {
  return text
    .replaceAll('{{business}}', lead.business)
    .replaceAll('{{neighborhood}}', lead.neighborhood)
    .replaceAll('{{category}}', lead.category)
    .replaceAll('{{observation}}', observation)
    .replaceAll('{{signature}}', signature(cfg))
    .replaceAll('{{optOut}}', cfg.optOut);
}

function factsFor(lead: Lead, offer: OfferDecision, cfg: EmailConfig, observation: string) {
  const facts = [
    { label: 'Business', value: `${lead.business} — ${lead.category}, ${lead.neighborhood}` },
    { label: 'Observation used', value: observation },
    { label: 'Website', value: lead.website.status === 'none' ? 'none found' : lead.website.status.replace('_', ' ') },
    {
      label: 'Google',
      value: `${lead.google.rating.toFixed(1)} stars, ${lead.google.reviews} reviews, ${lead.google.photos} photos${lead.google.verified ? '' : ', unverified'}`,
    },
    { label: 'Unanswered reviews', value: `${lead.google.unansweredReviews} of ${lead.google.reviews}` },
    {
      label: 'Social',
      value: lead.social.platforms.length
        ? `${lead.social.platforms.join(', ')} — last post ${lead.social.lastPostDays ?? 'unknown'} days ago`
        : 'no profiles found',
    },
    { label: 'Branding', value: `${lead.branding.logo ? 'logo found' : 'no logo'}, ${lead.branding.photos} brand photos` },
    { label: 'Best offer', value: `${offer.label} at ${offer.priceLabel}` },
    { label: 'Opt-out line', value: cfg.optOut },
    { label: 'Sender', value: `${cfg.sender.name}, ${cfg.sender.business}, ${cfg.sender.email}` },
  ];
  return facts;
}

export function buildDraft(lead: Lead, offer: OfferDecision, cfg: EmailConfig, variantIndex = 0, manyUnanswered = 3): EmailDraft {
  const templates: EmailTemplate[] = cfg.templates[offer.id] ?? cfg.templates.website;
  const variant = ((variantIndex % templates.length) + templates.length) % templates.length;
  const template = templates[variant];
  const observation = observationFor(lead, manyUnanswered);
  const body = fill(template.body, lead, offer, cfg, observation);
  const subject = fill(template.subject, lead, offer, cfg, observation).replaceAll('\n', ' ').trim();
  const allFacts = factsFor(lead, offer, cfg, observation);
  const facts = allFacts.filter((f) =>
    template.facts.includes('business') && f.label === 'Business' ? true : template.facts.some((key) => factKeyMatches(key, f.label)),
  );
  return {
    leadId: lead.id,
    subject,
    body,
    offer,
    observation,
    facts,
    variant,
    templateId: template.id,
  };
}

function factKeyMatches(key: string, label: string): boolean {
  const map: Record<string, string> = {
    business: 'Business',
    neighborhood: 'Business',
    website: 'Website',
    google: 'Google',
    unanswered: 'Unanswered reviews',
    social: 'Social',
    branding: 'Branding',
    offer: 'Best offer',
    price: 'Best offer',
  };
  return map[key] === label || label === 'Observation used' || label === 'Opt-out line' || label === 'Sender';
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
  if (draft.offer.price !== def.price) {
    failures.push(`The offer price is wrong for ${def.label}.`);
  }
  if (!body.includes(def.priceLabel)) {
    failures.push(`The price line is missing (${def.priceLabel} for ${def.label}).`);
  }

  if (!body.includes(cfg.optOut)) {
    failures.push('The exact opt-out line is missing.');
  }

  const sig = signature(cfg);
  if (!body.includes(sig)) {
    failures.push('The sender name, business or email is missing or wrong.');
  }

  if (!subject.trim()) {
    failures.push('The subject is empty.');
  }
  if (subject.length > cfg.checks.subjectMaxLength) {
    failures.push(`The subject is longer than ${cfg.checks.subjectMaxLength} characters.`);
  }
  if (subject === subject.toUpperCase() && /[A-Za-z]/.test(subject)) {
    failures.push('The subject is in all caps.');
  }
  const bangs = (subject.match(/!/g) ?? []).length + (body.match(/!/g) ?? []).length;
  if (bangs > cfg.checks.maxExclamation) {
    failures.push(`More than ${cfg.checks.maxExclamation} exclamation mark in the subject and body.`);
  }

  const lower = `${subject}\n${body}`.toLowerCase();
  const hits = cfg.checks.bannedWords.filter((word) => lower.includes(word.toLowerCase()));
  if (hits.length) {
    failures.push(`Banned hype words: ${hits.join(', ')}.`);
  }

  if (words >= cfg.checks.maxWords) {
    failures.push(`Too long: ${words} words, limit is under ${cfg.checks.maxWords}.`);
  }

  const questions = (body.match(/\?/g) ?? []).length;
  if (questions !== 1) {
    failures.push('The email needs exactly one clear ask (one question).');
  }

  return { ok: failures.length === 0, failures, words };
}

export function emailsToCsv(rows: { draft: EmailDraft; lead: Lead; check: EmailCheck; sentAt?: string }[]): string {
  const esc = (v: string | number | undefined) => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const header = ['business', 'to', 'subject', 'body', 'offer', 'price', 'status', 'failures', 'sent_at'];
  const lines = rows.map(({ draft, lead, check, sentAt }) =>
    [
      lead.business,
      lead.email ?? '',
      draft.subject,
      draft.body,
      `${draft.offer.label} ${draft.offer.priceLabel}`,
      draft.offer.price,
      check.ok ? (sentAt ? 'sent' : 'ready') : 'held',
      check.failures.join(' | '),
      sentAt ?? '',
    ]
      .map(esc)
      .join(','),
  );
  return [header.join(','), ...lines].join('\n');
}
