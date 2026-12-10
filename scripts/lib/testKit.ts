import type { Lead } from '../../src/lib/types';

// Shared state for the rule tests. The groups live in scripts/rules-test-a,
// -b and -c so no single file has to carry every assertion.
export const passes: string[] = [];
export function pass(name: string): void {
  passes.push(name);
}

export const day = 86_400_000;
export const now = new Date('2026-12-10T15:00:00Z');

export function lead(patch: Partial<Lead> = {}): Lead {
  return {
    id: 'test-lead',
    business: 'Boro Bakery',
    category: 'Bakeries',
    neighborhood: 'Cleveland',
    country: 'United States',
    countryCode: 'US',
    currency: 'USD',
    email: 'owner@borobakery.com',
    emailStatus: 'verified',
    emailReason: 'Email domain matches the business website.',
    emailSource: 'https://borobakery.com/contact',
    phone: '(216) 555-0123',
    hoursListed: true,
    website: { status: 'none', url: 'https://borobakery.com' },
    google: { reviews: 12, rating: 3.6, photos: 2, verified: false, unansweredReviews: 8, categoryMedianReviews: 40 },
    social: { platforms: [], lastPostDays: null, known: true },
    branding: { logo: false, photos: 2 },
    sources: [{ url: 'https://borobakery.com', seenAt: now.toISOString() }],
    fetchedAt: now.toISOString(),
    source: 'search',
    status: 'new',
    followUps: 0,
    ...patch,
  };
}
