// 32. A form submit is proven only by evidence after it. One test for each of
// the four rules: a redirect to a thank-you page, a new success phrase, a
// success element that was hidden and is now shown, and no evidence at all.
import assert from 'node:assert/strict';
import { pass } from './lib/testKit';
import { judgeSubmit } from '../src/lib/forms';

const before = {
  url: 'https://example.test/contact',
  html: '<html><body><h1>Contact us</h1><form action="/contact"><input type="email" name="email"><textarea name="message"></textarea></form></body></html>',
};

// 1. A redirect to a different URL whose address or page says thanks.
const redirect = judgeSubmit(before, {
  url: 'https://example.test/thank-you',
  status: 200,
  html: '<html><body><h1>Thanks</h1><p>We will reply soon.</p></body></html>',
});
assert.equal(redirect.proven, true);
assert.equal(redirect.rule, 1);

const redirectNoAnswer = judgeSubmit(before, {
  url: 'https://example.test/contact',
  status: 200,
  html: '<html><body><h1>Contact us</h1><form action="/contact"></form></body></html>',
});
assert.equal(redirectNoAnswer.proven, false, 'the same page is never proof');
assert.equal(redirectNoAnswer.rule, 4);

// 2. A new success phrase that was not on the page before.
const newText = judgeSubmit(before, {
  url: 'https://example.test/contact',
  status: 200,
  html: '<html><body><h1>Contact us</h1><p>Thanks, we received your message.</p></body></html>',
});
assert.equal(newText.proven, true);
assert.equal(newText.rule, 2);

const oldText = judgeSubmit(
  { url: 'https://example.test/contact', html: '<p>Thanks for your message.</p>' },
  { url: 'https://example.test/contact', status: 200, html: '<p>Thanks for your message.</p>' },
);
assert.equal(oldText.proven, false, 'a phrase that was already there is not proof');
assert.equal(oldText.rule, 4);

// 3. A success element that was hidden and is now shown.
const hiddenBefore = {
  url: 'https://example.test/contact',
  html: '<div class="form-success" style="display:none"><p>Thank you, your message has been sent.</p></div><form action="/contact"><input name="email"><textarea name="message"></textarea></form>',
};
const shownAfter = judgeSubmit(hiddenBefore, {
  url: 'https://example.test/contact',
  status: 200,
  html: '<div class="form-success"><p>Thank you, your message has been sent.</p></div><form action="/contact"><input name="email"><textarea name="message"></textarea></form>',
});
assert.equal(shownAfter.proven, true);
assert.equal(shownAfter.rule, 3);

const hiddenBoth = judgeSubmit(hiddenBefore, {
  url: 'https://example.test/contact',
  status: 200,
  html: hiddenBefore.html,
});
assert.equal(hiddenBoth.proven, false, 'an element that stays hidden proves nothing');
assert.equal(hiddenBoth.rule, 4);

// 4. Anything else stays unknown, including a plain 200 and a 500.
const plain = judgeSubmit(before, { url: before.url, status: 200, html: before.html });
assert.equal(plain.proven, false);
assert.equal(plain.rule, 4);
const serverError = judgeSubmit(before, {
  url: 'https://example.test/thank-you',
  status: 500,
  html: '<h1>Sorry</h1>',
});
assert.equal(serverError.proven, false, 'a failed answer never proves delivery');
assert.equal(serverError.rule, 4);
const otherPage = judgeSubmit(before, {
  url: 'https://example.test/contact-us',
  status: 200,
  html: '<html><body><h1>Contact us</h1><p>Call us on 216 555 0100.</p></body></html>',
});
assert.equal(otherPage.proven, false, 'a redirect alone is not proof');
assert.equal(otherPage.rule, 4);

pass('form proof: redirect, new text, hidden element shown, and no evidence stays unknown');
