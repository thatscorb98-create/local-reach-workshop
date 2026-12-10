// The shop sells in the United States only. One place decides what a US market
// and a US lead are, so the finder, the tests and the copy cannot drift apart.
export const HOME_MARKET = 'US';
export const HOME_COUNTRY = 'United States';
export const HOME_CURRENCY = 'USD';

export function isUsMarket(code?: string): boolean {
  return String(code ?? '').trim().toUpperCase() === HOME_MARKET;
}

export function isUsLead(lead: { countryCode?: string; country?: string }): boolean {
  if (lead.countryCode) return isUsMarket(lead.countryCode);
  return String(lead.country ?? '').trim().toLowerCase() === HOME_COUNTRY.toLowerCase();
}
