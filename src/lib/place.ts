// A lead must not contradict itself. The source address is the truth: its state
// decides the state on the record, and the phone is kept only when its area code
// belongs to that state. The area codes live in config/geo.json, not in code.
import geoJson from '../../config/geo.json';

export interface GeoConfig {
  areaCodes: Record<string, string[]>;
  stateNames: Record<string, string>;
  ambiguousCities: string[];
  greaterCleveland: string[];
}

export const geoConfig = geoJson as GeoConfig;

export type PlaceAction = 'keep' | 'clear-phone' | 'correct' | 'drop';

export interface PlaceInput {
  /** The state on the record, as two letters. */
  state: string;
  /** The city on the record. */
  city: string;
  phone?: string;
  /** The state of the source address, as two letters or a full name. Empty when unknown. */
  addressState?: string;
  addressCity?: string;
  /** Something other than the phone that still reaches the business. */
  hasSite: boolean;
  hasForm?: boolean;
}

export interface PlaceVerdict {
  action: PlaceAction;
  state: string;
  city: string;
  phone?: string;
  reason: string;
}

export function stateCode(raw: string | undefined): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (/^[A-Za-z]{2}$/.test(text)) return text.toUpperCase();
  const named = geoConfig.stateNames[text] ?? geoConfig.stateNames[text.replace(/\b\w/g, (c) => c.toUpperCase())];
  return named ?? '';
}

export function areaCode(phone: string | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '').replace(/^1/, '');
  return digits.length >= 10 ? digits.slice(0, 3) : '';
}

// The state an area code belongs to. Empty when the code is not on the list.
export function stateForArea(code: string): string {
  for (const [state, codes] of Object.entries(geoConfig.areaCodes)) {
    if (codes.includes(code)) return state;
  }
  return '';
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

// A toll-free number belongs to no state, so it never contradicts one.
const TOLL_FREE = new Set(['800', '833', '844', '855', '866', '877', '888']);
export function isTollFree(phone: string | undefined): boolean {
  return TOLL_FREE.has(areaCode(phone));
}

// A number nobody can dial: too short, or the 555 fake exchange.
export function looksPlaceholder(phone: string | undefined): boolean {
  const digits = String(phone ?? '').replace(/\D/g, '').replace(/^1/, '');
  if (digits.length < 10) return true;
  const exchange = digits.slice(3, 6);
  return exchange === '555';
}

// A town in the Cleveland area, where the desk works first.
export function isGreaterCleveland(city: string): boolean {
  const needle = String(city ?? '').trim().toLowerCase();
  return Boolean(needle) && geoConfig.greaterCleveland.some((c) => c.toLowerCase() === needle);
}

// A city name that exists in more than one state. The name alone never decides.
export function isAmbiguousCity(city: string): boolean {
  const needle = String(city ?? '').trim().toLowerCase();
  return Boolean(needle) && geoConfig.ambiguousCities.some((c) => c.toLowerCase() === needle);
}

// The state a city record is allowed to enter. For an ambiguous name the source
// address state decides, and it must be the state we asked for. For any other
// name the address state still wins when it is present.
export function cityState(city: string, addressState: string | undefined, askedState: string): string {
  const fromAddress = stateCode(addressState);
  if (isAmbiguousCity(city)) return fromAddress && fromAddress === stateCode(askedState) ? fromAddress : '';
  return fromAddress;
}

// Judge one record against the address it came from. The order matters: an
// address that does not prove the state cannot keep the lead, and a phone that
// does not match the address never stays.
export function judgePlace(input: PlaceInput): PlaceVerdict {
  const filed = stateCode(input.state);
  const addressState = stateCode(input.addressState);
  const hasSite = Boolean(input.hasSite || input.hasForm);
  const phoneState = input.phone ? stateForArea(areaCode(input.phone)) : '';
  const tollFree = isTollFree(input.phone);

  // No address state: nothing proves the record, so it is not kept.
  if (!filed || !addressState) {
    return { action: 'drop', state: filed, city: input.city, reason: 'The source address does not name a state, so the record cannot be placed.' };
  }

  if (!same(input.city, input.addressCity ?? input.city)) {
    return { action: 'drop', state: addressState, city: input.city, reason: `The source address is in ${input.addressCity}, not ${input.city}.` };
  }

  // The address is the truth for the state. A different state on the record is
  // a mislabel: correct it, then apply the phone rule for that state.
  const state = addressState;
  const correct = state !== filed;
  const clearPhone = Boolean(input.phone) && !tollFree && phoneState !== state;
  const phone = clearPhone ? undefined : input.phone;

  if (clearPhone && !hasSite) {
    return { action: 'drop', state, city: input.city, reason: 'The phone belongs to another state and there is no site or form left.' };
  }
  if (!phone && !hasSite) {
    return { action: 'drop', state, city: input.city, reason: 'Nothing usable is left: no phone, site or form.' };
  }
  if (clearPhone) {
    return {
      action: correct ? 'correct' : 'clear-phone',
      state,
      city: input.city,
      reason: `The phone area code is ${phoneState || 'unknown'}, not ${state}; the phone is cleared.`,
    };
  }
  if (correct) {
    return { action: 'correct', state, city: input.city, phone, reason: `The source address is in ${state}, so the record is filed there.` };
  }
  return { action: 'keep', state, city: input.city, phone, reason: 'The city, state and phone agree.' };
}

// The finder guard, in one line: a lead is kept only when the verdict is not
// "drop". It returns the phone to store, which can be empty.
export function finderGuard(input: PlaceInput): { keep: boolean; phone?: string; state: string; reason: string } {
  const verdict = judgePlace(input);
  return { keep: verdict.action !== 'drop', phone: verdict.phone, state: verdict.state, reason: verdict.reason };
}

// A record may enter the Ohio file only when the source address is in Ohio. A
// Colorado Lakewood is corrected to CO by judgePlace, so it is kept out here.
export function ohioRecord(input: PlaceInput): { keep: boolean; phone?: string; reason: string } {
  const verdict = judgePlace(input);
  const keep = verdict.action !== 'drop' && verdict.state === 'OH';
  return {
    keep,
    phone: keep ? verdict.phone : undefined,
    reason: keep ? verdict.reason : `${verdict.reason} Only an Ohio address may enter the Ohio file.`,
  };
}
