import type { BuildRecord, Lead } from './types';
import { offerDef } from './scoring';

const esc = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

interface Palette {
  bg: string;
  ink: string;
  accent: string;
  soft: string;
  name: string;
}

const palettes: Palette[] = [
  { bg: '#fbf7f0', ink: '#26201a', accent: '#b4502c', soft: '#f0e2d1', name: 'Clay & cream' },
  { bg: '#f4f7f4', ink: '#1c2a22', accent: '#2f6b4f', soft: '#dce9df', name: 'Pine & paper' },
  { bg: '#f6f7fb', ink: '#171c28', accent: '#2e4f8f', soft: '#dfe6f5', name: 'Harbor blue' },
  { bg: '#fbf6f7', ink: '#2a1d21', accent: '#9d3450', soft: '#f1dee4', name: 'Berry & chalk' },
  { bg: '#faf8f2', ink: '#242018', accent: '#8a6a1f', soft: '#efe6cb', name: 'Brass & linen' },
  { bg: '#f5f5f4', ink: '#1f1f1e', accent: '#4a4a46', soft: '#e6e6e3', name: 'Slate & bone' },
];

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function paletteFor(lead: Lead): Palette {
  return palettes[hash(lead.category + lead.id) % palettes.length];
}

function reviewsFor(lead: Lead): { stars: number; name: string; text: string }[] {
  const firsts = ['Dana', 'Marcus', 'Priya', 'Eileen', 'Tom', 'Renee', 'Sam', 'Nadia'];
  const h = hash(lead.id);
  return [
    {
      stars: 5,
      name: `${firsts[h % firsts.length]} R.`,
      text: `Stopped in on a Saturday and the team took their time with me. The ${lead.category} work was careful and the price was fair. I will be back.`,
    },
    {
      stars: 3,
      name: `${firsts[(h + 3) % firsts.length]} K.`,
      text: `Good work overall, but I waited longer than I expected. The person at the counter was polite and explained the delay.`,
    },
    {
      stars: 4,
      name: `${firsts[(h + 5) % firsts.length]} M.`,
      text: `Easy to find on ${(lead.address ?? lead.neighborhood).split(',')[0]} and the place was clean. Only wish they opened earlier on weekdays.`,
    },
  ];
}

export function deliverableTitle(lead: Lead, record: BuildRecord): string {
  return `${offerDef(record.kind).deliverable} — ${lead.business}`;
}

