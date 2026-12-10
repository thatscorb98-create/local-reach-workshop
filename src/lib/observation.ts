// Factual observations, built only from facts already saved by the finder and
// the enricher. Nothing here is invented: a line is offered only when the data
// behind it is on the record.
//
// Stage 11 turns the single observation into a menu, strongest first, so two
// emails to the same trade group in the same week can say different true things.
// Stage 13: a failed check is unknown, never a fault.
import type { Lead, PageFetch } from './types';
import { noEmailHook } from './channels';

export type ObservationId =
  | 'no-website'
  | 'no-email'
  | 'not-https'
  | 'old-copyright'
  | 'no-mobile'
  | 'no-form'
  | 'phone-only-booking'
  | 'facebook-only'
  | 'no-hours'
  | 'page-failed'
  | 'unanswered-reviews'
  | 'no-reviews'
  | 'no-photos';

export interface Observation {
  id: ObservationId;
  label: string;
  text: string;
}

const PAGE_NAME: Record<PageFetch['kind'], string> = {
  site: 'homepage',
  contact: 'contact page',
  about: 'about page',
  listing: 'listing page',
};

// Only a check that completed and proved the fault may count. A 403, a 429, a
// 5xx, a timeout, a TLS error or a blocked request means unknown, not broken.
export function provenSiteFault(lead: Lead): PageFetch | null {
  const pages = lead.pages?.length ? lead.pages : lead.enrichment?.pages ?? [];
  return pages.find((p) => p.kind === 'site' && (p.status === 404 || p.status === 410)) ?? null;
}

export function siteBrokenKnown(lead: Lead): boolean {
  return Boolean(provenSiteFault(lead));
}

function failedPage(lead: Lead): PageFetch | null {
  const pages = lead.pages?.length ? lead.pages : lead.enrichment?.pages ?? [];
  const failed = pages.filter((p) => !p.ok && (p.status === 404 || p.status === 410));
  if (!failed.length) return null;
  const rank = (p: PageFetch) => (p.kind === 'contact' ? 0 : p.kind === 'site' ? 1 : 2);
  return failed.sort((a, b) => rank(a) - rank(b))[0];
}

export const CHECKS_RUN = [
  'no website found',
  'a site that loads',
  'an email address on the site',
  'https',
  'the copyright year',
  'the mobile viewport',
  'a contact form',
  'opening hours',
  'a Facebook-only page',
  'every saved page status',
  'Google reviews',
  'Google photos',
  'unanswered Google reviews',
];

// Every observation this lead can prove, strongest first. The order is fixed, so
// the same lead always offers the same list and the choice stays repeatable.
export function observationMenu(lead: Lead, manyUnanswered = 3): Observation[] {
  const out: Observation[] = [];
  const enrichment = lead.enrichment;

  if (lead.website.status === 'none') {
    out.push({ id: 'no-website', label: 'No website found', text: `I could not find a website for ${lead.business} when I looked.` });
  }

  if (enrichment?.contactForm === false && (lead.phone || enrichment.phonesFound?.length)) {
    out.push({
      id: 'no-form',
      label: 'No contact form',
      text: `Your site lists a phone number but has no contact form, so people can only call you.`,
    });
  }

  if (enrichment && enrichment.contactForm === false && lead.phone && !lead.email) {
    out.push({
      id: 'phone-only-booking',
      label: 'Booking only by phone',
      text: `There is no form on your site, so every booking has to come through a phone call.`,
    });
  }

  const hook = noEmailHook(lead);
  if (hook) out.push({ id: 'no-email', label: 'No email on the site', text: hook });

  if (enrichment?.https === false) {
    out.push({ id: 'not-https', label: 'Site not on https', text: `Your site is served over http, not https, so browsers mark it as not secure.` });
  }

  if (enrichment?.oldCopyright && typeof enrichment.copyrightYear === 'number') {
    out.push({
      id: 'old-copyright',
      label: `Old copyright (${enrichment.copyrightYear})`,
      text: `The copyright line at the bottom of your site still says ${enrichment.copyrightYear}.`,
    });
  }

  if (enrichment?.mobileViewport === false) {
    out.push({ id: 'no-mobile', label: 'No mobile viewport', text: `Your site has no mobile viewport, so it is hard to read on a phone.` });
  }

  if (enrichment && lead.hoursListed !== true) {
    out.push({ id: 'no-hours', label: 'No opening hours', text: `Your site does not list your opening hours.` });
  }

  const siteUrl = String(lead.website.url ?? '');
  const socialOnly =
    (/facebook\.com|instagram\.com/i.test(siteUrl) && !lead.contactForm) ||
    (!siteUrl && lead.social.known && lead.social.platforms.length > 0);
  if (socialOnly) {
    out.push({
      id: 'facebook-only',
      label: 'Social page only',
      text: `The only page I found for ${lead.business} is a social page, not a website of your own.`,
    });
  }

  if (lead.website.status === 'broken' && siteBrokenKnown(lead)) {
    out.push({ id: 'page-failed', label: 'Site does not load', text: `The website link I found for ${lead.business} does not load.` });
  }

  const page = failedPage(lead);
  if (page) {
    const name = PAGE_NAME[page.kind];
    out.push({
      id: 'page-failed',
      label: page.status ? `Page failed (${page.status})` : 'Page did not load',
      text: page.status
        ? `The ${name} on your site returned ${page.status}, so visitors see an error there.`
        : `The ${name} on your site did not load when I checked it.`,
    });
  }

  if (typeof lead.google.reviews === 'number' && lead.google.reviews === 0) {
    out.push({ id: 'no-reviews', label: 'No Google reviews', text: `Your Google listing has no reviews yet.` });
  }

  if (typeof lead.google.photos === 'number' && lead.google.photos === 0) {
    out.push({ id: 'no-photos', label: 'No Google photos', text: `Your Google listing has no photos on it.` });
  }

  if (typeof lead.google.unansweredReviews === 'number' && lead.google.unansweredReviews >= manyUnanswered) {
    out.push({
      id: 'unanswered-reviews',
      label: `Unanswered reviews (${lead.google.unansweredReviews})`,
      text: `You have ${lead.google.unansweredReviews} Google reviews with no reply from you.`,
    });
  }

  return out;
}

// The strongest proven observation, or null. Kept for every existing caller.
export function observationDetail(lead: Lead, manyUnanswered = 3): Observation | null {
  return observationMenu(lead, manyUnanswered)[0] ?? null;
}

export function observationFor(lead: Lead, manyUnanswered = 3): string | null {
  return observationDetail(lead, manyUnanswered)?.text ?? null;
}

// The hold reason names every check that ran and found nothing.
export function holdReason(lead: Lead, manyUnanswered = 3): string {
  void manyUnanswered;
  return `No factual observation found. Checked: ${CHECKS_RUN.join(', ')}. All were clean or unknown, so no email is written.`;
}
