#!/usr/bin/env node
// Rule test: one lead through every rule, with assertions. Runs in `npm run
// build`, so a rule that breaks the flow stops the build. The groups live in
// rules-test-a (rules and scoring), rules-test-b (email, sheet, learning) and
// rules-test-c (search providers, observation, plan and queue) and
// rules-test-d (variety, seven day rotation, fixture gate) and rules-test-e (the
// owner's call list text and CSV).
import { passes } from './lib/testKit';
import './rules-test-a';
import './rules-test-b';
import './rules-test-c';
import './rules-test-d';
import './rules-test-e';

console.log(`Rule test: ${passes.length} groups passed, ${passes.length} assertions blocks.`);
for (const p of passes) console.log(`  ✓ ${p}`);
