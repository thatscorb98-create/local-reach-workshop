#!/usr/bin/env node
// Rule test: one lead through every rule, with assertions. Runs in `npm run
// build`, so a rule that breaks the flow stops the build. The groups live in
// rules-test-a (rules and scoring), rules-test-b (email, sheet, learning) and
// rules-test-c (search providers, observation, plan and queue) and
// rules-test-d (variety, seven day rotation, fixture gate), rules-test-e (the
// owner's call list text and CSV), rules-test-f (the form channel), rules-test-g
// (one demo per trade group), rules-test-h (the offer answers the fact, and an
// unmatched category gets no draft), rules-test-i (proof of a form submit) and
// rules-test-j (a lead's city, state and phone must agree), rules-test-k (a
// town name in two states is resolved by the source address state) and
// rules-test-l (the daily cap follows the ramp, and a bounce stops the batch),
// rules-test-m (the junk gate and the subject place rule) and rules-test-n (the
// store write is atomic and cannot shrink without --allow-shrink), and
// rules-test-o (the phone dashboard's outcomes, deal stages, prices and reply
// drafts all come from config, and the drafts follow the owner's rules), and
// rules-test-p (the command box reads its English and its fields from
// config/commands.json, so a new command needs no code change), and
// rules-test-q (the automatic call list top-up reads its 20 and 80 from
// config/rules.json, and a bad value fails validation), and rules-test-r (the
// wide desk routes exist and every desk screen renders its real data).
import { passes } from './lib/testKit';
import './rules-test-a';
import './rules-test-b';
import './rules-test-c';
import './rules-test-d';
import './rules-test-e';
import './rules-test-f';
import './rules-test-g';
import './rules-test-h';
import './rules-test-i';
import './rules-test-j';
import './rules-test-k';
import './rules-test-l';
import './rules-test-m';
import './rules-test-n';
import './rules-test-o';
import './rules-test-p';
import './rules-test-q';
import './rules-test-r';

console.log(`Rule test: ${passes.length} groups passed, ${passes.length} assertions blocks.`);
for (const p of passes) console.log(`  ✓ ${p}`);