export function buildDeliverable(lead: Lead, record: BuildRecord): string {
  const def = offerDef(record.kind);
  const palette = paletteFor(lead);
  const tagline =
    record.form.detail1.trim() ||
    `A ${lead.category} in ${lead.neighborhood} that people come back to.`;
  const cta = record.form.detail2.trim() || 'Call us today';
  const prepared = new Date(record.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const phone = lead.phone ?? '';

  const shell = (title: string, inner: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { --bg:${palette.bg}; --ink:${palette.ink}; --accent:${palette.accent}; --soft:${palette.soft}; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:16px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif; }
  .wrap { max-width: 880px; margin: 0 auto; padding: 0 28px 64px; }
  .topbar { display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; font-size:12px; letter-spacing:.08em; text-transform:uppercase; padding:18px 0; border-bottom:1px solid color-mix(in srgb, var(--ink) 14%, transparent); }
  .topbar strong { font-weight:650; letter-spacing:.04em; }
  h1,h2,h3 { line-height:1.12; margin:0; letter-spacing:-.02em; }
  h1 { font-size: clamp(36px, 7vw, 62px); font-weight:750; }
  h2 { font-size: 24px; font-weight:680; }
  h3 { font-size: 17px; font-weight:650; }
  p { margin: 0 0 12px; }
  .kicker { font-size:12px; letter-spacing:.14em; text-transform:uppercase; opacity:.66; margin-bottom:14px; }
  .lede { font-size:18px; max-width:44ch; opacity:.85; }
  .btn { display:inline-block; background:var(--accent); color:#fff; text-decoration:none; padding:13px 22px; border-radius:3px; font-weight:650; letter-spacing:.01em; }
  .btn.ghost { background:transparent; color:var(--ink); border:1px solid color-mix(in srgb, var(--ink) 30%, transparent); }
  .row { display:flex; gap:12px; flex-wrap:wrap; align-items:center; }
  .grid { display:grid; gap:22px; }
  @media (min-width:700px){ .grid.two { grid-template-columns:1fr 1fr; } .grid.three { grid-template-columns:repeat(3,1fr); } }
  .box { background:#fff; border:1px solid color-mix(in srgb, var(--ink) 10%, transparent); border-radius:4px; padding:22px; }
  .soft { background:var(--soft); }
  .tag { display:inline-block; font-size:12px; letter-spacing:.08em; text-transform:uppercase; border:1px solid color-mix(in srgb, var(--ink) 22%, transparent); padding:4px 9px; border-radius:999px; margin:0 6px 6px 0; }
  .made { font-size:12px; letter-spacing:.1em; text-transform:uppercase; opacity:.62; margin:20px 0 0; }
  .foot { margin-top:44px; border-top:1px solid color-mix(in srgb, var(--ink) 14%, transparent); padding-top:18px; display:flex; justify-content:space-between; gap:14px; flex-wrap:wrap; font-size:14px; }
  .foot a { color:var(--ink); }
  .swatches { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; }
  .swatch { height:86px; border-radius:3px; display:flex; align-items:flex-end; padding:8px; font-size:10px; letter-spacing:.06em; text-transform:uppercase; }
  .review { border-top:1px solid color-mix(in srgb, var(--ink) 12%, transparent); padding:18px 0; }
  .stars { color:var(--accent); letter-spacing:2px; font-size:14px; }
  .reply { background:var(--soft); padding:14px 16px; border-radius:3px; margin-top:10px; }
  .type-sample { font-size:30px; letter-spacing:-.02em; margin:0 0 4px; }
  ul, ol { margin:0 0 12px; padding-left:20px; }
  li { margin:0 0 6px; }
  table { width:100%; border-collapse:collapse; font-size:14px; }
  th, td { text-align:left; padding:8px 8px 8px 0; border-bottom:1px solid color-mix(in srgb, var(--ink) 12%, transparent); }
  @media print { .btn { display:none; } body { background:#fff; } .wrap { padding-bottom:0; } }
</style></head>
<body><div class="wrap">
  <div class="topbar"><strong>Local Reach Workshop</strong><span>Preview · made for ${esc(lead.business)}</span></div>
  ${inner}
  <div class="foot">
    <div><strong>${esc('Corbin Sullivan')}</strong> · Local Reach Workshop<br>thatsCorbin98@gmail.com${lead.phone ? ` · ${esc(phone)}` : ''}</div>
    <div style="opacity:.7">Prepared ${esc(prepared)} for ${esc(lead.business)}, ${esc(lead.neighborhood)}.<br>This is a preview, not a live page. Prices hold for 14 days.</div>
  </div>
</div></body></html>`;

  if (record.kind === 'website') {
    const list =
      lead.category.includes('coffee') || lead.category.includes('cafe') || lead.category.includes('bakery') || lead.category.includes('diner')
        ? ['Freshly made every morning', 'Local, simple ingredients', 'Pickup and walk-ins welcome']
        : lead.category.includes('auto') || lead.category.includes('plumb') || lead.category.includes('roof') || lead.category.includes('electric')
          ? ['Clear quotes before work starts', 'Licensed and insured', 'Emergency calls returned the same day']
          : ['Friendly help from people who live here', 'Fair prices, no surprises', 'Appointments and walk-ins'];

    const inner = `
    <section style="padding:64px 0 44px">
      <div class="kicker">${esc(lead.category)} · ${esc(lead.neighborhood)}</div>
      <h1>${esc(lead.business)}</h1>
      <p class="lede" style="margin-top:18px">${esc(tagline)}</p>
      <div class="row" style="margin-top:26px">
        ${phone ? `<a class="btn" href="tel:${esc(phone)}">${esc(cta)}</a>` : `<span class="btn">${esc(cta)}</span>`}
        <span style="font-size:14px;opacity:.75">${esc(lead.address ?? lead.neighborhood)}</span>
      </div>
    </section>
    <section class="grid two" style="padding:10px 0 34px">
      <div class="box">
        <h3>What we do</h3>
        <ul style="margin-top:12px">
          ${list.map((item) => `<li>${esc(item)}</li>`).join('')}
        </ul>
      </div>
      <div class="box soft">
        <h3>Hours</h3>
        <table style="margin-top:8px">
          <tr><td>Mon – Fri</td><td>8am – 6pm</td></tr>
          <tr><td>Saturday</td><td>9am – 4pm</td></tr>
          <tr><td>Sunday</td><td>Closed</td></tr>
        </table>
        <p style="margin-top:14px;font-size:13px;opacity:.7">Sample hours in this preview. Real hours go here.</p>
      </div>
    </section>
    <section class="box" style="background:var(--ink);color:var(--bg);border:none">
      <h2>${esc(lead.neighborhood)} knows ${esc(lead.business)}.</h2>
      <p style="opacity:.8;max-width:52ch;margin-top:10px">This section repeats your top review and links to Google Maps. One clear next step on every screen.</p>
      <div class="row" style="margin-top:18px">
        <a class="btn" href="tel:${esc(phone)}">${esc(cta)}</a>
        <span style="font-size:14px;opacity:.8">${esc(phone)}</span>
      </div>
    </section>
    <p class="made">Made for ${esc(lead.business)} by Local Reach Workshop · ${esc(def.priceLabel)} one time</p>
    `;
    return shell(`${lead.business} — website preview`, inner);
  }

  if (record.kind === 'reviews') {
    const reviews = reviewsFor(lead);
    const replies = [
      `Thank you for coming in and for taking the time to write this. It means a lot to a small ${lead.category} in ${lead.neighborhood} to hear the details were handled well. We will see you next time. — ${lead.business}`,
      `Thank you for the honest note, and I am sorry about the wait. We were short on the counter that day and that is on us. If you come back, ask for the owner and we will make it right. — ${lead.business}`,
      `Thanks for the kind words and for the note about our hours. We are looking at opening earlier on weekdays. Glad the shop was easy to find. — ${lead.business}`,
    ];
    const inner = `
    <section style="padding:56px 0 30px">
      <div class="kicker">Review reply preview · ${esc(lead.neighborhood)}</div>
      <h1 style="font-size:clamp(32px,5.6vw,46px)">Three replies, written for ${esc(lead.business)}.</h1>
      <p class="lede" style="margin-top:16px">Tone: ${esc(record.form.detail1.trim() || 'warm and short')}. Each reply thanks the customer, answers the point and invites them back. No arguing, no discounts offered in public.</p>
    </section>
    <section class="box">
      ${reviews
        .map(
          (r, i) => `<div class="review">
        <div class="stars">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</div>
        <p style="margin:6px 0 4px"><strong>${esc(r.name)}</strong> <span style="opacity:.6;font-size:13px">· Google review</span></p>
        <p style="margin:0;opacity:.86">${esc(r.text)}</p>
        <div class="reply"><strong style="font-size:12px;letter-spacing:.08em;text-transform:uppercase">Owner reply</strong><p style="margin:6px 0 0">${esc(replies[i])}</p></div>
      </div>`,
        )
        .join('')}
      <p style="font-size:13px;opacity:.66;margin:18px 0 0">Sample reviews written for this preview. Real replies use the client's own review text.</p>
    </section>
    <div class="grid two" style="margin-top:22px">
      <div class="box soft"><h3>What the full pass covers</h3><ul style="margin-top:10px"><li>Every review with no owner reply</li><li>Replies written in the owner's voice</li><li>Hard reviews handled without arguing</li><li>Delivered as a copy-and-paste sheet</li></ul></div>
      <div class="box"><h3>Price</h3><p style="font-size:30px;font-weight:700;margin:8px 0 0">${esc(def.priceLabel)}</p><p style="opacity:.7">once, for the full pass</p><a class="btn" href="mailto:thatsCorbin98@gmail.com?subject=${encodeURIComponent(`Review replies for ${lead.business}`)}" style="margin-top:8px">${esc(cta)}</a></div>
    </div>
    <p class="made">Made for ${esc(lead.business)} by Local Reach Workshop</p>`;
    return shell(`${lead.business} — review replies`, inner);
  }

  if (record.kind === 'social') {
    const goal = record.form.detail1.trim() || 'steady walk-ins from the neighbourhood';
    const assets = record.form.detail2.trim() || 'phone photos of the shop and the work';
    const inner = `
    <section style="padding:56px 0 30px">
      <div class="kicker">Social plan · ${esc(def.priceLabel)} per month</div>
      <h1 style="font-size:clamp(32px,5.6vw,46px)">Two posts a week for ${esc(lead.business)}.</h1>
      <p class="lede" style="margin-top:16px">Goal: ${esc(goal)}. Photos: ${esc(assets)}.</p>
    </section>
    <div class="grid two">
      <div class="box"><h3>The three post types</h3><ol style="margin-top:10px"><li><strong>Behind the counter.</strong> A person, a process, a small detail.</li><li><strong>What we make.</strong> Close photo, plain price, no filter.</li><li><strong>Neighbourhood note.</strong> Local events, weather, a thank-you.</li></ol></div>
      <div class="box soft"><h3>Weekly rhythm</h3><table style="margin-top:8px"><tr><td>Tue</td><td>Behind the counter</td></tr><tr><td>Thu</td><td>What we make</td></tr><tr><td>Fri</td><td>Story: weekend hours</td></tr><tr><td>Sat</td><td>Reply to every comment</td></tr></table></div>
    </div>
    <div class="box" style="margin-top:22px">
      <h3>First month, week by week</h3>
      <table style="margin-top:10px">
        <tr><th>Week</th><th>Posts</th><th>Extra</th></tr>
        <tr><td>1</td><td>Counter + product</td><td>Clean profile, hours, link, cover photo</td></tr>
        <tr><td>2</td><td>Product + neighbour</td><td>Three Google photos added</td></tr>
        <tr><td>3</td><td>Counter + product</td><td>Ask five regulars for a review</td></tr>
        <tr><td>4</td><td>Neighbour + thank-you</td><td>Month report: reach, saves, messages</td></tr>
      </table>
    </div>
    <div class="grid two" style="margin-top:22px">
      <div class="box soft"><h3>What I need from you</h3><ul style="margin-top:8px"><li>Ten phone photos a month</li><li>Access to the account, or posts sent to you</li><li>A yes or no on each post within a day</li></ul></div>
      <div class="box"><h3>What it costs</h3><p style="font-size:30px;font-weight:700;margin:8px 0 0">${esc(def.priceLabel)}<span style="font-size:15px;font-weight:400"> / month</span></p><p style="opacity:.7">Cancel with two weeks notice.</p><a class="btn" href="mailto:thatsCorbin98@gmail.com?subject=${encodeURIComponent(`Social plan for ${lead.business}`)}">${esc(cta)}</a></div>
    </div>
    <p class="made">Made for ${esc(lead.business)} by Local Reach Workshop</p>`;
    return shell(`${lead.business} — social plan`, inner);
  }

  const inner = `
  <section style="padding:56px 0 30px">
    <div class="kicker">Design sheet · from ${esc(def.priceLabel)}</div>
    <h1 style="font-size:clamp(32px,5.6vw,46px)">A cleaner look for ${esc(lead.business)}.</h1>
    <p class="lede" style="margin-top:16px">${esc(record.form.detail1.trim() || 'Friendly, local and easy to read at a distance.')}</p>
  </section>
  <div class="box">
    <h3>Colour set — ${esc(palette.name)}</h3>
    <div class="swatches" style="margin-top:12px">
      <div class="swatch" style="background:${palette.ink};color:${palette.bg}">${palette.ink}</div>
      <div class="swatch" style="background:${palette.accent};color:#fff">${palette.accent}</div>
      <div class="swatch" style="background:${palette.soft};color:${palette.ink}">${palette.soft}</div>
      <div class="swatch" style="background:${palette.bg};color:${palette.ink};border:1px solid #ddd">${palette.bg}</div>
    </div>
  </div>
  <div class="grid two" style="margin-top:22px">
    <div class="box">
      <h3>Type</h3>
      <p class="type-sample" style="margin-top:14px;font-weight:750">${esc(lead.business)}</p>
      <p style="opacity:.7">Headlines: a strong grotesque, tight spacing.<br>Body: the same family at 16–18px.<br>Sign and menu: heavy weight, all caps for short lines only.</p>
    </div>
    <div class="box soft">
      <h3>Logo direction</h3>
      <div style="border:1px solid color-mix(in srgb, var(--ink) 20%, transparent);border-radius:3px;padding:22px;margin-top:12px;text-align:center;background:#fff">
        <div style="font-size:11px;letter-spacing:.24em;text-transform:uppercase;opacity:.6">${esc(lead.category)} · ${esc(lead.neighborhood)}</div>
        <div style="font-size:26px;font-weight:750;letter-spacing:-.02em;margin-top:6px">${esc(lead.business)}</div>
        <div style="height:3px;width:44px;background:var(--accent);margin:12px auto 0"></div>
      </div>
      <p style="font-size:13px;opacity:.7;margin-top:10px">Simple wordmark. No clip art. Works in one colour on a window.</p>
    </div>
  </div>
  <div class="box" style="margin-top:22px">
    <h3>Where it goes first</h3>
    <p style="margin-top:8px">${esc(record.form.detail2.trim() || 'Window sign, menu board and social profile.')}</p>
    <table style="margin-top:10px"><tr><th>Item</th><th>Size</th><th>Format</th></tr><tr><td>Window sign</td><td>24 × 18 in</td><td>Print PDF</td></tr><tr><td>Menu board</td><td>11 × 17 in</td><td>Print PDF</td></tr><tr><td>Post template</td><td>1080 × 1080</td><td>PNG + editable</td></tr><tr><td>Google profile mark</td><td>720 × 720</td><td>PNG</td></tr></table>
  </div>
  <p class="made">Made for ${esc(lead.business)} by Local Reach Workshop · from ${esc(def.priceLabel)}</p>`;
  return shell(`${lead.business} — design sheet`, inner);
}
