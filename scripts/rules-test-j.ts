// 33. A lead must not contradict itself. The source address is the truth for
// the state, and the phone is kept only when its area code belongs to that
// state. One test for each way a record can be wrong.
import assert from 'node:assert/strict';
import { pass } from './lib/testKit';
import { areaCode, judgePlace, stateCode, stateForArea } from '../src/lib/place';

// The area code list lives in config/geo.json, not in this file.
assert.equal(stateForArea('216'), 'OH');
assert.equal(stateForArea('303'), 'CO');
assert.equal(stateForArea('999'), '');
assert.equal(areaCode('+1 (216) 555-0100'), '216');
assert.equal(stateCode('Ohio'), 'OH');
assert.equal(stateCode('Colorado'), 'CO');
assert.equal(stateCode('oh'), 'OH');

// 1. Address in Ohio, phone from Colorado, a site is left: the phone goes, the
// lead stays.
const phoneOnlyWrong = judgePlace({
  state: 'OH',
  city: 'Cleveland',
  phone: '+1-303-986-5468',
  addressState: 'Ohio',
  addressCity: 'Cleveland',
  hasSite: true,
});
assert.equal(phoneOnlyWrong.action, 'clear-phone');
assert.equal(phoneOnlyWrong.phone, undefined);
assert.equal(phoneOnlyWrong.state, 'OH');

// 2. Same, with nothing else to reach the business: the lead goes.
const nothingLeft = judgePlace({
  state: 'OH',
  city: 'Cleveland',
  phone: '+1-303-986-5468',
  addressState: 'Ohio',
  addressCity: 'Cleveland',
  hasSite: false,
});
assert.equal(nothingLeft.action, 'drop');

// 3. Address in Colorado with the same city name: the state is corrected.
const mislabeled = judgePlace({
  state: 'OH',
  city: 'Lakewood',
  phone: '+1-303-986-5468',
  addressState: 'Colorado',
  addressCity: 'Lakewood',
  hasSite: true,
});
assert.equal(mislabeled.action, 'correct');
assert.equal(mislabeled.state, 'CO');
assert.equal(mislabeled.phone, '+1-303-986-5468');

// 4. Address city does not match the record: the lead goes.
const wrongCity = judgePlace({
  state: 'OH',
  city: 'Mentor',
  phone: '+1-303-986-5468',
  addressState: 'Colorado',
  addressCity: 'Lakewood',
  hasSite: true,
});
assert.equal(wrongCity.action, 'drop');

// 5. A record that agrees with itself is kept as it is.
const good = judgePlace({
  state: 'OH',
  city: 'Cleveland',
  phone: '+1-216-555-0100',
  addressState: 'OH',
  addressCity: 'Cleveland',
  hasSite: false,
});
assert.equal(good.action, 'keep');
assert.equal(good.phone, '+1-216-555-0100');

// 6. No state on the source address proves nothing.
const noState = judgePlace({
  state: 'OH',
  city: 'Cleveland',
  phone: '+1-216-555-0100',
  addressState: '',
  addressCity: 'Cleveland',
  hasSite: true,
});
assert.equal(noState.action, 'drop');

// 7. A phone from another state is cleared even when the record is corrected.
const corrected = judgePlace({
  state: 'OH',
  city: 'Lakewood',
  phone: '+1-216-555-0100',
  addressState: 'Colorado',
  addressCity: 'Lakewood',
  hasSite: true,
});
assert.equal(corrected.action, 'correct');
assert.equal(corrected.state, 'CO');
assert.equal(corrected.phone, undefined);

// 8. An area code not on the list matches no state, so the phone is not kept.
const unknownArea = judgePlace({
  state: 'OH',
  city: 'Cleveland',
  phone: '+1-999-555-0100',
  addressState: 'OH',
  addressCity: 'Cleveland',
  hasSite: true,
});
assert.equal(unknownArea.action, 'clear-phone');
assert.equal(unknownArea.phone, undefined);

pass('place check: address state is truth, phone matches state, contradicting records go');
