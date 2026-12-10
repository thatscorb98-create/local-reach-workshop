import type { Lead, ReplyRecord } from './types';
import { emailConfig, offerDef } from './scoring';
import { currencyForLead, priceFor, priceLabelFor } from './rules';
import { monthlySentence } from './channels';

const PRICE_WORDS = /\b(price|pricing|cost|costs|how much|quote|rate|rates|fee|fees|charge|charges|budget)\b/i;
const CALL_WORDS = /\b(call|calling|phone|ring|talk|chat|speak|meeting|meet)\b/i;

// A reply asks for a price or a call when the words are there. Both flags can be
// true; the draft answers both in one short note.
export function classifyReply(text: string): { asksPrice: boolean; asksCall: boolean } {
  const clean = String(text ?? '');
  return { asksPrice: PRICE_WORDS.test(clean), asksCall: CALL_WORDS.test(clean) };
}

// Corbin's voice: short lines, no hype, no emoji, one question at most. The
// draft is for him to read and send himself. Nothing is sent automatically.
export function draftReply(lead: Lead, text: string): string {
  const offer = offerDef('website');
  const currency = currencyForLead(lead);
  const priceLabel = priceLabelFor('website', currency);
  const price = priceFor('website', currency);
  const decision = {
    id: offer.id,
    label: offer.label,
    price,
    priceLabel,
    priceNote: offer.priceNote,
    reason: '',
    currency,
    floor: Math.round(price * 0.7),
  };
  const { asksPrice, asksCall } = classifyReply(text);
  const cfg = emailConfig;
  const lines = ['Hi,', '', cfg.reply.thanks.replaceAll('{{business}}', lead.business)];

  if (asksPrice) {
    lines.push(cfg.reply.priceLine.replaceAll('{{offer}}', offer.label).replaceAll('{{price}}', priceLabel).replaceAll('{{priceNote}}', offer.priceNote));
    lines.push(monthlySentence(decision, lead));
  }
  lines.push(asksCall ? cfg.reply.callLine : cfg.reply.previewLine);
  lines.push('');
  lines.push(cfg.reply.signOff);
  lines.push(cfg.sender.business);
  lines.push(cfg.sender.email);
  if (cfg.sender.address) lines.push(cfg.sender.address);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function recordReply(
  lead: Lead,
  msg: { from: string; subject: string; text: string; at: string },
): ReplyRecord {
  const { asksPrice, asksCall } = classifyReply(msg.text);
  return {
    at: msg.at,
    from: msg.from,
    subject: msg.subject,
    text: msg.text,
    asksPrice,
    asksCall,
    draft: draftReply(lead, msg.text),
  };
}

export function replyFlags(reply: ReplyRecord): string {
  const flags: string[] = [];
  if (reply.asksPrice) flags.push('asked for a price');
  if (reply.asksCall) flags.push('asked for a call');
  return flags.length ? flags.join(', ') : 'no price or call ask';
}
