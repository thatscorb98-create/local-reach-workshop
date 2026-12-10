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
  const last = attempts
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

// Only a page that says the message arrived counts. A plain 200 does not, and a
// phrase that is already on the page before the submit does not either.
export function successSignal(finalUrl: string, html: string, status: number | null, before = ''): boolean {
  if (status !== null && status >= 400) return false;
  const url = finalUrl.toLowerCase();
  if (/thank-you|thanks|success|received|submitted|message-sent/.test(url)) return true;
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
  const same = before.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
  const signal = /(thank you for (your|contacting|reaching)|thanks for (your|the) (message|note|enquiry|inquiry|email)|we('|)ve received your|we have received your|your message has been sent|message (was |has been )?sent successfully|successfully submitted|we('|)ll be in touch|we will get back to you)/.exec(text);
  if (!signal) return false;
  return !same.includes(signal[0]);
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
