// 34. The same town name in two states. A query for Lakewood, Ohio also returns
// Lakewood, Colorado, so the town name never decides. The source address state
// decides, and only an Ohio address may enter the Ohio file.
import assert from 'node:assert/strict';
import { pass } from './lib/testKit';
import { cityState, isAmbiguousCity, judgePlace, ohioRecord } from '../src/lib/place';

// The names that exist in more than one state are in config/geo.json.
assert.equal(isAmbiguousCity('Lakewood'), true);
assert.equal(isAmbiguousCity('lakewood'), true);
assert.equal(isAmbiguousCity('Springfield'), true);
assert.equal(isAmbiguousCity('Columbus'), true);
assert.equal(isAmbiguousCity('Cleveland'), false);
assert.equal(isAmbiguousCity('Parma'), false);

// The state of an ambiguous name comes from the address, not from the name.
assert.equal(cityState('Lakewood', 'Colorado', 'OH'), '');
assert.equal(cityState('Lakewood', 'Ohio', 'OH'), 'OH');
assert.equal(cityState('Lakewood', '', 'OH'), '');
assert.equal(cityState('Cleveland', 'Ohio', 'OH'), 'OH');

// 1. A Colorado Lakewood record can never enter the Ohio file, even when it has
// a site and a phone.
const colorado = {
  state: 'OH',
  city: 'Lakewood',
  phone: '+1-303-986-5468',
  addressState: 'Colorado',
  addressCity: 'Lakewood',
  hasSite: true,
};
assert.equal(judgePlace(colorado).state, 'CO');
assert.equal(ohioRecord(colorado).keep, false);
assert.equal(ohioRecord(colorado).phone, undefined);

// 2. A real Ohio Lakewood record does enter, with its own phone.
const ohio = {
  state: 'OH',
  city: 'Lakewood',
  phone: '+1-216-555-0100',
  addressState: 'Ohio',
  addressCity: 'Lakewood',
  hasSite: true,
};
assert.equal(judgePlace(ohio).state, 'OH');
assert.equal(ohioRecord(ohio).keep, true);
assert.equal(ohioRecord(ohio).phone, '+1-216-555-0100');

// 3. An ambiguous name with no address state proves nothing, in either file.
const noState = { ...ohio, addressState: '' };
assert.equal(ohioRecord(noState).keep, false);

// 4. A record from another state with a different town is still kept out.
const georgia = {
  state: 'OH',
  city: 'Cleveland',
  phone: '+1-404-555-0100',
  addressState: 'Georgia',
  addressCity: 'Atlanta',
  hasSite: true,
};
assert.equal(ohioRecord(georgia).keep, false);

// 5. A toll-free number fits Ohio, because it belongs to no state.
const tollFree = { ...ohio, phone: '+1-844-927-9274' };
assert.equal(ohioRecord(tollFree).keep, true);
assert.equal(ohioRecord(tollFree).phone, '+1-844-927-9274');

pass('state guard: a Colorado Lakewood never enters the Ohio file, and a shared town name is resolved by state');
