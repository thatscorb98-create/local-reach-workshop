// The command box reads English, but the English lives in config/commands.json.
// This file only knows how to walk that file: find the command whose phrase is
// in the sentence, pull the fields it lists, and hand the result to an action.
// A new command that reuses a field type and an action needs no code change.
import raw from '../../../config/commands.json';
import type { DashLead } from './model';

export interface FieldSpec {
  type: 'business' | 'choice' | 'number' | 'count' | 'city' | 'flag';
  after?: string[];
  map?: Record<string, string | boolean>;
  default?: string | number | boolean;
}

export interface CommandSpec {
  name: string;
  title: string;
  action: string;
  match: string[];
  fields: Record<string, FieldSpec>;
  required?: string[];
}

export interface CommandsConfig {
  version: string;
  defaults?: { count?: number };
  stopWords: string[];
  commands: CommandSpec[];
}

export type FieldValue = string | number | boolean;

export type Parsed =
  | { kind: 'empty' }
  | { kind: 'unknown' }
  | { kind: 'command'; name: string; action: string; fields: Record<string, FieldValue>; text: string };

export const commandsConfig = raw as unknown as CommandsConfig;

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9$.,' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// A phrase counts as present when it stands as whole words, so "call" does not
// fire inside "calligraphy".
function phraseIndex(text: string, phrase: string): number {
  const p = normalize(phrase);
  if (!p) return -1;
  let from = 0;
  for (;;) {
    const i = text.indexOf(p, from);
    if (i < 0) return -1;
    const before = i === 0 ? '' : text[i - 1];
    const after = text[i + p.length] ?? '';
    if ((!before || !/[a-z0-9]/.test(before)) && (!after || !/[a-z0-9]/.test(after))) return i;
    from = i + 1;
  }
}

function stripFillers(value: string): string {
  let out = value.replace(/^[\s,.-]+|[\s,.-]+$/g, '');
  for (const filler of ['the ', 'a ', 'an ', 'for ', 'with ', 'about ']) {
    if (out.startsWith(filler)) out = out.slice(filler.length);
  }
  return out.replace(/[\s,.-]+$/g, '').trim();
}

function parseAmount(text: string): { value: number; at: number } | null {
  const withSign = /\$\s?(\d[\d,]*(?:\.\d{1,2})?)/.exec(text);
  const bare = /(^|[^a-z0-9.])(\d[\d,]*(?:\.\d{1,2})?)(?![a-z0-9])/.exec(text);
  const hit = withSign ?? (bare ? { 0: bare[2], 1: bare[2], index: bare.index + bare[1].length } : null);
  if (!hit) return null;
  const value = Number(String(hit[1]).replace(/,/g, ''));
  if (!Number.isFinite(value) || value <= 0) return null;
  return { value, at: Number(hit.index ?? text.indexOf(String(hit[1]))) };
}

// Pull the business name out of the sentence: the words after the trigger,
// stopped by a known outcome, a number, or a filler word.
function parseBusiness(text: string, spec: FieldSpec, cuts: number[]): string {
  const after = (spec.after ?? []).map(normalize).filter(Boolean);
  let start = -1;
  let used = '';
  for (const phrase of after) {
    const i = phraseIndex(text, phrase);
    if (i < 0) continue;
    if (start < 0 || i < start || (i === start && phrase.length > used.length)) {
      start = i;
      used = phrase;
    }
  }
  if (start < 0) return '';
  const bodyStart = start + used.length;
  const body = text.slice(bodyStart);
  let end = body.length;
  for (const cut of cuts) {
    if (cut > bodyStart) end = Math.min(end, cut - bodyStart);
  }
  const digit = body.search(/\d/);
  if (digit >= 0) end = Math.min(end, digit);
  return stripFillers(body.slice(0, end));
}

