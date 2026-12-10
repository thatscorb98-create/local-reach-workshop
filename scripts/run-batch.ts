#!/usr/bin/env node
// Today's sending batch for cron. Reuses the app's scoring, drafts and strict
// check, so the scheduler can never send anything the site would hold.
//
//   npm run send:batch            send one email, then stop
//   npm run send:batch -- --limit 4   send up to four in this run
//   npm run send:batch -- --dry-run   print the plan, send nothing
//
// One email per run is the default because the cron shell stops a command at
// five minutes, and the gap between sends is three minutes. A run of one email
// plus its gap finishes inside the cap. --limit N (or BATCH_LIMIT) asks for more
// when a longer window is available.
//
// One first email per business, one follow-up after the configured wait, then
// stop. Replied, bounced, opted-out and do-not-contact leads are never sent.
import { loadEnv, value } from './lib/env.mjs';
import { loadLeads, logEmail, saveLead, storageName } from './lib/leadsStore.mjs';
import { mailConfig, sendMail, fromHeader } from './lib/mailer.mjs';
import { emailConfig, scoreLead } from '../src/lib/scoring';
import { emailEligibility, emailQueue, planFor, sendsPerRun } from '../src/lib/batches';
import { buildDraft, buildFollowUpDraft, checkEmail } from '../src/lib/emails';
import { assertConfig, rulesConfig } from '../src/lib/rules';
import { leadEconomics, emailCost } from '../src/lib/economics';
import { warmupStatus } from '../src/lib/warmup';
import { rampConfig, rampStep } from '../src/lib/ramp';
import { sendStop } from '../src/lib/sendstop';
import { demoUrlFor, hasVerifiedEmail } from '../src/lib/channels';
import { isFixtureLead } from '../src/lib/fixtures';
import { noDraftReason, recentUses, varietyConflict, type VarietyUse } from '../src/lib/variety';
import { readSendLog } from './lib/leadsStore.mjs';
import type { Lead } from '../src/lib/types';

await loadEnv();
assertConfig();

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const limitIdx = args.indexOf('--limit');
const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : Number(value('BATCH_LIMIT') || 0);
// The default is one send, so one cron run fits inside five minutes.
const perRun = sendsPerRun(limit);

const delaySeconds = Math.max(5, Number(value('BATCH_DELAY_SECONDS') || emailConfig.daily.sendDelaySeconds || 30));
const cfg = mailConfig(emailConfig);
const today = new Date().toISOString().slice(0, 10);

if (!dryRun && !cfg.available) {
  console.error('No sender is ready. Missing:');
  for (const m of cfg.missing) console.error(`  - ${m}`);
  console.error('\nAdd the keys to .env (AGENTMAIL_API_KEY + AGENTMAIL_INBOX_ID is the default). Nothing was sent.');
  process.exit(1);
}

const { leads, storage } = await loadLeads();
if (!leads.length) {
  console.log('No leads loaded. Run `npm run find:leads` first, or import a CSV and add it to the store. Nothing was sent.');
  process.exit(0);
}

const history = await readSendLog();
const warm = warmupStatus(
  history
    .filter((r) => r.ok)
    .map((r) => ({ leadId: r.leadId, date: r.date, at: r.at, provider: r.provider, kind: r.kind, id: r.providerId })),
  leads,
);
const warmCap = Math.min(emailConfig.daily.emailCap, warm.remaining);
console.log(`Warm-up: ${warm.note}`);
const ramp = rampStep();
console.log(
  `Ramp ${rampConfig.state}: cap ${ramp.current.cap} a day · next ${ramp.next?.cap ?? ramp.current.cap} only after a day with 0 bounces and 0 complaints · ${emailConfig.daily.sendDelaySeconds / 60} min gap · one email per business.`,
);
if (!dryRun && warm.remaining === 0) {
  console.log('No sends left in today\'s warm-up step. Nothing was sent.');
  process.exit(0);
}

