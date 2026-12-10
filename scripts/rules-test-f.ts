// 29. The form channel: the kill switch, the daily cap, the 3 minute gap, one
// message per business ever, no retry on the same day after a failure, and a
// success signal that a plain 200 cannot fake.
import assert from 'node:assert/strict';
import { pass } from './lib/testKit';
import {
  capReached,
  fillForm,
  findForm,
  formConfig,
  formHold,
  gapOk,
  humanCheck,
  successSignal,
  type FormAttempt,
} from '../src/lib/forms';

const lead = (over: Record<string, unknown> = {}) => ({
  id: 'form-1',
  business: 'Lakewood Smiles Dentistry',
  category: 'Dentists',
  neighborhood: 'Lakewood, OH',
  country: 'United States',
  countryCode: 'US',
  currency: 'USD',
  phone: '(216) 521-3510',
  website: { status: 'live', url: 'https://example.test' },
  contactForm: true,
  contactFormUrl: 'https://example.test/contact',
  google: {},
  social: { platforms: [], lastPostDays: null, known: false },
  branding: {},
  sources: [{ url: 'https://example.test', seenAt: '2026-12-09T00:00:00.000Z' }],
  fetchedAt: '2026-12-09T00:00:00.000Z',
  source: 'search',
  status: 'new',
  followUps: 0,
  notes: [],
  builds: [],
  ...over,
});

const attempt = (over: Partial<FormAttempt> = {}): FormAttempt => ({
  leadId: 'form-1',
  business: 'Lakewood Smiles Dentistry',
  at: '2026-12-10T08:00:00.000Z',
  url: 'https://example.test/contact',
  action: 'https://example.test/contact',
  pageStatus: 200,
  result: 'sent',
  note: '',
  ...over,
});

const today = '2026-12-10';
const now = new Date('2026-12-10T12:00:00.000Z');

// The kill switch stops everything, with no other change.
assert.equal(formConfig.enabled, true);
assert.equal(formHold(lead() as never, [], today, now), null);
const off = { ...formConfig, enabled: false };
assert.match(String(formHold(lead() as never, [], today, now, off)), /Kill switch/);

// At most 5 a day.
const five = [8, 9, 10, 11, 11.5].map((h) => attempt({ at: `2026-12-10T${String(Math.floor(h)).padStart(2, '0')}:30:00.000Z`, leadId: `x-${h}`, business: `Shop ${h}` }));
assert.equal(capReached(five, today), true);
assert.match(String(formHold(lead() as never, five, today, now)), /cap/);
assert.equal(capReached(five.slice(0, 4), today), false);

// Three minutes between two sends.
assert.equal(gapOk([attempt({ at: '2026-12-10T11:58:00.000Z' })], now), false);
assert.equal(gapOk([attempt({ at: '2026-12-10T11:57:00.000Z' })], now), true);
assert.equal(gapOk([], now), true);
assert.match(String(formHold(lead() as never, [attempt({ at: '2026-12-10T11:58:00.000Z', leadId: 'other-shop', business: 'Other Shop' })], today, now)), /3 minutes/);

// One message per business, ever.
assert.match(String(formHold(lead() as never, [attempt({ at: '2026-12-05T10:00:00.000Z', leadId: 'old-copy', business: 'Lakewood Smiles Dentistry' })], today, now)), /already got a form message/);
assert.match(String(formHold(lead() as never, [attempt({ leadId: 'form-1', business: 'Other Shop', result: 'no-form' })], today, now)), /Tried today/);

// A failed check is marked for the day, not for ever.
assert.match(String(formHold(lead() as never, [attempt({ at: '2026-12-10T07:00:00.000Z', result: 'no-form' })], today, now)), /not retried today/);
assert.equal(formHold(lead() as never, [attempt({ at: '2026-12-09T07:00:00.000Z', result: 'no-form' })], today, now), null);

// Only a success page counts. A plain 200 with no signal is unknown.
assert.equal(successSignal('https://example.test/thanks', '<p>ok</p>', 200), true);
assert.equal(successSignal('https://example.test/contact', '<p>Thank you, we have received your message.</p>', 200), true);
assert.equal(successSignal('https://example.test/contact', '<p>Send us a note.</p>', 200), false);
assert.equal(successSignal('https://example.test/contact-us/', '<p>Thanks for visiting.</p>', 200, '<p>Thanks for visiting.</p>'), false);
assert.equal(successSignal('https://example.test/thanks', '<p>ok</p>', 500), false);

// The form is found and filled the way a person would fill it.
const html = '<form action="/contact" method="post"><input name="your-name" placeholder="Your name"><input type="email" name="email"><textarea name="message"></textarea><input type="hidden" name="ref" value="9"></form>';
const form = findForm(html);
assert.ok(form);
const values = fillForm(form, { name: 'Corbin Sullivan', email: 'thatscorb98@gmail.com', message: 'Hello', subject: 'A cleaner look', phone: '' });
assert.equal(values['your-name'], 'Corbin Sullivan');
assert.equal(values['email'], 'thatscorb98@gmail.com');
assert.equal(values['message'], 'Hello');
assert.equal(values['ref'], '9');
assert.equal(findForm('<form action="/x"><input name="email"></form>'), null);
assert.equal(formConfig.maxWords, 150);

assert.match(String(humanCheck(findForm('<form action="/c"><input name="email"><textarea name="message"></textarea><input name="wpforms[recaptcha]"></form>'))), /recaptcha/);
assert.equal(humanCheck(findForm('<form action="/c"><input name="email"><textarea name="message"></textarea></form>')), null);

pass('form channel: kill switch, 5 a day, 3 minute gap, one per business, no same day retry, proven success only, captcha skipped, fields filled');
