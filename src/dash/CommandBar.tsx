// The one box on the phone page. It reads the sentence with the parser, then
// runs the action the config named. Every answer is one short line, and a
// failure is a sentence the owner can act on, never a raw error.
import { useState, type FormEvent } from 'react';
import { dashConfig, money } from '../lib/dash/config';
import { callQueue, centsToDollars, dollarsToCents, moneyTotals, type DashLead } from '../lib/dash/model';
import { writeLeadStatus, writeRow } from '../lib/dash/db';
import { helpLine, normalize, parseCommand, resolveName, type Parsed } from '../lib/dash/commands';
import type { DashData } from './useDashData';

type Command = Extract<Parsed, { kind: 'command' }>;

function startOfWeek(): number {
  const now = new Date();
  const start = new Date(now);
  const day = (start.getDay() - dashConfig.calendar.weekStartsOn + 7) % 7;
  start.setDate(start.getDate() - day);
  start.setHours(0, 0, 0, 0);
  return start.getTime();
}

function outcomeLabel(id: string): string {
  return dashConfig.callOutcomes.find((o) => o.id === id)?.label ?? id;
}

function stageLabel(id: string): string {
  return dashConfig.dealStages.find((s) => s.id === id)?.label ?? id;
}

export function CommandBar({ data }: { data: DashData }) {
  const [value, setValue] = useState('');
  const [line, setLine] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ parsed: Command; candidates: DashLead[] } | null>(null);

  function namesOf(leads: DashLead[]): string {
    return leads.map((lead) => lead.business).join(' or ');
  }

  function numbersAnswer(metric: string): string {
    const won = data.deals.filter((deal) => deal.stage === 'won');
    const todayKey = new Date().toLocaleDateString('en-CA');
    const week = startOfWeek();
    switch (metric) {
      case 'won_week': {
        const cents = won.filter((deal) => new Date(deal.at).getTime() >= week).reduce((sum, deal) => sum + (Number(deal.amount_cents) || 0), 0);
        return cents ? `You won ${money(centsToDollars(cents))} this week.` : 'No money won this week yet.';
      }
      case 'won_all': {
        const cents = won.reduce((sum, deal) => sum + (Number(deal.amount_cents) || 0), 0);
        return cents ? `You have won ${money(centsToDollars(cents))}.` : 'No money won yet.';
      }
      case 'leads_today': {
        const count = data.leads.filter((lead) => lead.fetchedAt && new Date(lead.fetchedAt).toLocaleDateString('en-CA') === todayKey).length;
        return `${count} lead${count === 1 ? '' : 's'} added today, ${data.leads.length} in all.`;
      }
      case 'leads_all':
        return `${data.leads.length} leads in all.`;
      case 'emails_today': {
        const count = data.sent.filter((row) => row.at && new Date(row.at).toLocaleDateString('en-CA') === todayKey).length;
        return `${count} email${count === 1 ? '' : 's'} sent today.`;
      }
      case 'emails_week': {
        const count = data.sent.filter((row) => row.at && new Date(row.at).getTime() >= week).length;
        return `${count} email${count === 1 ? '' : 's'} sent this week.`;
      }
      default: {
        const totals = moneyTotals(data.deals);
        return `Quoted ${money(centsToDollars(totals.quoted))}, won ${money(centsToDollars(totals.won))}.`;
      }
    }
  }

  function listAnswer(command: Command): string {
    const count = Number(command.fields.count ?? 5);
    const city = normalize(String(command.fields.city ?? ''));
    const noWebsite = command.fields.noWebsite === true;
    let rows = data.leads.filter((lead) => {
      if (city && !`${lead.neighborhood} ${lead.address ?? ''}`.toLowerCase().includes(city)) return false;
      if (noWebsite && !(lead.websiteStatus === 'none' || lead.websiteStatus === 'missing' || !lead.websiteUrl)) return false;
      return true;
    });
    rows = command.fields.mode === 'ready' ? callQueue(data.leads, data.calls, data.deals) : rows.sort((a, b) => b.score - a.score);
    rows = rows.slice(0, count);
    if (!rows.length) return 'No lead matches that.';
    return rows.map((lead) => `${lead.business} ${lead.score}`).join(' · ');
  }

  async function run(command: Command, forced?: DashLead): Promise<string> {
    const actions: Record<string, () => Promise<string>> = {
      log_call: async () => {
        const typed = String(command.fields.business ?? '');
        let lead = forced;
        if (!lead) {
          const match = resolveName(data.leads, typed);
          if (!lead && match.candidates.length) {
            setPending({ parsed: command, candidates: match.candidates });
            return `Two leads match: ${namesOf(match.candidates)}. Which one?`;
          }
          lead = match.best ?? undefined;
        }
        if (!lead) return `I could not find ${typed}.`;
        const outcome = String(command.fields.outcome ?? 'no_answer');
        const at = new Date().toISOString();
        await writeRow('calls', {
          id: crypto.randomUUID(),
          lead_id: lead.id,
          business: lead.business,
          outcome,
          at,
          note: null,
        });
        await writeLeadStatus(lead.id, 'contacted');
        data.appendCall({ id: crypto.randomUUID(), lead_id: lead.id, business: lead.business, outcome, at, note: null });
        void data.reload();
        return `Call saved: ${lead.business}, ${outcomeLabel(outcome).toLowerCase()}.`;
      },
      log_deal: async () => {
        const cents = dollarsToCents(String(command.fields.amount ?? ''));
        if (cents === null) return 'Tell me the amount, like 349.';
        const stage = String(command.fields.stage ?? 'quoted');
        const typed = String(command.fields.business ?? '');
        let lead: DashLead | undefined = forced;
        if (typed && !lead) {
          const match = resolveName(data.leads, typed);
          if (match.candidates.length) {
            setPending({ parsed: command, candidates: match.candidates });
            return `Two leads match: ${namesOf(match.candidates)}. Which one?`;
          }
          lead = match.best ?? undefined;
          if (!lead) return `I could not find ${typed}.`;
        }
        const existing = data.deals
          .filter((deal) => (lead && deal.lead_id === lead.id) || (typed && normalize(deal.business).includes(normalize(typed))))
          .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())[0];
        if (existing) {
          await writeRow('deals', { id: existing.id, stage, amount_cents: cents }, true);
          data.updateDeal(existing.id, { stage, amount_cents: cents });
          void data.reload();
          return `Deal updated: ${existing.business}, ${money(centsToDollars(cents))}, ${stageLabel(stage).toLowerCase()}.`;
        }
        if (!lead) {
          const byAmount = data.deals.filter((deal) => Number(deal.amount_cents) === cents);
          if (!byAmount.length) return `No deal for ${money(centsToDollars(cents))}.`;
          const deal = byAmount.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())[0];
          await writeRow('deals', { id: deal.id, stage }, true);
          data.updateDeal(deal.id, { stage });
          void data.reload();
          return `Deal updated: ${deal.business}, ${money(centsToDollars(cents))}, ${stageLabel(stage).toLowerCase()}.`;
        }
        const at = new Date().toISOString();
        const deal = { id: crypto.randomUUID(), lead_id: lead.id, business: lead.business, amount_cents: cents, stage, note: null, at };
        await writeRow('deals', deal);
        data.appendDeal(deal);
        void data.reload();
        return `Deal saved: ${lead.business}, ${money(centsToDollars(cents))}, ${stageLabel(stage).toLowerCase()}.`;
      },
      answer_numbers: async () => numbersAnswer(String(command.fields.metric ?? 'money')),
      list_leads: async () => listAnswer(command),
      mark_lead: async () => {
        const typed = String(command.fields.business ?? '');
        let lead = forced;
        if (!lead) {
          const match = resolveName(data.leads, typed);
          if (match.candidates.length) {
            setPending({ parsed: command, candidates: match.candidates });
            return `Two leads match: ${namesOf(match.candidates)}. Which one?`;
          }
          lead = match.best ?? undefined;
        }
        if (!lead) return `I could not find ${typed}.`;
        const status = String(command.fields.status ?? 'done');
        await writeLeadStatus(lead.id, status);
        data.setLeadStatus(lead.id, status);
        void data.reload();
        return `${lead.business} marked ${status.replace('_', ' ')}.`;
      },
    };
    const action = actions[command.action];
    if (!action) return helpLine();
    return action();
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const text = value;
    if (!text.trim()) return;
    setBusy(true);
    try {
      let answer: string;
      if (pending) {
        const pick = /(\b1\b|\bone\b|\bfirst\b)/.test(normalize(text))
          ? 0
          : /(\b2\b|\btwo\b|\bsecond\b)/.test(normalize(text))
            ? 1
            : pending.candidates.findIndex((lead) => normalize(text).includes(normalize(lead.business)));
        if (pick >= 0 && pending.candidates[pick]) {
          const chosen = pending.candidates[pick];
          setPending(null);
          answer = await run(pending.parsed, chosen);
        } else {
          answer = `Two leads match: ${namesOf(pending.candidates)}. Which one?`;
        }
      } else {
        const parsed = parseCommand(text);
        if (parsed.kind === 'command') answer = await run(parsed);
        else if (parsed.kind === 'empty') answer = helpLine();
        else answer = `${helpLine()} Try "call Sarita wants a quote".`;
      }
      setLine(answer);
      setValue('');
    } catch {
      setLine('That did not save. Check the phone signal and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="dash-cmd" onSubmit={(event) => void submit(event)}>
      <div className="dash-cmd-inner">
        <input
          className="dash-input dash-cmd-input"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Type a command"
          aria-label="Command"
          enterKeyHint="go"
          autoComplete="off"
          autoCapitalize="none"
          disabled={busy}
        />
        {line ? <div className="dash-cmd-line" role="status">{line}</div> : null}
      </div>
    </form>
  );
}
