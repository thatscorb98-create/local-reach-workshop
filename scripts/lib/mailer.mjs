// One sender interface for AgentMail, Resend and SMTP.
// AgentMail wins when its key and inbox are present, then Resend, then SMTP.
import { value } from './env.mjs';

export function mailConfig(emailCfg) {
  const agentmailKey = value('AGENTMAIL_API_KEY');
  const inbox = value('AGENTMAIL_INBOX_ID');
  const resendKey = value('RESEND_API_KEY');
  const smtpHost = value('SMTP_HOST');

  const provider = agentmailKey && inbox ? 'agentmail' : resendKey ? 'resend' : smtpHost ? 'smtp' : null;
  const fromName = value('MAIL_FROM_NAME') || emailCfg.sender.name;
  const fromEmail =
    value('MAIL_FROM_EMAIL') ||
    (provider === 'agentmail' && inbox.includes('@') ? inbox : provider === 'resend' ? 'onboarding@resend.dev' : emailCfg.sender.email);
  const replyTo = value('MAIL_REPLY_TO') || (inbox.includes('@') ? inbox : emailCfg.sender.email);

  const missing = [];
  if (!provider) missing.push('AGENTMAIL_API_KEY + AGENTMAIL_INBOX_ID (or RESEND_API_KEY, or SMTP_HOST)');
  if (agentmailKey && !inbox) missing.push('AGENTMAIL_INBOX_ID (the inbox address AgentMail sends from)');
  if (!fromEmail) missing.push('MAIL_FROM_EMAIL');
  if (provider === 'smtp' && (value('SMTP_USER') && !value('SMTP_PASS'))) missing.push('SMTP_PASS');

  return {
    available: Boolean(provider) && missing.length === 0,
    provider,
    fromName,
    fromEmail,
    replyTo,
    inbox,
    agentmailKey,
    resendKey,
    smtpHost,
    missing,
  };
}

export function fromHeader(cfg) {
  return `${cfg.fromName} <${cfg.fromEmail}>`;
}

export async function sendMail(mail, cfg) {
  if (!cfg.available) throw new Error(`No sender ready. Missing: ${cfg.missing.join(', ')}`);
  if (cfg.provider === 'agentmail') return sendWithAgentMail(mail, cfg);
  if (cfg.provider === 'resend') return sendWithResend(mail, cfg);
  return sendWithSmtp(mail, cfg);
}

async function sendWithAgentMail(mail, cfg) {
  const url = `https://api.agentmail.to/v0/inboxes/${encodeURIComponent(cfg.inbox)}/messages/send`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${cfg.agentmailKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      reply_to: cfg.replyTo,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `AgentMail returned ${res.status}`);
  return { provider: 'agentmail', id: data.message_id ?? data.id ?? data.thread_id };
}

async function sendWithResend(mail, cfg) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${cfg.resendKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: fromHeader(cfg),
      to: [mail.to],
      subject: mail.subject,
      text: mail.text,
      reply_to: cfg.replyTo,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Resend returned ${res.status}`);
  return { provider: 'resend', id: data.id };
}

async function sendWithSmtp(mail, cfg) {
  const nodemailer = (await import('nodemailer')).default;
  const port = Number(value('SMTP_PORT') || 587);
  const transport = nodemailer.createTransport({
    host: cfg.smtpHost,
    port,
    secure: port === 465,
    auth: value('SMTP_USER') ? { user: value('SMTP_USER'), pass: value('SMTP_PASS') } : undefined,
  });
  const info = await transport.sendMail({
    from: `"${cfg.fromName}" <${cfg.fromEmail}>`,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    replyTo: cfg.replyTo,
  });
  return { provider: 'smtp', id: info.messageId };
}