const emailOk = (lead: Lead): boolean =>
  hasVerifiedEmail(lead) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((lead.email ?? '').trim());

const verifiedPool = emailQueue(leads, [], today).filter(({ lead }) => emailOk(lead));
if (verifiedPool.length < warmCap) {
  console.log(
    `Verified-email shortfall: warm-up allows ${warmCap} today, ${verifiedPool.length} verified address${verifiedPool.length === 1 ? '' : 'es'} available. Sending what there is; the bar is not lowered.`,
  );
}

const queue = verifiedPool
  .slice(0, Math.min(perRun, warmCap))
  .sort((a, b) => leadEconomics(b.lead).expectedProfitUsd - leadEconomics(a.lead).expectedProfitUsd);

// The seven day variety history of every trade group, from the lead records.
const recent: VarietyUse[] = recentUses(leads);
const held: { lead: Lead; reasons: string[] }[] = [];
const selected = queue.filter(({ lead }) => {
  if (isFixtureLead(lead)) {
    held.push({ lead, reasons: ['Fixture lead — never sent'] });
    return false;
  }
  // emailQueue already applies eligibility; this is a second, explicit gate.
  const reason = emailEligibility(lead);
  if (reason) {
    held.push({ lead, reasons: [reason] });
    return false;
  }
  return true;
});

// The queue comes from this plan: its email rows are the email queue.
const plan = planFor(leads);
console.log(`Today's plan, best channel first: ${plan.label}`);
console.log(`  call ${plan.counts.call} · form ${plan.counts.form} · email ${plan.counts.email} · social ${plan.counts.social}${plan.counts.none ? ` · no channel ${plan.counts.none}` : ''}\n`);

console.log(`Local Reach Workshop — batch for ${today}`);
console.log(`Storage: ${storage} · sender: ${cfg.provider ?? 'off (dry run)'}${cfg.available ? ` from ${fromHeader(cfg)}` : ''}`);
console.log(`${selected.length} email(s) queued from ${plan.counts.email} email row(s) in the plan · ${perRun} this run · ${warmCap} allowed today (warm-up) · ${emailConfig.daily.followUpAfterDays}-day follow-up · profit order\n`);

if (!selected.length) {
  console.log('Nothing is due today. Leads are contacted, replied, opted out, or waiting for the follow-up date. Nothing was sent.');
  process.exit(0);
}

let sent = 0;
let failed = 0;
let heldCount = 0;
let stopped: { business: string; note: string } | null = null;

