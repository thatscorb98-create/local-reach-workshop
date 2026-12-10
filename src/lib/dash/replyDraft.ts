// The answer Corbin sends to a reply. Every rule comes from config/dashboard.json:
// first person, short, one next step, no emoji, no exclamation marks, no lists,
// no em dashes, under the word limit, no talk of tools, then the signature and
// the opt-out line. `draftIssues` proves it for the tests and for the page.
import { dashConfig, type ReplyRules } from './config';

export interface ReplyInput {
  business: string;
  text: string;
  offer: { label: string; priceNote: string };
  priceLabel: string;
  asksPrice: boolean;
  asksCall: boolean;
}

export function draftAnswer(input: ReplyInput, rules: ReplyRules = dashConfig.reply): string {
  const fill = (line: string): string =>
    line
      .replaceAll('{{business}}', input.business)
      .replaceAll('{{offer}}', input.offer.label)
      .replaceAll('{{price}}', input.priceLabel)
      .replaceAll('{{priceNote}}', input.offer.priceNote);

  const next = input.asksCall || input.asksPrice ? rules.callLine : rules.previewLine;
  const lines = [rules.greeting, '', fill(rules.thanks)];
  if (input.asksPrice) lines.push(fill(rules.priceLine));
  lines.push(next);
  lines.push('');
  lines.push(...rules.signature);
  lines.push('');
  lines.push(rules.optOut);
  return lines.join('\n');
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// Every reason the draft breaks a rule. An empty list means it may be sent.
export function draftIssues(text: string, rules: ReplyRules = dashConfig.reply): string[] {
  const issues: string[] = [];
  if (!text.trim()) return ['empty'];
  if (wordCount(text) >= rules.maxWords) issues.push(`longer than ${rules.maxWords} words`);
  if (/[!]/.test(text)) issues.push('exclamation mark');
  if (/[—–]/.test(text)) issues.push('dash used as punctuation');
  if (/(^|\n)\s*(?:[-*•]|\d+[.)])\s/.test(text)) issues.push('list');
  if (/\p{Extended_Pictographic}/u.test(text)) issues.push('emoji');
  if (/\b(?:as an ai|i am an ai|ai model|chatbot|automated)\b/i.test(text)) issues.push('mentions the tool');
  if (/\bas an? (?:ai|assistant)\b/i.test(text)) issues.push('mentions the tool');
  if (!text.includes(rules.signature[0])) issues.push('missing signature');
  if (!text.includes(rules.signature[1])) issues.push('missing email');
  if (!text.includes(rules.signature[2])) issues.push('missing address');
  if (!text.trimEnd().endsWith(rules.optOut)) issues.push('missing opt-out line');
  for (const word of rules.banned) {
    const needle = word.toLowerCase().trim();
    if (!needle) continue;
    if (!/[a-z0-9]/i.test(needle)) continue; // punctuation is checked above
    // Whole words only, so "gmail" does not trip the check for "ai".
    const pattern = new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (pattern.test(text)) issues.push(`holds "${word}"`);
  }
  return issues;
}
