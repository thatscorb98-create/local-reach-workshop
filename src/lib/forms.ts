import formsJson from '../../config/forms.json';
import { rulesConfig } from './rules';
import type { Lead } from './types';

export interface FormConfig {
  enabled: boolean;
  dailyCap: number;
  minGapMinutes: number;
  oncePerBusiness: boolean;
  maxWords: number;
  maxPages: number;
  timeoutMs: number;
}

export const formConfig = formsJson as FormConfig;

export interface FormField {
  name: string;
  type: string;
  value: string;
  required: boolean;
  label: string;
}

export interface ParsedForm {
  action: string;
  method: string;
  fields: FormField[];
}

export interface FormAttempt {
  leadId: string;
  business: string;
  at: string;
  url: string;
  action: string;
  pageStatus: number | null;
  result: 'sent' | 'no-form' | 'submit-failed' | 'unknown' | 'blocked' | 'held';
  note: string;
}

// The kill switch. One flag in config/forms.json stops every form send.
export function formsStopped(cfg: FormConfig = formConfig): string | null {
  return cfg.enabled ? null : 'Kill switch is on: every form send is stopped.';
}

export function sentToday(attempts: FormAttempt[], today: string): number {
  return attempts.filter((a) => a.result === 'sent' && a.at.slice(0, 10) === today).length;
}

export function capReached(attempts: FormAttempt[], today: string, cfg: FormConfig = formConfig): boolean {
  return sentToday(attempts, today) >= cfg.dailyCap;
}

export function gapOk(attempts: FormAttempt[], now: Date, cfg: FormConfig = formConfig): boolean {
  // Only a real submit starts the three minute clock. A page with no form, a
  // captcha skip or a held row made no request to the business.
  const submitted = attempts.filter((a) => a.result === 'sent' || a.result === 'unknown' || a.result === 'submit-failed');
  const last = submitted
    .map((a) => new Date(a.at).getTime())
    .filter((t) => Number.isFinite(t) && t <= now.getTime())
    .sort((a, b) => b - a)[0];
  if (!last) return true;
  return now.getTime() - last >= cfg.minGapMinutes * 60_000;
}

export function alreadySent(attempts: FormAttempt[], lead: Lead): boolean {
  return attempts.some((a) => a.leadId === lead.id && a.result === 'sent');
}

export function triedToday(attempts: FormAttempt[], lead: Lead, today: string): boolean {
  return attempts.some((a) => a.leadId === lead.id && a.at.slice(0, 10) === today);
}

// Null only when this lead may get a form submit now.
export function formHold(
  lead: Lead,
  attempts: FormAttempt[],
  today: string,
  now = new Date(),
  cfg: FormConfig = formConfig,
): string | null {
  const stop = formsStopped(cfg);
  if (stop) return stop;
  if (lead.doNotContact || lead.status === 'opted_out' || lead.status === 'replied' || lead.status === 'bounced') return 'Do not contact';
  if (alreadySent(attempts, lead)) return 'A form message was already sent to this business';
  if (cfg.oncePerBusiness && attempts.some((a) => a.business.toLowerCase() === lead.business.toLowerCase() && a.result === 'sent')) {
    return 'This business already got a form message';
  }
  if (triedToday(attempts, lead, today)) return 'Tried today: no form or no success, so it is not retried today';
  if (capReached(attempts, today, cfg)) return `Daily form cap reached (${cfg.dailyCap})`;
  if (!gapOk(attempts, now, cfg)) return `Wait ${cfg.minGapMinutes} minutes between form sends`;
  return null;
}

function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return (m?.[2] ?? m?.[3] ?? m?.[4] ?? '').trim();
}

// The first form on the page that can carry an email and a message.
export function findForm(html: string): ParsedForm | null {
  const forms = [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)];
  for (const form of forms) {
    const inner = form[2] ?? '';
    const fields: FormField[] = [];
    for (const input of inner.matchAll(/<(input|textarea|select)\b([^>]*)>/gi)) {
      const tag = input[2] ?? '';
      const name = attr(tag, 'name');
      if (!name) continue;
      const type = input[1].toLowerCase() === 'input' ? (attr(tag, 'type') || 'text').toLowerCase() : input[1].toLowerCase();
      fields.push({
        name,
        type,
        value: attr(tag, 'value'),
        required: /\brequired\b/i.test(tag),
        label: `${attr(tag, 'placeholder')} ${attr(tag, 'aria-label')}`.trim(),
      });
    }
    const hasEmail = fields.some((f) => f.type === 'email' || /mail/i.test(`${f.name} ${f.label}`));
    const hasMessage = fields.some((f) => f.type === 'textarea' || /message|comment|enquir|inquir|body|question/i.test(`${f.name} ${f.label}`));
    if (!hasEmail || !hasMessage) continue;
    // A blog comment box is not a contact form: it posts in public and it asks
    // for a name and a website next to the comment.
    const names = fields.map((f) => f.name.toLowerCase());
    const commentBox = names.includes('comment') && names.some((n) => ['author', 'url', 'website'].includes(n));
    if (commentBox && !/contact|enquir|inquir/i.test(`${attr(form[1] ?? '', 'action')} ${form[0]}`)) continue;
    return { action: attr(form[1] ?? '', 'action'), method: (attr(form[1] ?? '', 'method') || 'post').toLowerCase(), fields };
  }
  return null;
}

