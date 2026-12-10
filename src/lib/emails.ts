import type { EmailCheck, EmailConfig, EmailDraft, EmailTemplate, Lead, OfferDecision, OfferId } from './types';
import { offerDef } from './scoring';
import { floorFor, priceFor, priceLabelFor } from './rules';
import { demoSentence, monthlySentence, noEmailHook } from './channels';
import { observationDetail, observationFor, observationMenu } from './observation';
import { allowedOffers, offersForObservation, pickVariety, tradeGroupFor, varietyConfig, type VarietyUse } from './variety';

export { observationFor };
export type { Observation } from './observation';

// The writer is a template engine, not a language model: zero model tokens, zero
// model cost. The field is stored per email so a later writer can report usage.
const MODEL_TOKENS = 0;

// A long legal or keyword name is cut to the part people say: up to the first
// colon, pipe or dash, then to a short word boundary. The rest of the subject
// stays as written, so "Mr. Roof Cleveland: The Largest Residential Roofers"
// becomes "Mr. Roof Cleveland: one small fix".
function shortBusiness(name: string): string {
  const first = String(name ?? '').split(/[:|–—]|\s-\s/)[0]?.trim() ?? '';
  const base = first.length >= 3 ? first : String(name ?? '').trim();
  if (base.length <= 28) return base;
  const cut = base.slice(0, 28);
  const atSpace = cut.lastIndexOf(' ');
  return (atSpace > 12 ? cut.slice(0, atSpace) : cut).replace(/[,.;:-]+$/, '').trim();
}

// A place name never appears twice in a subject. A business name can already
// hold its city ("Home Bakeries in Cleveland"), and a subject that adds it again
// would read "Home Bakeries in Cleveland in Cleveland". The extra place phrase
// is removed, so the subject stays "About Home Bakeries in Cleveland".
export function cleanSubject(subject: string, lead: Lead): string {
  const city = String(lead.neighborhood ?? '').split(',')[0].trim();
  let out = String(subject ?? '').replace(/\s+/g, ' ').trim();
  if (!city) return out;
  const escaped = city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mention = new RegExp(`\\b${escaped}\\b`, 'gi');
  const inCity = new RegExp(`\\s+in\\s+${escaped}\\b`, 'gi');
  const count = (text: string): number => (text.match(mention) ?? []).length;
  const allowed = Math.max(1, count(String(lead.business ?? '')));
  for (let guard = 0; guard < 5 && count(out) > allowed; guard += 1) {
    const found = out.match(inCity);
    if (!found || !found.length) break;
    const phrase = found[found.length - 1];
    const at = out.toLowerCase().lastIndexOf(phrase.toLowerCase());
    if (at < 0) break;
    out = `${out.slice(0, at)}${out.slice(at + phrase.length)}`.replace(/\s+/g, ' ').trim();
  }
  return out.replace(/[\s,;:.\-–—]+$/, '').trim();
}

// The rule is a subject of at most `max` characters, so a long business name is
// shortened first and the rest of the subject is kept.
export function fitSubject(subject: string, lead: Lead, max: number): string {
  const clean = cleanSubject(subject, lead);
  if (clean.length <= max) return clean;
  const full = String(lead.business ?? '').trim();
  const short = shortBusiness(full);
  if (short && short.length < full.length && clean.toLowerCase().includes(full.toLowerCase())) {
    const replaced = clean.replace(full, short).replace(/\s+/g, ' ').trim();
    if (replaced.length <= max) return replaced;
  }
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const atSpace = cut.lastIndexOf(' ');
  return (atSpace > max * 0.6 ? cut.slice(0, atSpace) : cut).replace(/[,;:\-–—]+$/, '').trim();
}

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

// The offer is chosen by the trade group, so its decision is built here from the
// same config the rules use: one price, one floor, USD only.
function chosenOffer(id: OfferId): OfferDecision {
  const def = offerDef(id);
  return {
    id: def.id,
    label: def.label,
    price: priceFor(def.id, 'USD'),
    priceLabel: priceLabelFor(def.id, 'USD'),
    priceNote: def.priceNote,
    reason: 'Chosen for this trade group.',
    currency: 'USD',
    floor: floorFor(def.id, 'USD'),
  };
}

