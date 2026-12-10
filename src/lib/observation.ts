// One factual observation per lead, built only from facts already saved by the
// finder and the enricher. Order of preference:
//   1. no website found (nothing to read)
//   2. no email on the site (the stage 5 hook)
//   3. site not on https
//   4. old copyright year, with the year
//   5. no mobile viewport
//   6. contact form missing where the site lists a phone number
//   7. a page that failed to load, with its status
//   8. unanswered Google reviews, when known
// If none of these exist the lead is held, and the hold names every check that
// ran. An observation is never invented.
import type { Lead, PageFetch } from './types';
import { noEmailHook } from './channels';

export type ObservationId =
  | 'no-website'
  | 'no-email'
  | 'not-https'
  | 'old-copyright'
  | 'no-mobile'
  | 'no-form'
  | 'page-failed'
  | 'unanswered-reviews';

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

function failedPage(lead: Lead): PageFetch | null {
  const pages = lead.pages?.length ? lead.pages : lead.enrichment?.pages ?? [];
  const failed = pages.filter((p) => !p.ok);
  if (!failed.length) return null;
  // The contact page matters most for outreach, then the homepage.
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
  'every saved page status',
  'unanswered Google reviews',
];

export function observationDetail(lead: Lead, manyUnanswered = 3): Observation | null {
  if (lead.website.status === 'none') {
    return {
      id: 'no-website',
      label: 'No website found',
      text: `I could not find a website for ${lead.business} when I looked.`,
    };
  }

  const hook = noEmailHook(lead);
  if (hook) return { id: 'no-email', label: 'No email on the site', text: hook };

  const enrichment = lead.enrichment;

  if (enrichment?.https === false) {
    return {
      id: 'not-https',
      label: 'Site not on https',
      text: `Your site is served over http, not https, so browsers mark it as not secure.`,
    };
  }

  if (enrichment?.oldCopyright && typeof enrichment.copyrightYear === 'number') {
    return {
      id: 'old-copyright',
      label: `Old copyright (${enrichment.copyrightYear})`,
      text: `The copyright line at the bottom of your site still says ${enrichment.copyrightYear}.`,
    };
  }

  if (enrichment?.mobileViewport === false) {
    return {
      id: 'no-mobile',
      label: 'No mobile viewport',
      text: `Your site has no mobile viewport, so it is hard to read on a phone.`,
    };
  }

  if (enrichment?.contactForm === false && (lead.phone || enrichment.phonesFound?.length)) {
    return {
      id: 'no-form',
      label: 'No contact form',
      text: `Your site lists a phone number but has no contact form, so people can only call you.`,
    };
  }

  if (lead.website.status === 'broken') {
    return {
      id: 'page-failed',
      label: 'Site does not load',
      text: `The website link I found for ${lead.business} does not load.`,
    };
  }

  const page = failedPage(lead);
  if (page) {
    const name = PAGE_NAME[page.kind];
    return {
      id: 'page-failed',
      label: page.status ? `Page failed (${page.status})` : 'Page did not load',
      text: page.status
        ? `The ${name} on your site returned ${page.status}, so visitors see an error there.`
        : `The ${name} on your site did not load when I checked it.`,
    };
  }

  if (typeof lead.google.unansweredReviews === 'number' && lead.google.unansweredReviews >= manyUnanswered) {
    return {
      id: 'unanswered-reviews',
      label: `Unanswered reviews (${lead.google.unansweredReviews})`,
      text: `You have ${lead.google.unansweredReviews} Google reviews with no reply from you.`,
    };
  }

  return null;
}

export function observationFor(lead: Lead, manyUnanswered = 3): string | null {
  return observationDetail(lead, manyUnanswered)?.text ?? null;
}

// The hold reason names every check that ran and found nothing.
export function holdReason(lead: Lead, manyUnanswered = 3): string {
  void manyUnanswered;
  return `No factual observation found. Checked: ${CHECKS_RUN.join(', ')}. All were clean or unknown, so no email is written.`;
}