export function parseCommand(text: string, config: CommandsConfig = commandsConfig): Parsed {
  const sentence = normalize(text);
  if (!sentence) return { kind: 'empty' };

  let chosen: CommandSpec | null = null;
  let chosenLength = -1;
  for (const command of config.commands) {
    for (const phrase of command.match) {
      const p = normalize(phrase);
      if (!p) continue;
      if (phraseIndex(sentence, p) >= 0 && p.length > chosenLength) {
        chosen = command;
        chosenLength = p.length;
      }
    }
  }
  if (!chosen) return { kind: 'unknown' };

  const fields: Record<string, FieldValue> = {};
  const cuts: number[] = [];
  const amount = parseAmount(sentence);

  for (const [name, spec] of Object.entries(chosen.fields)) {
    if (spec.type === 'choice') {
      let bestPhrase = '';
      let bestValue: string | boolean | undefined;
      for (const [phrase, value] of Object.entries(spec.map ?? {})) {
        if (phrase.length > bestPhrase.length && phraseIndex(sentence, phrase) >= 0) {
          bestPhrase = phrase;
          bestValue = value;
        }
      }
      if (bestValue !== undefined) {
        fields[name] = bestValue;
        cuts.push(phraseIndex(sentence, bestPhrase));
      } else if (spec.default !== undefined) {
        fields[name] = spec.default;
      }
    }
  }

  for (const [name, spec] of Object.entries(chosen.fields)) {
    if (spec.type === 'number' && amount) {
      fields[name] = amount.value;
      cuts.push(amount.at);
    }
    if (spec.type === 'count') {
      const hit = /(^|[^a-z0-9])(\d{1,2})(?![a-z0-9])/.exec(sentence);
      const value = hit ? Number(hit[2]) : Number(config.defaults?.count ?? 5);
      fields[name] = value > 0 && value <= 50 ? value : Number(config.defaults?.count ?? 5);
    }
    if (spec.type === 'flag') {
      for (const [phrase, value] of Object.entries(spec.map ?? {})) {
        if (phraseIndex(sentence, phrase) >= 0) {
          fields[name] = value;
          break;
        }
      }
    }
    if (spec.type === 'city') {
      const hit = /\bin\s+((?:[a-z.'-]+\s?){1,4})$/.exec(sentence.replace(/[.,]$/, ''));
      if (hit) {
        let city = stripFillers(hit[1].trim());
        for (const stop of config.stopWords) {
          const at = phraseIndex(city, stop);
          if (at > 0) city = city.slice(0, at).trim();
        }
        if (city) fields[name] = city;
      }
    }
  }

  for (const [name, spec] of Object.entries(chosen.fields)) {
    if (spec.type !== 'business') continue;
    let startAt = -1;
    for (const phrase of spec.after ?? []) {
      const at = phraseIndex(sentence, phrase);
      if (at >= 0 && (startAt < 0 || at < startAt)) startAt = at;
    }
    if (amount && (startAt < 0 || amount.at < startAt)) {
      // "the 349 deal is won": the amount names the deal, so there is no name.
      fields[name] = '';
      continue;
    }
    const stops: number[] = [];
    for (const stop of config.stopWords) {
      const at = phraseIndex(sentence, stop);
      if (at > 0) stops.push(at);
    }
    const value = parseBusiness(sentence, spec, [...cuts, ...stops]);
    if (value) fields[name] = value;
  }

  const missing = (chosen.required ?? []).filter((name) => !fields[name]);
  if (missing.length) return { kind: 'unknown' };

  return { kind: 'command', name: chosen.name, action: chosen.action, fields, text: sentence };
}

// Forgiving name search: exact name beats a start, a start beats a word, a word
// beats a fragment. Two names at the same rank need the owner to pick one.
export interface NameMatch {
  best: DashLead | null;
  candidates: DashLead[];
}

export function resolveName(leads: DashLead[], typed: string): NameMatch {
  const needle = normalize(typed);
  if (!needle) return { best: null, candidates: [] };
  const scored = leads
    .map((lead) => {
      const name = normalize(lead.business);
      let rank = 0;
      if (name === needle) rank = 4;
      else if (name.startsWith(needle)) rank = 3;
      else if (name.includes(` ${needle}`)) rank = 2;
      else if (name.includes(needle)) rank = 1;
      else if (needle.includes(name) && name.length > 3) rank = 1;
      return { lead, rank };
    })
    .filter((row) => row.rank > 0)
    .sort((a, b) => b.rank - a.rank || b.lead.score - a.lead.score);
  if (!scored.length) return { best: null, candidates: [] };
  const top = scored[0];
  const sameRank = scored.filter((row) => row.rank === top.rank);
  if (sameRank.length > 1 && top.rank < 4) {
    return { best: null, candidates: sameRank.slice(0, 3).map((row) => row.lead) };
  }
  return { best: top.lead, candidates: [] };
}

export function helpLine(config: CommandsConfig = commandsConfig): string {
  const titles = config.commands.map((command) => command.title);
  const list = titles.length <= 1 ? titles.join('') : `${titles.slice(0, -1).join(', ')} and ${titles[titles.length - 1]}`;
  return `I can ${list}.`;
}
