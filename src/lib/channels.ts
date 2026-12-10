import { currencyForLead, leadsConfig, rulesConfig } from './rules';
import type { Channel, ChannelOption, EmailInfo, Lead, OfferDecision } from './types';

const trust = rulesConfig.emailTrust;

const PERSONAL = new Set(trust.personalDomains.map((d) => d.toLowerCase()));
const BLOCKED = new Set([
  ...trust.blockedDomains.map((d) => d.toLowerCase()),
  ...leadsConfig.directoryHosts.map((d) => d.toLowerCase().replace(/^www\./, '')),
]);

const personalHints = ['gmail', 'googlemail', 'outlook', 'hotmail', 'live.', 'yahoo', 'icloud', 'me.com', 'aol.', 'proton', 'gmx', 'mail.com', 'yandex'];

// Common second-level suffixes keep co.uk, com.au and similar domains whole.
const TWO_PART = new Set(['co.uk', 'org.uk', 'ac.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'net.nz', 'org.nz', 'co.za', 'com.br']);

export function hostOf(url?: string): string {
  try {
    return new URL(String(url)).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

export function registrableDomain(host: string): string {
  const clean = host.replace(/^www\./i, '').toLowerCase();
  if (!clean) return '';
  const parts = clean.split('.');
  if (parts.length <= 2) return clean;
  const lastTwo = parts.slice(-2).join('.');
  if (TWO_PART.has(lastTwo)) return parts.slice(-3).join('.');
  return lastTwo;
}

export function domainOf(lead: { website?: { url?: string } }): string {
  return registrableDomain(hostOf(lead.website?.url));
}

export function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1);
}

function compact(text: string): string {
  return normalizeWords(text).join('');
}

function domainMatchesName(emailDomain: string, business: string): boolean {
  const core = registrableDomain(emailDomain).split('.')[0] ?? '';
  if (!core) return false;
  const flatName = compact(business);
  if (flatName.length >= 6 && (core.includes(flatName) || flatName.includes(core))) return true;
  const tokens = normalizeWords(business).filter((w) => w.length >= trust.minTokenLength && !['the', 'and', 'shop', 'store', 'cafe', 'café'].includes(w));
  return tokens.some((w) => core.includes(w));
}

function blockedDomain(host: string): boolean {
  const clean = host.toLowerCase();
  return [...BLOCKED].some((d) => clean === d || clean.endsWith(`.${d}`));
}

// An email is trusted only when it can belong to this business. The page that
// held it must be on the business's own site. Personal mailboxes are accepted
// only from that same site. Directory, booking, review and web-design domains
// are always rejected.
export function verifyEmail(rawEmail: string, lead: Pick<Lead, 'business' | 'website'>, sourceUrl: string): EmailInfo {
  const email = String(rawEmail ?? '').trim().toLowerCase();
  const site = domainOf(lead);
  const source = registrableDomain(hostOf(sourceUrl));
  const emailDomain = email.split('@')[1] ?? '';
  const base: EmailInfo = { address: email, status: 'unverified', reason: '', sourceUrl };

  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return { ...base, reason: 'Not a valid address.' };
  if (!site) return { ...base, reason: 'The lead has no own website to check against.' };
  if (source !== site) return { ...base, reason: 'The page is not on the business\'s own site.' };
  if (blockedDomain(emailDomain)) return { ...base, reason: `Email domain ${emailDomain} belongs to a directory, booking site or web builder.` };
  if (personalHints.some((h) => emailDomain.includes(h))) {
    const local = email.split('@')[0] ?? '';
    if (rulesConfig.enrichment.ignoreEmailsLocal.includes(local) || leadsConfig.directoryHosts.some((d) => local === d)) {
      return { ...base, reason: 'A generic address on a personal mail domain.' };
    }
    return { ...base, status: 'verified', reason: 'Personal mailbox found on the business\'s own site.' };
  }
  if (registrableDomain(emailDomain) === site) {
    return { ...base, status: 'verified', reason: 'Email domain matches the business website.' };
  }
  if (domainMatchesName(emailDomain, lead.business)) {
    return { ...base, status: 'verified', reason: 'Email domain contains the business name.' };
  }
  return { ...base, reason: `Email domain ${emailDomain} does not match ${site} or the business name.` };
}

export function bestEmail(
  lead: Pick<Lead, 'business' | 'website' | 'email' | 'emailStatus' | 'emailReason' | 'emailSource'>,
): EmailInfo | null {
  if (!lead.email) return null;
  return {
    address: lead.email,
    status: lead.emailStatus === 'verified' ? 'verified' : 'unverified',
    reason: lead.emailReason ?? (lead.emailStatus === 'verified' ? 'Verified.' : 'Unverified.'),
    sourceUrl: lead.emailSource,
  };
}

export function hasVerifiedEmail(lead: Lead): boolean {
  return Boolean(lead.email && lead.email.trim() && lead.emailStatus === 'verified');
}

export function formUrlOf(lead: Lead): string | undefined {
  return lead.contactForm?.url ?? lead.enrichment?.contactFormUrl;
}

export function socialUrlOf(lead: Lead): string | undefined {
  return lead.socialPage?.url ?? lead.enrichment?.socialUrl;
}

// Channels that are ready to use for this lead, best first. Call beats email,
// email beats a form, a form beats social. The reason says why.
export function rankChannels(lead: Lead): ChannelOption[] {
  const options: ChannelOption[] = [];
  if (lead.phone && lead.phone.trim()) {
    options.push({ channel: 'call', label: 'Call', value: lead.phone, reason: 'Phone number on file.', score: 100 });
  }
  if (hasVerifiedEmail(lead) && lead.email) {
    options.push({
      channel: 'email',
      label: 'Email',
      value: lead.email,
      reason: lead.emailReason ?? 'Verified address on the business\'s own site.',
      score: 90,
    });
  }
  const formUrl = formUrlOf(lead);
  if (formUrl) {
    options.push({ channel: 'form', label: 'Contact form', value: formUrl, reason: 'The business has its own contact form.', score: 70 });
  }
  const socialUrl = socialUrlOf(lead);
  if (socialUrl) {
    options.push({ channel: 'social', label: 'Social message', value: socialUrl, reason: 'Public Facebook or Instagram page.', score: 50 });
  }
  return options.sort((a, b) => b.score - a.score);
}

export function bestChannel(lead: Lead): ChannelOption | null {
  return rankChannels(lead)[0] ?? null;
}

// Used on cards and counts. An address that is stored but unverified is not a
// usable email channel.
export function channelLabel(lead: Lead): string {
  const best = bestChannel(lead);
  if (best) return best.label;
  if (lead.email) return 'Email unverified';
  return 'No channel yet';
}

export function emailNote(lead: Lead): string {
  if (!lead.email) return formUrlOf(lead) ? 'No email. Use the contact form or call.' : 'No email. Call instead.';
  if (lead.emailStatus === 'verified') return lead.emailReason ?? 'Verified.';
  return lead.emailReason ?? 'Unverified address kept for review only.';
}

// Short, plain form message. No subject line, no tracking, no invented facts.
export function buildFormMessage(lead: Lead, offer: OfferDecision): string {
  const currency = currencyForLead(lead);
  const price = offer.priceLabel;
  const observation =
    lead.website.status === 'none'
      ? `I could not find a website for ${lead.business}.`
      : lead.website.status === 'broken'
        ? `The website link I found for ${lead.business} does not load.`
        : lead.website.status === 'not_mobile'
          ? `Your website does not fit a phone screen.`
          : lead.website.status === 'outdated'
            ? `Your website looks out of date next to other local sites.`
            : `I found ${lead.business} while looking at ${lead.category.toLowerCase()} businesses in ${lead.neighborhood}.`;
  const lines = [
    `Hello,`,
    ``,
    observation,
    `I make a simple ${offer.label.toLowerCase()} for local businesses. The price is ${price} ${offer.priceNote} (${currency}), and the first preview is free.`,
    `Could I send you a one-page preview for ${lead.business}? You can say no after you see it.`,
    ``,
    `${rulesConfig.sender.signatureName ?? 'Corbin Sullivan'}`,
    `${rulesConfig.sender.signatureBusiness ?? 'Local Reach Workshop'}`,
    `${rulesConfig.sender.signatureEmail ?? 'thatscorb98@gmail.com'}`,
  ];
  return lines.join('\n');
}

export function channelCounts(leads: Lead[]): Record<Channel | 'none', number> {
  const counts: Record<Channel | 'none', number> = { call: 0, email: 0, form: 0, social: 0, none: 0 };
  for (const lead of leads) {
    const best = bestChannel(lead);
    if (!best) counts.none += 1;
    else counts[best.channel] += 1;
  }
  return counts;
}
