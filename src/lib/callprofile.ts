import { priceLabelFor, currencyForLead } from './rules';
import { genericInbox, rankOffers, scoreLead } from './scoring';
import type { Lead } from './types';

export interface CallScript {
  opening: string;
  questions: string[];
  priceLine: string;
  objections: { q: string; a: string }[];
  close: string;
}

const QUESTIONS: Record<string, string[]> = {
  website: [
    'Where do customers find your hours and prices today?',
    'How do people order or book — phone, walk in, or online?',
    'If you had a page, what should it do first: get calls, show the menu, or take bookings?',
  ],
  reviews: [
    'Who answers your Google reviews now?',
    'When did you last look at them?',
    'Is there a review you would like to answer better?',
  ],
  social: [
    'Who posts for you at the moment?',
    'What do you want more of — walk-ins, orders, or bookings?',
    'Do you have photos of the work we could use?',
  ],
  design: [
    'Where does your sign or menu look weakest next to other shops?',
    'Do you have a logo file you like?',
    'What should the business feel like: friendly, premium, old-school, fast?',
  ],
};

export function profileScript(lead: Lead): CallScript {
  const result = scoreLead(lead);
  const offer = result.bestOffer;
  const currency = currencyForLead(lead);
  const price = priceLabelFor(offer.id, currency);
  const g = lead.google;
  const reviewBit =
    typeof g.rating === 'number' && typeof g.reviews === 'number'
      ? `Your listing shows ${g.rating.toFixed(1)} stars from ${g.reviews} reviews.`
      : 'I found your listing but the rating was not visible.';
  const siteBit =
    lead.website.status === 'none'
      ? 'I could not find a website for you.'
      : lead.website.status === 'broken'
        ? 'The website link on your listing does not load.'
        : lead.website.status === 'not_mobile'
          ? 'Your site does not fit a phone screen.'
          : lead.website.status === 'outdated'
            ? 'Your site looks older than the other local sites.'
            : 'Your website looks fine.';

  const objections: { q: string; a: string }[] = [
    {
      q: 'It is too expensive.',
      a: `The preview is free, so you see the work before you pay. The ${offer.label.toLowerCase()} price is ${price} ${offer.priceNote}. ${offer.id === 'social' ? 'You can stop after any month.' : 'It is one payment, not a subscription.'}`,
    },
    {
      q: 'I already have a website / Facebook page.',
      a: `${siteBit} A Facebook page helps people who already know you. A page of your own helps the people who search your name and find nothing. The preview shows the difference before you decide.`,
    },
    {
      q: 'I do not have time for this.',
      a: 'The preview takes me about a day. You only need to look at it and say yes or no. We can do the whole thing by email if a call is hard.',
    },
    {
      q: 'Send me an email instead.',
      a: lead.emailStatus === 'verified' && lead.email ? `You already have my email at ${lead.email}. I will send the preview there and follow up once in four days.` : 'I do not have a verified email for you yet. Give me the best address and I will send the preview today.',
    },
  ];

  return {
    opening: `Hi, this is Corbin from Local Reach Workshop. I am calling about ${lead.business} in ${lead.neighborhood}. ${siteBit} ${reviewBit} Is now a good time for two minutes?`,
    questions: QUESTIONS[offer.id] ?? QUESTIONS.website,
    priceLine: `The ${offer.label.toLowerCase()} work is ${price} ${offer.priceNote}. The preview is free and there is no commitment.`,
    objections: objections.slice(0, 2),
    close: `Can I put a free preview together for ${lead.business} and send it today? If you do not like it, you owe nothing.`,
  };
}

export interface Background {
  category: string;
  area: string;
  sells: string;
  reviews?: number;
  rating?: number;
  openedAt?: string;
  competitors: { id: string; business: string; score: number }[];
  oddities: string[];
}

export function leadBackground(lead: Lead, all: Lead[]): Background {
  const competitors = all
    .filter(
      (l) =>
        l.id !== lead.id &&
        l.category === lead.category &&
        (l.countryCode ?? '') === (lead.countryCode ?? '') &&
        l.neighborhood === lead.neighborhood,
    )
    .map((l) => ({ id: l.id, business: l.business, score: scoreLead(l).score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const oddities: string[] = [];
  if (lead.hoursListed !== true) oddities.push('No opening hours in the source.');
  if (lead.emailStatus === 'verified' && lead.email && genericInbox(lead.email)) oddities.push('Only a generic inbox, so expect a slow reply.');
  if (lead.emailStatus !== 'verified') oddities.push('No verified email on the site, so call or use the form.');
  if (typeof lead.google.photos === 'number' && lead.google.photos < 8) oddities.push(`Only ${lead.google.photos} photos on the listing.`);
  if (lead.website.status === 'none') oddities.push('No website at all.');
  if (lead.website.status === 'not_mobile') oddities.push('Website has no mobile viewport.');
  if (lead.enrichment?.oldCopyright) oddities.push(`Website copyright is ${lead.enrichment.copyrightYear}, so it is not maintained.`);
  if (!lead.social.known) oddities.push('No social profiles in the source.');
  return {
    category: lead.category,
    area: lead.neighborhood,
    sells: lead.category,
    reviews: lead.google.reviews,
    rating: lead.google.rating,
    openedAt: lead.openedAt,
    competitors,
    oddities,
  };
}

export function offersForProfile(lead: Lead) {
  return rankOffers(lead);
}