for (const [index, { lead, kind }] of selected.entries()) {
  const offer = scoreLead(lead).bestOffer;
  const draft =
    kind === 'first'
      ? buildDraft(lead, offer, emailConfig, 0, 3, recent)
      : buildFollowUpDraft(lead, offer, emailConfig, 3);

  if (!draft) {
    heldCount++;
    console.log(`  held  ${lead.business} — ${noDraftReason(lead)}`);
    continue;
  }
  let check = checkEmail(draft, lead, offer, emailConfig);
  if (draft.variety) {
    const conflict = varietyConflict(draft.variety, recent);
    if (conflict.length) check = { ok: false, failures: [`Variety gate: ${conflict.join('; ')}.`], words: check.words };
    // A dry run must rotate too: the pick counts as used once it passes the gate.
    if (check.ok) recent.push({ ...draft.variety, at: new Date().toISOString(), subject: draft.subject });
  }
  if (!check.ok) {
    heldCount++;
    console.log(`  held  ${lead.business} — ${check.failures.join(' ')}`);
    if (storage === 'supabase') {
      await logEmail({ leadId: lead.id, business: lead.business, to: lead.email, kind, subject: draft.subject, provider: cfg.provider, ok: false, status: 'held', error: check.failures.join(' '), body: draft.body, tokens: draft.modelTokens, offerId: draft.offer.id }).catch(() => {});
    }
    continue;
  }

  const tokens = draft.modelTokens;
  const cost = emailCost(tokens);
  const econ = leadEconomics(lead, offer);
  console.log(
    `  ${String(index + 1).padStart(2)}. ${kind === 'follow-up' ? 'follow-up' : 'first'} → ${lead.business} <${lead.email}> · ${draft.offer.label} ${draft.offer.priceLabel} · demo ${demoUrlFor(lead) || 'none'} · tokens ${tokens} · cost $${cost.toFixed(4)} · expected profit $${econ.expectedProfitUsd.toFixed(2)}`,
  );
  if (dryRun) {
    console.log(`\n  To: ${lead.email}\n  Subject: ${draft.subject}\n`);
    console.log(
      draft.body
        .split('\n')
        .map((line) => (line ? `  ${line}` : ' '))
        .join('\n'),
    );
    console.log('');
    continue;
  }

  try {
    const result = await sendMail({ to: lead.email as string, subject: draft.subject, text: draft.body }, cfg);
    const at = new Date().toISOString();
    await saveLead({
      ...lead,
      status: 'contacted',
      contactedAt: lead.contactedAt ?? at,
      lastSentAt: at,
      followUps: (lead.followUps ?? 0) + (kind === 'follow-up' ? 1 : 0),
      variety: draft.variety ?? lead.variety,
      lastSubject: draft.subject,
    });
    await logEmail({
      leadId: lead.id,
      business: lead.business,
      to: lead.email,
      kind,
      subject: draft.subject,
      provider: result.provider,
      providerId: result.id,
      ok: true,
      status: 'sent',
      body: draft.body,
      at,
      tokens,
      costUsd: cost,
      variant: draft.variant,
      subjectStyle: draft.subjectStyle,
      openingStyle: draft.openingStyle,
      offerId: draft.offer.id,
      country: lead.countryCode ?? lead.country ?? '',
      category: lead.category,
    });
    sent++;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // A bounce or a refusal stops the whole batch at once. The send is not
    // counted, the reason goes to the log, and the lead is marked bounced so
    // the warm-up holds.
    const stop = sendStop(message);
    if (stop.stop) {
      const at = new Date().toISOString();
      console.error(`     STOP — ${stop.note}`);
      await logEmail({
        leadId: lead.id,
        business: lead.business,
        to: lead.email,
        kind,
        subject: draft.subject,
        provider: cfg.provider,
        ok: false,
        status: 'stopped',
        error: stop.note,
        body: draft.body,
        tokens,
        offerId: draft.offer.id,
        at,
      }).catch(() => {});
      if (stop.markBounced) {
        await saveLead({ ...lead, status: 'bounced', bouncedAt: at }).catch(() => {});
      }
      stopped = { business: lead.business, note: stop.note };
      break;
    }
    failed++;
    console.error(`     failed: ${message}`);
    await logEmail({
      leadId: lead.id,
      business: lead.business,
      to: lead.email,
      kind,
      subject: draft.subject,
      provider: cfg.provider,
      ok: false,
      status: 'held',
      error: message,
      body: draft.body,
      tokens,
      offerId: draft.offer.id,
    }).catch(() => {});
  }

  if (index < selected.length - 1) await new Promise((r) => setTimeout(r, delaySeconds * 1000));
}

console.log(
  `\n${dryRun ? 'Dry run: nothing was sent.' : `Sent ${sent} of ${selected.length}.`} ${heldCount ? `${heldCount} held by the strict check.` : ''}${failed ? ` ${failed} failed.` : ''}`,
);
if (stopped) {
  console.log(`Batch stopped on ${stopped.business}. ${stopped.note}`);
  console.log(`Send log: data/send-log.jsonl${storage === 'supabase' ? ' and the Supabase emails table' : ''}. No send after the stop.`);
}
if (!dryRun && sent > 0) console.log(`Send log: data/send-log.jsonl${storage === 'supabase' ? ' and the Supabase emails table' : ''}.`);
process.exit(stopped || failed > 0 ? 1 : 0);