// A captcha or a human check cannot be answered by a script, so the form is
// skipped, not attempted.
export function humanCheck(form: ParsedForm): string | null {
  const names = form.fields.map((f) => f.name.toLowerCase());
  const hit = names.find((n) => /captcha|hcaptcha|recaptcha|g-recaptcha|human|robot|quiz|math|verification/.test(n));
  if (hit) return `human check on the form (${hit})`;
  return null;
}

export interface FormValues {
  name: string;
  email: string;
  message: string;
  subject: string;
  phone?: string;
}

// Fills the fields a person would type. Anything unknown is left as it came.
export function fillForm(form: ParsedForm, values: FormValues): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of form.fields) {
    const key = `${f.name} ${f.label}`.toLowerCase();
    if (f.type === 'hidden' || f.type === 'submit' || f.type === 'button') {
      out[f.name] = f.value;
      continue;
    }
    if (/mail/.test(key) || f.type === 'email') out[f.name] = values.email;
    else if (/subject|topic|reason|title/.test(key)) out[f.name] = values.subject;
    else if (/phone|tel|mobile/.test(key) || f.type === 'tel') out[f.name] = values.phone ?? '';
    else if (/first/.test(key)) out[f.name] = values.name.split(' ')[0] ?? values.name;
    else if (/last|surname/.test(key)) out[f.name] = values.name.split(' ').slice(1).join(' ');
    else if (/name|contact/.test(key)) out[f.name] = values.name;
    else if (/message|comment|enquir|inquir|body|question|detail/.test(key) || f.type === 'textarea') out[f.name] = values.message;
    else out[f.name] = f.value;
  }
  return out;
}

// A submit is proven only by evidence after it. The four ways, in order of
// strength: a redirect to a thank-you page, a success element that was hidden
// and is now shown, new text that says the message arrived, or nothing.
export type SubmitRule = 1 | 2 | 3 | 4;

export interface SubmitVerdict {
  proven: boolean;
  rule: SubmitRule;
  note: string;
}

const SUCCESS_TEXT = /(thank you for (your|contacting|reaching|getting)|thank you[,!. ]|thanks for (your|the) (message|note|enquiry|inquiry|email)|thanks[,!. ]|we('|)ve received your|we have received your|we received your|your message has been sent|message (was |has been )?sent|successfully submitted|your (enquiry|inquiry|request) (has been|was) (sent|received|submitted)|we('|)ll be in touch|we will get back to you|received your (message|enquiry|inquiry))/i;