// The observation comes from stored page facts, in the order set by
// src/lib/observation.ts. The no-email hook is used once: either as the
// observation or as the {{noEmail}} line, never both.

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
  recent?: VarietyUse[],
): EmailDraft | null {
  const obs = observationDetail(lead, manyUnanswered);
  if (!obs) return null;
  // No rotation history passed (previews, tests): the per-offer template path.
  // Real sends pass the seven day history and get the varied copy.
  if (recent === undefined) return templateDraft(lead, offer, cfg, variantIndex, manyUnanswered, obs);
  const pick = pickVariety(lead, recent, manyUnanswered);
  const vcfg = varietyConfig();
  if (!vcfg) return templateDraft(lead, offer, cfg, variantIndex, manyUnanswered, obs);
  // No trade group, or no offer that answers the observation: no draft.
  if (!pick) return null;

  const chosen = pick.offerId === offer.id ? offer : chosenOffer(pick.offerId);
  // The body must say the observation the rotation picked, not the strongest one.
  const picked = pick.observation;
  const parts: CopyParts = {
    observation: picked.text,
    noEmail: picked.id === 'no-email' ? '' : noEmailHook(lead),
    monthly: monthlySentence(chosen, lead),
    demo: demoSentence(lead),
  };
  const def = vcfg.groups[pick.variety.group];
  const openingIndex = def.openings.findIndex((o) => o.id === pick.variety.opening);
  const offerIndex = def.offers.indexOf(pick.variety.offer);
  const obsIndex = vcfg.observations.indexOf(pick.variety.observation);
  const subjectText = vcfg.subjects[(openingIndex + offerIndex * 2 + obsIndex * 3 + vcfg.subjects.length) % vcfg.subjects.length];

  const opening = fill(pick.openingText, lead, parts, cfg, chosen);
  const offerLine = fill(vcfg.offers[chosen.id], lead, parts, cfg, chosen);
  const ask = fill(pick.askText, lead, parts, cfg, chosen);
  const subject = fitSubject(fill(subjectText, lead, parts, cfg, chosen).replaceAll('\n', ' ').trim(), lead, cfg.checks.subjectMaxLength);
  const body = [opening, '', picked.text, '', offerLine, '', ask, '', signature(cfg), '', cfg.optOut].join('\n');
  const allFacts = factsFor(lead, chosen, cfg, picked.text, parts);
  const template = { id: `${pick.variety.group}-a`, subject: subjectText, body, facts: ['business', 'observation', 'offer', 'price'] };
  const facts = allFacts.filter((f) =>
    ['Observation used', 'No-email line', 'Demo link', 'Opt-out line', 'Sender'].includes(f.label) ||
    template.facts.some((key) => key === 'business' ? f.label === 'Business' : f.label.toLowerCase().includes(key === 'price' || key === 'offer' ? 'offer' : key)),
  );
  return {
    leadId: lead.id,
    kind: 'first',
    subject,
    body,
    offer: chosen,
    observation: picked.text,
    facts,
    variant: openingIndex + offerIndex * 10 + obsIndex * 100,
    templateId: template.id,
    modelTokens: MODEL_TOKENS,
    subjectStyle: subjectStyle(subject, lead),
    openingStyle: openingStyle(body, lead),
    noEmailHook: parts.noEmail || undefined,
    monthly: parts.monthly,
    demoUrl: parts.demo || undefined,
    variety: pick.variety,
  };
}

