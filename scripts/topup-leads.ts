#!/usr/bin/env node
// Automatic lead top-up for the call list.
//
//   npm run topup:leads
//
// It counts the callable pool: leads with a phone, status new, a score at or
// above the call sheet floor, clean of the junk gate, and not already on
// today's 20 lead sheet. Above rules.topup.belowPool it prints one line and
// stops inside a second. At or below, it runs the finder in city chunks until
// rules.topup.addLeads new callable leads exist, or rules.topup.maxMinutes have
// passed. Nothing else changes: the sheet stays 20, the scoring stays the same,
// and the store write stays atomic.
import { loadEnv } from './lib/env.mjs';
import { loadLeads } from './lib/leadsStore.mjs';
import { assertConfig, rulesConfig } from '../src/lib/rules';
import { callablePool, todayKey, topUpLeads } from '../src/lib/topup';
import { nominatimCities, runFinder } from './lib/finder';
import type { Lead } from '../src/lib/types';

await loadEnv();
assertConfig();

const cfg = rulesConfig.topup;
const date = todayKey();
const before = ((await loadLeads()) as { leads: Lead[] }).leads;
const poolNow = callablePool(before, date).length;

// Above the floor there is nothing to do, so this returns in a second.
if (poolNow > cfg.belowPool) {
  console.log(`Call pool is ${poolNow}, above ${cfg.belowPool}. Nothing to do.`);
  process.exit(0);
}

const result = await topUpLeads(
  {
    loadLeads: async () => ((await loadLeads()) as { leads: Lead[] }).leads,
    // One chunk: the same finder the owner runs by hand, given a few cities.
    find: async (cities) => {
      const run = await runFinder({ onlyCities: cities, verbose: false });
      return { added: run.added, leads: run.leads };
    },
    cities: nominatimCities(),
    date,
  },
  cfg,
);

const why: Record<typeof result.stop, string> = {
  'pool is above the floor': 'the pool was already above the floor',
  'target reached': `added the ${cfg.addLeads} the rule asks for`,
  'time is up': `stopped at the ${cfg.maxMinutes} minute limit`,
  'no more sources': 'the finder has no new business left today',
};
console.log(
  `Call pool was ${result.startPool}, at or below ${cfg.belowPool}. ` +
    `Added ${result.added} callable leads in ${result.minutes} min (${result.calls} finder chunk${result.calls === 1 ? '' : 's'}). ` +
    `Pool is now ${result.endPool}. Reason to stop: ${why[result.stop]}.`,
);