function pageText(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

// The text a visitor can see. Blocks marked hidden do not count as on the page.
function visibleText(html: string): string {
  const withoutHidden = html.replace(
    /<(div|section|p|span|h[1-6]|aside|form)\b([^>]*)>[\s\S]{0,600}?<\/\1>/gi,
    (whole, _tag: string, attrs: string) =>
      /\bhidden\b|aria-hidden=["']true["']|display:\s*none|visibility:\s*hidden|\b(hide|hidden|d-none)\b/i.test(attrs) ? ' ' : whole,
  );
  return pageText(withoutHidden);
}

function samePage(a: string, b: string): boolean {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    return `${ua.origin}${ua.pathname}`.replace(/\/$/, '') === `${ub.origin}${ub.pathname}`.replace(/\/$/, '');
  } catch {
    return a === b;
  }
}

// Blocks that carry a success look and are hidden in the HTML the form sits on.
function hiddenSuccessBlocks(html: string): string[] {
  const out: string[] = [];
  const block = /<(div|section|p|span|h[1-6]|aside|form)\b([^>]*)>([\s\S]{0,600}?)<\/\1>/gi;
  for (const m of html.matchAll(block)) {
    const attrs = (m[2] ?? '').toLowerCase();
    const hidden = /\bhidden\b|aria-hidden=["']true["']|display:\s*none|visibility:\s*hidden|\b(hide|hidden|d-none)\b/.test(attrs);
    if (!hidden) continue;
    const looksSuccess = /success|thank|confirm|sent|notice|alert/.test(attrs);
    const text = pageText(m[3] ?? '');
    if (!looksSuccess && !SUCCESS_TEXT.test(text)) continue;
    if (text) out.push(text.toLowerCase());
  }
  return out;
}

export function judgeSubmit(
  before: { url: string; html: string },
  after: { url: string; status: number | null; html: string },
): SubmitVerdict {
  if (after.status !== null && after.status >= 400) {
    return { proven: false, rule: 4, note: `The submit returned HTTP ${after.status}, so nothing is proven.` };
  }
  const beforeText = visibleText(before.html).toLowerCase();
  const afterText = visibleText(after.html).toLowerCase();

  // Rule 1: a redirect to a different URL, and that URL or page says it worked.
  if (!samePage(before.url, after.url)) {
    const path = (() => {
      try {
        return `${new URL(after.url).pathname}${new URL(after.url).search}`.toLowerCase();
      } catch {
        return after.url.toLowerCase();
      }
    })();
    const urlSaysThanks = /thank|thanks|success|received|submitted|sent|confirm/.test(path);
    const pageSaysThanks = SUCCESS_TEXT.test(afterText);
    if (urlSaysThanks || pageSaysThanks) {
      return {
        proven: true,
        rule: 1,
        note: `The submit redirected to ${after.url}${urlSaysThanks ? ', and the address says thanks or success' : ', and that page says the message arrived'}.`,
      };
    }
    return { proven: false, rule: 4, note: `The submit redirected to ${after.url}, but neither the address nor the page says the message arrived.` };
  }

  // Rule 3: a success element that was hidden is now shown.
  for (const hiddenText of hiddenSuccessBlocks(before.html)) {
    if (!beforeText.includes(hiddenText) && afterText.includes(hiddenText)) {
      return { proven: true, rule: 3, note: `A success message that was hidden before the submit is now shown: "${hiddenText.slice(0, 90)}".` };
    }
  }

  // Rule 2: a success phrase that was not on the page before the submit.
  const signal = SUCCESS_TEXT.exec(afterText);
  if (signal && !beforeText.includes(signal[0].toLowerCase())) {
    return { proven: true, rule: 2, note: `The page now says "${signal[0].slice(0, 90)}", and that phrase was not there before the submit.` };
  }

  // Rule 4: anything else. A plain 200 with the same text is never proof.
  return {
    proven: false,
    rule: 4,
    note: samePage(before.url, after.url) && beforeText === afterText
      ? 'The page came back with the same text as before, so the submit is unknown.'
      : 'No redirect to a thank-you page, no success element and no new success phrase, so the submit is unknown.',
  };
}

// Kept for older callers: true only when the submit is proven. With no page
// from before the submit, only the answer itself can speak: a thank-you address
// or a success phrase on a good response.
export function successSignal(finalUrl: string, html: string, status: number | null, before = '', beforeUrl?: string): boolean {
  if (status !== null && status >= 400) return false;
  if (before || beforeUrl) {
    return judgeSubmit({ url: beforeUrl ?? finalUrl, html: before }, { url: finalUrl, status, html }).proven;
  }
  const path = (() => {
    try {
      return new URL(finalUrl).pathname.toLowerCase();
    } catch {
      return finalUrl.toLowerCase();
    }
  })();
  if (/thank|thanks|success|received|submitted|message-sent/.test(path)) return true;
  return SUCCESS_TEXT.test(pageText(html));
}

// Counters for the day. Only a proven submit counts as contact. Unknown is its
// own number and is never counted as delivered.
export interface FormTally {
  proven: number;
  unknown: number;
  failed: number;
  blocked: number;
  noForm: number;
}

export function formTally(attempts: FormAttempt[], today?: string): FormTally {
  const rows = today ? attempts.filter((a) => a.at.slice(0, 10) === today) : attempts;
  const count = (result: FormAttempt['result']) => rows.filter((a) => a.result === result).length;
  return {
    proven: count('sent'),
    unknown: count('unknown'),
    failed: count('submit-failed'),
    blocked: count('blocked'),
    noForm: count('no-form'),
  };
}

export function messageWords(message: string): number {
  return message.trim().split(/\s+/).filter(Boolean).length;
}

export function formSubject(lead: Lead): string {
  return `A cleaner look for ${lead.business}`.slice(0, 120);
}

export function senderName(): string {
  const sender = rulesConfig.sender as unknown as { signatureName?: string; signatureEmail?: string };
  return sender.signatureName ?? 'Local Reach Workshop';
}

export function senderEmail(): string {
  const sender = rulesConfig.sender as unknown as { signatureName?: string; signatureEmail?: string };
  return sender.signatureEmail ?? '';
}
