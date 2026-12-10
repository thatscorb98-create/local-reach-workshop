// 35. The daily cap follows the ramp, and a bounce stops the batch.
import assert from 'node:assert/strict';
import { pass } from './lib/testKit';
import { limitsConfig } from '../src/lib/rules';
import { capFitsRamp, rampConfig, rampStep } from '../src/lib/ramp';
import { warmupStatus } from '../src/lib/warmup';
import { sendStop } from '../src/lib/sendstop';
import emailJson from '../config/email.json';

// The cap is 5, the ramp state is week one, and both config files agree.
assert.equal(limitsConfig.daily.emailCap, 5);
assert.equal(emailJson.daily.emailCap, 5);
assert.equal(rampConfig.state, 'week1');
assert.equal(rampConfig.ceiling, 5);
assert.equal(rampStep().current.cap, 5);
assert.equal(rampStep().next?.cap, 10);
assert.equal(rampConfig.steps.at(-1)?.cap, 20);
assert.equal(capFitsRamp(limitsConfig.daily.emailCap), true);

// 1. The cap cannot be above 5 while the ramp state says week one.
assert.equal(capFitsRamp(5, 'week1'), true);
assert.equal(capFitsRamp(6, 'week1'), false);
assert.equal(capFitsRamp(10, 'week1'), false);
// The next steps open only on evidence: week two allows 10, not 20.
assert.equal(capFitsRamp(10, 'week2'), true);
assert.equal(capFitsRamp(20, 'week2'), false);
assert.equal(capFitsRamp(20, 'week3'), true);
assert.equal(capFitsRamp(21, 'week3'), false);

// The warm-up never hands out more than the ramp step, and the gap is 3 minutes.
const status = warmupStatus([], [], new Date('2026-12-10T06:00:00Z'));
assert.ok(status.allowed <= 5);
assert.equal(limitsConfig.daily.emailCap, 5);
assert.equal(emailJson.daily.sendDelaySeconds, 180);

// 2. A bounce stops the batch, and the failed send is not counted.
const bounce = sendStop('550 5.1.1 <owner@example.com>: Recipient address rejected: User unknown');
assert.equal(bounce.stop, true);
assert.equal(bounce.kind, 'bounce');
assert.equal(bounce.markBounced, true);
assert.match(bounce.note, /not counted/);

const refusal = sendStop('AgentMail returned 403: sender refused the recipient');
assert.equal(refusal.stop, true);
assert.equal(refusal.kind, 'refusal');

// A timeout is a failure, not a bounce: the batch may go on.
assert.equal(sendStop('The operation timed out').stop, false);

// The loop rule: stop at the first stop, and count only what went out.
const attempts = ['ok', '550 5.1.1 user unknown', 'ok'];
let counted = 0;
let reason = '';
for (const answer of attempts) {
  if (answer === 'ok') {
    counted += 1;
    continue;
  }
  const verdict = sendStop(answer);
  if (verdict.stop) {
    reason = verdict.note;
    break;
  }
  counted += 1;
}
assert.equal(counted, 1);
assert.match(reason, /Bounce/);

pass('send cap: 5 a day at week one, the ramp opens 10 and 20 on evidence, and a bounce stops the batch uncounted');