// The per-offer template path. Used when the variety config is missing, so the
// writer never goes silent.
function templateDraft(
  lead: Lead,
  offer: OfferDecision,
  cfg: EmailConfig,
  variantIndex = 0,
  manyUnanswered = 3,
  obsIn?: { text: string; id: string },
): EmailDraft | null {
  const obs = obsIn ?? observationDetail(lead, manyUnanswered);
  if (!obs) return null;
  const group = tradeGroupFor(lead);
  if (!group) return null;
  // The offer must answer the observation here too, so the fallback writer
  // follows the same rule as the rotation.
  const groupOffers = varietyConfig()?.groups?.[group]?.offers ?? [];
  const answering = groupOffers.filter((id) => offersForObservation(obs.id).includes(id)) as OfferId[];
  if (!answering.length) return null;
  const chosen = answering.includes(offer.id) ? offer : chosenOffer(answering[0]);
  offer = chosen;
  const observation = obs.text;
  const templates: EmailTemplate[] = cfg.templates[offer.id] ?? cfg.templates.website;
  const variant = ((variantIndex % templates.length) + templates.length) % templates.length;
  const template = templates[variant];
  const parts: CopyParts = {
    observation,
    noEmail: obs.id === 'no-email' ? '' : noEmailHook(lead),
    monthly: monthlySentence(offer, lead),
    demo: demoSentence(lead),
  };
  const body = fill(template.body, lead, parts, cfg, offer);
  const subject = fitSubject(fill(template.subject, lead, parts, cfg, offer).replaceAll('\n', ' ').trim(), lead, cfg.checks.subjectMaxLength);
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
  const obs = observationDetail(lead, manyUnanswered);
  if (!obs) return null;
  const observation = obs.text;
  const template = cfg.followUp;
  const parts: CopyParts = {
    observation,
    noEmail: obs.id === 'no-email' ? '' : noEmailHook(lead),
    monthly: monthlySentence(offer, lead),
    demo: demoSentence(lead),
  };
  const body = fill(template.body, lead, parts, cfg, offer);
  const subject = fitSubject(fill(template.subject, lead, parts, cfg, offer).replaceAll('\n', ' ').trim(), lead, cfg.checks.subjectMaxLength);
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
  // A price is a symbol and its number. A letter or a comma after the number
  // ("It is $349, one time.") is punctuation, not part of the price.
  return body.match(/[$£€]\s?\d[\d,]*|(?:CA|A|NZ)\$\s?\d[\d,]*/g)?.map((s) => s.replace(/\s/g, '').replace(/,+$/, '')) ?? [];
}

export function checkEmail(draft: EmailDraft, lead: Lead, bestOffer: OfferDecision, cfg: EmailConfig): EmailCheck {
  const failures: string[] = [];
  const body = draft.body;
  const subject = draft.subject;
  const words = countWords(body);

  if (!firstLines(body, 2).toLowerCase().includes(lead.business.toLowerCase())) {
    failures.push('Business name is not in the first two lines.');
  }

  const menu = observationMenu(lead);
  const proven = menu.some((o) => o.text === draft.observation);
  if (!draft.observation || !proven) {
    failures.push('The observation is not one of the facts saved for this lead.');
  } else if (!body.includes(draft.observation)) {
    failures.push('The email does not include the specific observation.');
  }

  // The offer is chosen by the trade group rotation, so it must be one of that
  // group's offers. The old rule offer stays the fallback and the profile shows it.
  const chosenOffers = [...allowedOffers(lead), bestOffer.id];
  if (!chosenOffers.includes(draft.offer.id)) {
    failures.push(`The offer is not one of this trade group's offers (rule says ${bestOffer.label}).`);
  }

  const def = offerDef(draft.offer.id);
  // One market, one currency: every draft is priced in USD.
  const currency = 'USD' as const;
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

  // The business is in Ohio and sells to US owners, so a draft may only name USD.
  const foreignSymbol = body.match(/A\$|CA\$|NZ\$|€|£/);
  const foreignCode = body.match(/(?:^|[^A-Za-z])(AUD|CAD|EUR|GBP|NZD)(?:[^A-Za-z]|$)/);
  if (foreignSymbol || foreignCode) {
    failures.push(`The email names a currency other than USD (${(foreignSymbol ?? foreignCode)?.[0].trim()}).`);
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
  const askId = draft.variety?.ask;
  if (askId) {
    const askText = String(varietyConfig().asks[askId] ?? '').replaceAll('{{business}}', lead.business);
    if (askText && !body.includes(askText)) failures.push('The ask does not match the chosen ask.');
  }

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
