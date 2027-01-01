// Money — the page. Pure logic lives in lib/ and is tested there; this file
// draws views and turns taps into ledger changes.
import { fmt, parseAmount, SYMBOL } from './lib/amounts.js';
import { todayISO, monthOf, addMonths, monthName, longDate, daysInMonth } from './lib/dates.js';
import { toGBP, latestRate, fetchRates, mergeRates } from './lib/fx.js';
import { parseStatement, prepareImport, matchAccount, maskAccount } from './lib/importer.js';
import { classify, ruleFromTransaction } from './lib/rules.js';
import { findTransferPairs } from './lib/transfers.js';
import { budgetMonth, bucketState, monthActivity } from './lib/buckets.js';
import { RHYTHMS, rhythmOf, rhythmGroups, glanceRow, linesReach, leftToSpend, spendByDay, samePoint } from './lib/glance.js';
import { matchReceipt, splitsFromReceipt, receiptCheck } from './lib/receipts.js';
import { balances, RENOVATIONS, byOwner, spendByBucket, businessByMonth, budgetBase, heldForOthers, spendingSplit, moneyIn } from './lib/summary.js';
import { projectReport, projectCurrency, upsertItem, removeItem, moveLines } from './lib/projects.js';
import { billDates, dueAhead, setAside, splitBills, billsSeen, REPEATS, REPEAT_NAMES } from './lib/bills.js';
import { SUB_REPEATS, nextPayment, subState, subTotals, subPayments, chargedSince, findSubs, subHint, safeUrl } from './lib/subs.js';
import { pots, EVERY } from './lib/pots.js';
import { PEOPLE, SCOPES } from './lib/seed.js';
import * as store from './lib/store.js';

let L, WHERE = 'device';
const ui = { view: 'overview', month: monthOf(todayISO()), q: '', acc: '', who: '', scope: '', bucket: '', reviewOnly: false, year: new Date().getFullYear(), pending: [] };
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const fxo = () => ({ rates: L.settings.rates, mode: L.settings.fxMode });
const acct = (id) => L.accounts.find((a) => a.id === id);
const bucket = (id) => L.buckets.find((b) => b.id === id);
const person = (id) => PEOPLE.find((p) => p.id === id) || PEOPLE[2];

// ---------- icons: one set, 1.75 stroke ----------
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  review: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9',
  budget: 'M4 7h16M4 12h16M4 17h10M18 15v6M15 18h6',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  pots: 'M4 9h16M6 9l1 11h10l1-11M8 9V6a4 4 0 0 1 8 0v3',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  receipt: 'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4',
  france: 'M4 21V4M4 4h10l-1 4h7l-2 7h-9l1-4H4',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  close: 'M6 6l12 12M18 6 6 18', left: 'M15 18l-6-6 6-6', right: 'M9 18l6-6-6-6',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01', warn: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  check: 'M20 6 9 17l-5-5', plus: 'M12 5v14M5 12h14', trash: 'M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15',
  tool: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z',
  family: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.1a4 4 0 0 1 0 7.8M22 21v-1a6 6 0 0 0-4-5.7',
  calendar: 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01',
  repeat: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
};
const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n]}"/></svg>`;

// ---------- money display: original first, sterling beneath ----------
function amt(minor, currency = 'GBP', date, { sign = false, cls = '' } = {}) {
  const show = L.settings.show;
  const gbp = currency === 'GBP' ? null : toGBP(minor, currency, { ...fxo(), date });
  const o = fmt(minor, currency, { sign }), g = gbp == null ? null : fmt(gbp, 'GBP', { sign });
  const tone = minor > 0 ? 't-pos' : '';
  if (currency === 'GBP') return `<span class="t-amt ${cls}"><span class="t-orig ${tone}">${o}</span></span>`;
  if (show === 'gbp' && g) return `<span class="t-amt ${cls}" title="${o}"><span class="t-orig ${tone}">${g}</span><span class="t-gbp">${o}</span></span>`;
  if (show === 'orig' || !g) return `<span class="t-amt ${cls}" title="${g ? '≈ ' + g : 'No exchange rate yet'}"><span class="t-orig ${tone}">${o}</span></span>`;
  return `<span class="t-amt ${cls}"><span class="t-orig ${tone}">${o}</span><span class="t-gbp">≈ ${g}</span></span>`;
}
const gbpStr = (minor, opts) => fmt(minor, 'GBP', opts);
const who = (id) => { const p = person(id); return `<span class="t-who" data-who="${p.id}"><i>${p.short}</i>${p.name}</span>`; };
const scopeTag = (s) => s === 'business' ? '<span class="t-tag">Gîte business</span>' : s === 'holiday' ? '<span class="t-tag t-warn">France holiday</span>' : '';

// ---------- persistence ----------
async function commit(changes, msg, undo) {
  try { WHERE = await store.save(L, changes); }
  catch (e) { toast('Saved on this device; the server did not answer.'); console.error(e); }
  if (msg) toast(msg, undo);
  render();
}

// ---------- navigation ----------
const VIEWS = [
  ['overview', 'Overview', 'home'], ['pots', 'Pots', 'pots'], ['review', 'To review', 'review'], ['budget', 'Buckets', 'budget'], ['txns', 'Transactions', 'list'],
  ['import', 'Import', 'upload'], ['receipts', 'Receipts', 'receipt'], ['projects', 'Projects', 'tool'], ['bills', 'Bills', 'calendar'], ['subs', 'Subscriptions', 'repeat'], ['family', 'Family', 'family'], ['france', 'France', 'france'], ['settings', 'Settings', 'settings'],
];
const PHONE = ['overview', 'review', 'budget', 'txns', 'more'];
function nav() {
  const n = L.txns.filter((t) => t.status === 'review').length;
  const badge = (id) => (id === 'review' && n ? `<span class="t-badge" aria-label="${n} to review">${n > 99 ? '99+' : n}</span>` : '');
  $('#rail').innerHTML = `<div class="t-brand">Money</div>` + VIEWS.map(([id, l, i]) => `<a href="#${id}" ${ui.view === id ? 'aria-current="page"' : ''}>${icon(i)}${l}${badge(id)}</a>`).join('');
  const moreOn = ['pots', 'import', 'receipts', 'projects', 'bills', 'subs', 'family', 'france', 'settings', 'more'].includes(ui.view);
  $('#tabs').innerHTML = PHONE.map((id) => {
    const v = VIEWS.find((x) => x[0] === id) || ['more', 'More', 'more'];
    const cur = id === 'more' ? moreOn : ui.view === id;
    return `<a class="t-tab" href="#${id}" ${cur ? 'aria-current="page"' : ''}>${icon(v[2])}${id === 'review' ? 'Review' : id === 'txns' ? 'Spending' : id === 'budget' ? 'Buckets' : v[1]}${badge(id)}</a>`;
  }).join('');
}
window.addEventListener('hashchange', () => { ui.view = location.hash.slice(1) || 'overview'; render(); $('#main').focus({ preventScroll: true }); window.scrollTo(0, 0); });

function render() {
  nav();
  const v = { overview, pots: potsView, review, budget, txns, import: importView, receipts, projects, bills, subs, family, france, settings, more }[ui.view] || overview;
  $('#main').innerHTML = v();
  after[ui.view]?.();
}
const after = {};

function appbar(title, extra = '') { return `<header class="t-appbar"><h1>${title}</h1>${extra}</header>`; }
function monthNav() {
  return `<div class="m-month"><button class="t-icon-btn" data-act="month" data-d="-1" aria-label="Previous month">${icon('left')}</button><strong>${monthName(ui.month)}</strong><button class="t-icon-btn" data-act="month" data-d="1" aria-label="Next month">${icon('right')}</button></div>`;
}
function showSeg() {
  const s = L.settings.show;
  return `<div class="t-seg" role="group" aria-label="Show amounts">${[['both', 'Both'], ['orig', 'Original'], ['gbp', 'Sterling']].map(([k, l]) => `<button data-act="show" data-v="${k}" aria-pressed="${s === k}">${l}</button>`).join('')}</div>`;
}

// ---------- overview ----------
// The family look (30 Dec 2026): what is left and per day first, then this
// month beside the ones before, the three groups, the buckets that need a look
// and the bills. Totals, accounts and projects follow.
const pounds = (minor) => (minor < 0 ? '−' : '') + '£' + Math.round(Math.abs(minor) / 100).toLocaleString('en-GB');
const share = (r) => (r.had > 0 ? Math.max(0, Math.min(100, (r.spent / r.had) * 100)) : r.spent > 0 ? 100 : 0);
const monthWord = (m) => monthName(m).split(' ')[0];
const meter = (r, label) => `<div class="t-meter" ${r.left < 0 ? 'data-state="over"' : ''} role="img" aria-label="${label}: ${pounds(r.spent)} spent of ${pounds(r.had)}"><span style="width:${share(r)}%"></span></div>`;
function monthFigures() {
  const fx = fxo(), today = todayISO(), reach = linesReach(L.txns, L.accounts);
  const b = budgetMonth({ txns: L.txns, buckets: L.buckets, allocations: L.allocations, month: ui.month, fx, ...budgetBase(L.accounts, L.txns, fx) });
  return { fx, today, reach, b, split: spendingSplit(L.txns, L.buckets, ui.month, fx, L.projects), ...rhythmGroups(b.rows), left: leftToSpend({ budget: b, today, reach }) };
}
// One bucket on one line. Red, and the word, only when it is overspent.
const glanceLine = (r) => `<li><button type="button" class="t-glance-row" data-act="open-bucket" data-id="${r.bucket.id}"><span class="t-glance-name">${esc(r.bucket.name)}${r.available < 0 ? `<small>Overspent by ${pounds(-r.available)}</small>` : ''}</span><b>${pounds(r.spent)}</b>${meter({ ...r, left: r.available }, esc(r.bucket.name))}<i>${pounds(r.had)}</i></button></li>`;
const glanceKey = '<div class="t-glance-row t-glance-key" aria-hidden="true"><span></span><b>Spent</b><span></span><i>Budget</i></div>';

function leftPanel(f) {
  const l = f.left, mon = monthWord(ui.month), reach = f.reach ? longDate(f.reach) : '';
  if (l.unset) return `<section class="t-panel t-hero" data-wash="teal"><span class="t-label">Left for everyday spending</span><p class="m-line1">${mon} has no amounts yet.</p><p class="t-sub">Give your flexible buckets an amount and this shows what is left, and what that is per day.${l.noLines && reach ? ` The bank lines stop at ${reach}.` : ''}</p><div class="t-actions m-top-gap"><button class="t-btn t-btn-primary" data-act="set-amounts">Set ${mon}’s amounts</button></div></section>`;
  const days = `${l.days} day${l.days === 1 ? '' : 's'} to go`;
  const line = l.left < 0 ? `More than the flexible buckets had${l.when === 'now' ? `, ${days}` : ''}`
    : l.perDay != null ? `${days}, ${l.perDay < 100 ? gbpStr(l.perDay) : pounds(Math.floor(l.perDay / 100) * 100)} a day`
    : l.when === 'now' ? days : l.when === 'past' ? `At the end of ${mon}` : `Set aside for ${mon}`;
  const note = l.noLines ? `No ${mon} bank lines yet${reach ? `: they stop at ${reach}` : ''}, so nothing has been taken off.` : l.when === 'now' && reach && f.reach < f.today ? `Counted to ${reach}, where the bank lines stop.` : '';
  return `<section class="t-panel t-hero" data-wash="teal"><span class="t-label">${l.left < 0 ? 'Overspent' : 'Left'} for everyday spending</span><span class="t-value ${l.left < 0 ? 't-over' : ''}">${gbpStr(Math.abs(l.left))}</span><p class="m-line1">${line}</p>${meter({ spent: l.spent, had: l.had, left: l.left }, 'Flexible buckets')}<p class="m-line2">${gbpStr(l.spent + (f.b.unbucketed || 0))} spent of ${gbpStr(l.had)} in your flexible buckets${f.b.unbucketed ? `, and ${gbpStr(-f.b.unbucketed)} with no bucket yet` : ''}.${note ? ` ${note}` : ''}</p>${l.noLines ? `<div class="t-actions m-top-gap"><a class="t-btn t-btn-secondary" href="#import">${icon('upload')}Import a statement</a></div>` : ''}</section>`;
}
function comparePanel(f) {
  const p = samePoint(L.txns, L.buckets, ui.month, f.fx, { today: f.today, reach: f.reach, projects: L.projects }), mon = monthWord(ui.month), prev = monthWord(addMonths(ui.month, -1));
  const max = Math.max(1, ...p.months.map((m) => m.value)), at = `${p.day} ${monthName(addMonths(ui.month, -1)).slice(0, 3)}`;
  const say = !p.day ? (f.left.when === 'future' ? 'This month hasn’t started.' : `No bank lines for ${mon} yet.`) : p.diff == null ? '' : Math.abs(p.diff) < 100 ? `The same as ${p.whole ? `in ${prev}` : `by ${at}`}` : `${pounds(Math.abs(p.diff))} ${p.diff > 0 ? 'more' : 'less'} than ${p.whole ? `in ${prev}` : `by ${at}`}`;
  return `<section class="t-panel t-hero"><span class="t-label">Regular spending in ${mon}${p.day && !p.whole ? ' so far' : ''}</span><span class="t-value">${p.day ? gbpStr(p.value) : '–'}</span><p class="m-line1">${say}</p>
    ${p.day ? `<div class="t-cols">${p.months.map((m, i) => `<div class="t-col" ${i === 2 ? 'data-now' : ''}><div><span style="height:${Math.max(0, (m.value / max) * 100)}%"></span></div>${pounds(m.value)}<span class="t-small">${monthName(m.month).slice(0, 3)}</span></div>`).join('')}</div>` : ''}
    <p class="m-line2">${p.day && !p.whole ? `Each month counted to day ${p.day}. ` : ''}Jersey living and holidays. The gîtes are not in it.</p>
    <a class="m-apart" href="#projects"><span>Renovations in ${mon}<small>Kept apart from the figure above</small></span><b>${gbpStr(f.split.renovations)}</b></a>
    <details class="m-more" id="pace-more"><summary>Day by day</summary><div class="m-chartbox" id="pace"></div></details></section>`;
}
function groupsPanel(f) {
  return `<section class="t-panel" data-wash="blue"><div class="t-panel-head"><h2>${monthWord(ui.month)}’s buckets</h2><a class="t-btn t-btn-quiet t-btn-sm" href="#budget">All buckets</a></div>
    ${f.groups.map((g) => `<a class="m-group" href="#budget"><span>${g.name}<span>${pounds(g.spent)} of ${pounds(g.had)}</span></span>${meter(g, g.name)}</a>`).join('')}
    ${f.renovations && (f.renovations.spent || f.renovations.had) ? `<p class="m-line2">Renovations are kept apart: <span class="t-num">${pounds(f.renovations.spent)} of ${pounds(f.renovations.had)}</span>.</p>` : ''}
    <p class="m-line2">Ready to assign: <strong class="t-num ${f.b.readyToAssign < 0 ? 't-over' : ''}">${gbpStr(f.b.readyToAssign)}</strong>. ${f.b.readyToAssign < 0 ? 'More has been given to buckets or overspent than has come in.' : 'NatWest money not yet given to a bucket.'}</p></section>`;
}
function overview() {
  if (!L.txns.length) return appbar('Overview') + `<section class="t-panel t-empty"><h3>Nothing here yet</h3><p>Download a statement from NatWest International or CMB (OFX, QIF or CSV) and bring it in.</p><div class="t-actions"><a class="t-btn t-btn-primary" href="#import">${icon('upload')}Import a statement</a></div></section>`;
  const f = monthFigures(), { fx, b } = f;
  const bal = balances(L.accounts, L.txns, fx);
  const owners = byOwner(L.txns, ui.month, fx, L.buckets, L.projects);
  const n = L.txns.filter((t) => t.status === 'review').length;
  const rate = latestRate(L.settings.rates, 'EUR');
  const flagged = b.rows.filter((r) => (rhythmOf(r.bucket) || r.bucket.id === RENOVATIONS) && ['over', 'under'].includes(bucketState(r))).sort((a, c) => a.available - c.available).slice(0, 6).map(glanceRow);
  const proj = L.projects.filter((p) => !p.done && !isFamily(p)).map((p) => projectReport(p, L.txns, fxo()));
  // The two banks side by side (Stewart, 25 Nov 2026): sterling at NatWest, and
  // the French accounts in pounds so the two can be read together.
  const gbpAcc = bal.rows.filter((r) => r.account.currency === 'GBP'), eurAcc = bal.rows.filter((r) => r.account.currency !== 'GBP');
  const sum = (rs, k) => rs.reduce((s, r) => s + (r[k] || 0), 0);
  const eurUnset = eurAcc.filter((r) => !r.account.anchor).length;
  // Sterling: our own cash (Stewart, 25 Nov 2026). The loan is left out (it is
  // being paid off) and so is money held for someone else.
  const gbpCash = gbpAcc.filter((r) => r.account.kind !== 'loan');
  const held = heldForOthers(new Set(gbpCash.map((r) => r.account.id)), L.txns, L.buckets);
  // Where the month's money went (Stewart, 25 Nov 2026): Jersey living and
  // holidays make the headline; renovations and the gîtes sit beside them.
  const split = f.split, mon = monthWord(ui.month);
  // Money in, the other side of it (Stewart, 25 Nov 2026). The gîtes' yearly
  // figures live in the bookings app, so the Overview shows only this month.
  const inc = moneyIn(L.txns, L.accounts, L.buckets, ui.month, { ...fx, mode: 'day' });
  const part = (label, v, note, href, link) => `<div class="t-stat"><span class="t-small t-muted">${label}</span><span class="t-value">${gbpStr(v)}</span><span class="t-xs t-faint">${note}</span>${href ? `<a class="t-small" href="${href}">${link}</a>` : ''}</div>`;
  const joint = L.settings.jointView === 'half';
  const ow = joint ? { stewart: owners.stewart + owners.joint / 2, trisha: owners.trisha + owners.joint / 2 } : owners;
  const owMax = Math.max(1, ...Object.values(ow));
  return appbar('Overview', monthNav()) + `
  ${ui.month === f.today.slice(0, 7) ? potsPanel() : ''}
  <div class="m-cols">
    <div class="m-stack">
      ${leftPanel(f)}
      ${groupsPanel(f)}
      ${flagged.length ? `<section class="t-panel"><div class="t-panel-head"><h2>Buckets to look at</h2></div>${glanceKey}<ul class="t-glance">${flagged.map(glanceLine).join('')}</ul></section>` : ''}
      ${n ? `<section class="t-panel" data-wash="violet"><a class="m-golink" href="#review"><span><strong>To review</strong><small>${n} payment${n === 1 ? '' : 's'}: check the bucket and whose it was</small></span>${icon('right')}</a></section>` : ''}
    </div>
    <div class="m-stack">
      ${comparePanel(f)}
      ${billsPanel()}
    </div>
  </div>
  <section class="t-panel m-top-gap m-inout"><div class="t-panel-head"><h2>Where ${mon}’s money went</h2><span class="t-small t-muted">In pounds, refunds taken off</span></div>
    <div class="m-split4">
      ${part('Jersey living', split.jersey, 'Bills, food, the car, the children and everyday spending.', '#budget', 'Buckets')}
      ${part('Holidays', split.holiday, 'Trips away, and spending in France on holiday dates.', '', '')}
      ${part('Renovations', split.renovations, 'Work on the house, by project.', '#projects', 'Projects')}
      ${part('Gîte business', split.business, 'Costs of the gîtes, from either bank.', '#france', 'France')}
    </div></section>
  <section class="t-panel m-top-gap m-inout"><div class="t-panel-head"><h2>Money in, ${mon}</h2><span class="t-small t-muted">In pounds, refunds and our own transfers left out</span></div>
    <div class="m-split4">
      ${part('Jersey income', inc.jersey, 'Salary, Social Security, interest and money from family.', '', '')}
      ${part('Gîte bookings', inc.gites, inc.gitesEUR ? `${fmt(inc.gitesEUR, 'EUR')} at the rate on each day.` : 'Bookings paid into the French accounts.', '#france', 'France')}
      ${part('Loans', inc.loans, 'Money borrowed into our accounts.', '', '')}
      ${part('All money in', inc.jersey + inc.gites + inc.loans, 'Everything above together.', '', '')}
    </div></section>
  <div class="m-cols m-top-gap">
    <div class="m-stack">
      <section class="t-panel" data-wash="blue"><div class="t-hero"><h2>All accounts in pounds</h2><span class="t-value">${gbpStr(sum(gbpCash, 'native') - held + sum(eurAcc, 'gbp'))}</span><span class="t-sub">${rate ? `€1 = £${rate.rate.toFixed(4)}, ${L.settings.fxMode === 'today' ? 'today’s rate' : 'rate on each day'} (${longDate(rate.date)}).` : 'No euro rate yet: euro accounts left out.'}</span></div>
        <div class="t-grid t-2 m-top-gap">
          ${part('Sterling accounts', sum(gbpCash, 'native') - held, `NatWest, ${gbpCash.length} account${gbpCash.length === 1 ? '' : 's'}${held > 0 ? `, less ${gbpStr(held)} held for our daughter` : ''}. The loan isn’t counted.`, '', '')}
          ${part('French accounts', sum(eurAcc, 'gbp'), `${eurAcc.length ? `CMB, ${fmt(sum(eurAcc, 'native'), 'EUR')} at the same rate. Not in Ready to assign until it moves to NatWest.` : 'No French accounts yet.'}${eurUnset ? ` <a href="#settings">${eurUnset === 1 ? 'One balance is' : `${eurUnset} balances are`} not set yet</a>, so this is only the lines brought in.` : ''}`, '', '')}
        </div></section>
      <section class="t-panel"><div class="t-panel-head m-wrap"><h2>Accounts</h2>${showSeg()}</div>
        <ul class="t-list">${bal.rows.map((r) => `<li class="t-row"><div><div class="t-main-line">${esc(r.account.name)}</div><div class="t-meta">${esc(r.account.bank || '')} ${r.account.number_tail ? '••' + esc(r.account.number_tail) : ''} · ${who(r.account.owner)} ${scopeTag(r.account.scope)} ${r.account.anchor ? '' : '<a class="t-tag t-warn" href="#settings" title="The bank file gave no balance. Enter it once in Settings and it stays right.">Balance not set</a>'}</div></div>${amt(r.native, r.account.currency)}</li>`).join('')}</ul></section>
    </div>
    <div class="m-stack">
      <section class="t-panel" data-wash="violet"><div class="t-panel-head m-wrap"><h2>Whose spending</h2><div class="t-seg" role="group" aria-label="Joint spending"><button data-act="joint" data-v="whole" aria-pressed="${!joint}">Joint apart</button><button data-act="joint" data-v="half" aria-pressed="${joint}">Joint halved</button></div></div>
        ${Object.entries(ow).map(([k, v]) => `<div class="t-bar-row">${who(k)}<span class="t-num">${gbpStr(v)}</span><div class="t-bar"><span style="width:${(v / owMax) * 100}%;background:var(--${k})"></span></div></div>`).join('')}
        <p class="t-xs t-faint">Regular spending this month, holidays included. Renovations are left out. Gîte business costs are on the France page.</p></section>
      <section class="t-panel"><div class="t-panel-head"><h2>Projects</h2><a class="t-btn t-btn-quiet t-btn-sm" href="#projects">All projects</a></div>
        ${proj.length ? proj.map((r) => `<div class="t-bar-row"><span class="t-main-line">${esc(r.project.name)}</span><span class="t-num t-small">${gbpStr(r.paidGBP)}${r.estimate ? ` of ${gbpStr(r.estimateGBP)}` : ''}</span><div class="t-bar"><span style="width:${r.estimate ? Math.min(100, (r.paid / r.estimate) * 100) : 0}%;background:var(--${r.state === 'over' ? 'fail' : 'mark'})"></span></div></div>`).join('') + `<p class="t-xs t-faint">Paid so far against the estimate, in pounds${proj.some((r) => r.currency !== 'GBP') ? '; euro estimates at today’s rate' : ''}.</p>` : '<p class="t-muted t-small">No projects on the go.</p>'}</section>
    </div>
  </div>`;
}
// ---------- three pots (1 Jan 2027) ----------
// What each pot holds, what it is for and whether it is enough (Stewart). The
// figures are lib/pots.js; they are always as of now, whatever month is shown.
const potFigures = () => pots(L, { today: todayISO(), fx: { ...fxo(), mode: 'today' } });
const joinWords = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const eurShown = (m) => (L.settings.show === 'gbp' ? gbpStr(toGBP(m, 'EUR', fxo())) : fmt(m, 'EUR'));
const stepName = (s, short) => (s.kind === 'work' ? `${s.name || s.project.name}${short && s.name ? ' of the work' : ''}` : s.kind === 'bills' ? (short ? 'the bills' : 'French bills') : short ? 'repairs and trips' : 'Repairs, supplies and trips');
const potTag = (ok, yes, no) => `<span class="t-tag ${ok ? 't-ok' : 't-warn'}">${ok ? yes : no}</span>`;
function franceSay(f) {
  const due = f.steps.filter((s) => s.kind !== 'other'), broke = due.find((s) => s.after < 0), met = broke ? due.slice(0, due.indexOf(broke)) : due;
  if (!due.length) return { ok: true, tag: 'Nothing due', text: 'No French work or bills to cover yet.' };
  const names = joinWords(met.map((s) => stepName(s, true)));
  if (!broke) return { ok: true, tag: 'Enough', text: `Covers ${names}, with ${eurShown(met.at(-1).after)} over.` };
  return { ok: false, tag: met.length ? 'Not enough for all' : 'Not enough', text: met.length ? `Covers ${names}. ${eurShown(-broke.after)} short once ${stepName(broke, true)} is added.` : `${eurShown(-broke.after)} short of ${stepName(broke, true)}.` };
}
function householdSay(h) {
  if (!h.income.length) return { ok: false, tag: 'Income not set', text: 'Add the money that comes in, to see if it covers the month.' };
  if (!h.budgetMonth) return { ok: false, tag: 'No amounts set', text: 'Give your buckets amounts, to see if the income covers them.' };
  const wait = joinWords(h.waiting.map((i) => esc(i.source.name)));
  if (h.gap >= 0) return h.gapWithout < 0 ? { ok: false, tag: `Depends on ${wait}`, text: `${gbpStr(h.gap)} a month over, once “${wait}” arrives. Until then, ${gbpStr(-h.gapWithout)} a month short.` } : { ok: true, tag: 'Covered', text: `Income covers the month’s budget, with ${gbpStr(h.gap)} over.` };
  return { ok: false, tag: 'Short', text: `${gbpStr(-h.gap)} a month short. The gap comes out of renovations.` };
}
function renoSay(r) {
  if (!r.need) return { ok: true, tag: 'No estimates', text: 'No estimates left to pay. Add them on Projects to see if this is enough.' };
  if (r.now >= 0) return { ok: true, tag: 'Enough', text: `Covers every estimate so far, with ${gbpStr(r.now)} over.` };
  if (r.toCome && r.later >= 0) return { ok: false, tag: 'Needs the loan', text: `${gbpStr(-r.now)} short today. Once the rest of the loan is here, ${gbpStr(r.later)} over.` };
  return { ok: false, tag: 'Short', text: `${gbpStr(-(r.toCome ? r.later : r.now))} short of the estimates${r.toCome ? ', even with the rest of the loan' : ''}.` };
}
const POTS = (p) => [['france', 'France', 'blue', p.france.gbp, franceSay(p.france)], ['household', 'Household', 'teal', p.household.holds, householdSay(p.household)], ['renovations', 'Renovations', 'sand', p.renovations.holds, renoSay(p.renovations)]];
const potsBar = (p) => { const t = POTS(p).map((x) => Math.max(0, x[3])), all = Math.max(1, t.reduce((a, b) => a + b, 0)); return `<div class="m-potbar" role="img" aria-label="${POTS(p).map((x) => `${x[1]} ${pounds(x[3])}`).join(', ')}">${POTS(p).map((x, i) => `<span style="width:${(t[i] / all) * 100}%;background:var(--${x[2]})"></span>`).join('')}</div>`; };
function potsPanel() {
  const p = potFigures();
  return `<section class="t-panel m-potsum"><div class="t-panel-head"><h2>Your three pots</h2><a class="t-btn t-btn-quiet t-btn-sm" href="#pots">See each pot</a></div>${potsBar(p)}
    <div class="m-potkeys">${POTS(p).map(([, name, hue, v, say]) => `<a href="#pots" class="m-potkey"><i style="background:var(--${hue})"></i><span><strong>${name}</strong><small>${say.text}</small></span><b>${pounds(v)}</b></a>`).join('')}</div></section>`;
}
const potRow = (name, meta, value, x = '') => `<li class="t-row ${x ? 't-clickable' : ''}" ${x}><div><div class="t-main-line m-wrapline">${name}</div>${meta ? `<div class="t-meta">${meta}</div>` : ''}</div>${value}</li>`;
const plain = (m) => `<span class="t-num">${gbpStr(m)}</span>`;
function potsView() {
  const p = potFigures(), f = p.france, h = p.household, r = p.renovations, [fs, hs, rs] = [franceSay(f), householdSay(h), renoSay(r)];
  const head = (title, wash, value, under, what, say) => `<section class="t-panel" data-wash="${wash}"><div class="t-hero"><div class="m-pothead"><h2>${title}</h2>${potTag(say.ok, say.tag, say.tag)}</div><span class="t-value">${value}</span>${under}<p class="t-sub">${what}</p><p class="m-line1">${say.text}</p></div>`;
  const month = monthWord(h.budgetMonth || todayISO().slice(0, 7)), to = longDate(f.to), billNames = Object.entries(f.bills).sort((a, b) => b[1] - a[1]).map(([id]) => esc((bucket(id)?.name || id).replace(/^Gîte /, '').toLowerCase().replace('urssaf', 'URSSAF').replace('french', 'French')));
  const meta = (s) => s.kind === 'work' ? `${s.name ? esc(s.project.name) + ' ' : ''}<span class="t-tag">${s.rough ? 'Rough figure' : 'Estimate'}</span>` : s.kind === 'bills' ? `To ${to}: ${joinWords(billNames)} <span class="t-tag">Last year’s amounts</span>` : `To ${to}. These can wait <span class="t-tag">Last year’s amounts</span>`;
  const after = (s) => `<span class="m-after" ${s.after < 0 ? 'data-short' : ''}>${s.after < 0 ? `${eurShown(-s.after)} short` : `Leaves ${eurShown(s.after)}`}</span>`;
  const inMeta = (i) => i.source.every === 'year' ? `${gbpStr(i.amount)} a year, spread over 12 months ${i.arrived ? `<span class="t-tag t-ok">Came ${shortDate(i.arrived.date)}</span>` : `<span class="t-tag t-warn">${todayISO().slice(0, 4)}’s not here yet</span>${i.last ? ` Last came ${longDate(i.last.date)}` : ''}`}`
    : `${i.source.every === '4weeks' ? `${gbpStr(i.amount)} every four weeks` : EVERY[i.source.every] || ''}${i.last ? ` · last came ${longDate(i.last.date)}` : ' <span class="t-tag">Not seen in the bank lines</span>'}`;
  return appbar('Pots', showSeg()) + `
  <section class="t-panel t-hero"><span class="t-label">All your money</span><span class="t-value">${gbpStr(p.total)}</span><p class="t-sub">As far as the bank lines reach. Loans you owe aren’t taken off.</p>${potsBar(p)}
    <p class="m-potlegend">${POTS(p).map(([, n, hue, v]) => `<span><i style="background:var(--${hue})"></i>${n} <b>${gbpStr(v)}</b></span>`).join('')}</p></section>
  <div class="m-pots m-top-gap">
  ${head('France', 'blue', L.settings.show === 'gbp' ? gbpStr(f.gbp) : fmt(f.holds, 'EUR'), L.settings.show === 'both' ? `<span class="t-sub">≈ ${gbpStr(f.gbp)}</span>` : '', 'Everything in the CMB accounts: for the electrics and the French bills to come.', fs)}
    <h3 class="m-sub-h">What it has to cover</h3>
    <ul class="t-list">${f.steps.map((s) => potRow(esc(stepName(s)), meta(s), `<span class="m-potamt">${amt(-s.amount, 'EUR')}${after(s)}</span>`)).join('') || '<li class="t-muted t-small">Nothing yet.</li>'}</ul>
    ${f.unpriced.length ? `<p class="m-line2">Not priced, so not counted: ${f.unpriced.map(esc).join('; ')}.</p>` : ''}
    <p class="m-line2">${f.restart ? `Bookings money usually starts again in ${monthName(f.restart).split(' ')[0]}, so this counts bills up to then.` : 'This counts a year of bills.'} They are last year’s for the same dates, after ${longDate(f.reach)}, where the French bank lines stop.</p></section>
  ${head('Household', 'teal', gbpStr(h.holds), '', `Set aside for ${monthWord(todayISO().slice(0, 7))}’s buckets${h.ahead ? `, with ${gbpStr(h.ahead)} of income kept for the months ahead` : ''}. Your regular income pays for it.`, hs)}
    <div class="t-panel-head m-top-gap"><h3>Comes in, a month</h3><button class="t-btn t-btn-secondary t-btn-sm" data-act="edit-income">${icon('plus')}Add</button></div>
    <ul class="t-list">${h.income.map((i) => potRow(esc(i.source.name), inMeta(i), plain(i.perMonth), `data-act="edit-income" data-id="${i.source.id}" tabindex="0" role="button"`)).join('') || '<li class="t-muted t-small">Add each salary or regular payment that is for the household.</li>'}
      ${h.income.length ? potRow('Comes in', '', plain(h.monthly)) : ''}</ul>
    <h3 class="m-sub-h">Goes out, a month</h3>
    <ul class="t-list">${potRow(h.budgetMonth ? `${month}’s buckets` : 'Buckets', `${h.isSet ? '' : 'The last month with amounts. '}Renovations left out`, plain(h.budget))}
      ${h.principal ? potRow('Paid off your own loan', 'The interest is already in the buckets', plain(h.principal)) : ''}
      ${potRow(h.gap < 0 ? 'Short each month' : 'Left over each month', '', `<span class="t-num m-after" ${h.gap < 0 ? 'data-short' : ''}>${gbpStr(Math.abs(h.gap))}</span>`)}</ul>
    ${h.actual.length ? `<p class="m-line2">Regular spending was really ${joinWords(h.actual.map((a) => `${gbpStr(a.spent)} in ${monthWord(a.month)}`))}.</p>` : ''}
    ${h.missing.length ? `<p class="m-line2">${month}’s buckets have nothing for ${joinWords(h.missing.map((m) => esc(m.bucket.name)))}. Over the last year those came to about ${pounds(h.missing.reduce((s, m) => s + m.perMonth, 0))} a month.</p>` : ''}</section>
  ${head('Renovations', 'sand', gbpStr(r.holds), '', `The rest of the Jersey money, once the household has its share.`, rs)}
    <h3 class="m-sub-h">What it has to cover</h3>
    <ul class="t-list">${r.needs.map((n) => potRow(esc(n.project.name), 'Left to pay <span class="t-tag">Estimate</span>', plain(n.amount), `data-act="go-projects" tabindex="0" role="button"`)).join('') || '<li class="t-muted t-small">No estimates left to pay.</li>'}
      ${r.need ? potRow(r.now < 0 ? 'Short today' : 'Over today', '', `<span class="t-num m-after" ${r.now < 0 ? 'data-short' : ''}>${gbpStr(Math.abs(r.now))}</span>`) : ''}</ul>
    ${r.loans.length ? `<h3 class="m-sub-h">Still to come</h3><ul class="t-list">${r.loans.map((l) => potRow(esc(l.account.name), `${gbpStr(l.got)} of ${gbpStr(l.total)} here so far`, plain(l.toCome), `data-act="edit-loan" data-id="${l.account.id}" tabindex="0" role="button"`)).join('')}
      ${r.need ? potRow(r.later < 0 ? 'Short once it is all here' : 'Over once it is all here', '', `<span class="t-num m-after" ${r.later < 0 ? 'data-short' : ''}>${gbpStr(Math.abs(r.later))}</span>`) : ''}</ul>` : ''}
    ${r.unpriced.length ? `<p class="m-line2">No estimate yet, so not counted: ${r.unpriced.map(esc).join('; ')}.</p>` : ''}
    <div class="t-actions m-top-gap"><a class="t-btn t-btn-quiet t-btn-sm" href="#projects">Projects</a>${!r.loans.length && L.accounts.some((a) => a.kind === 'loan' && !a.archived) ? `<button class="t-btn t-btn-quiet t-btn-sm" data-act="edit-loan">${icon('plus')}Add a loan still to come</button>` : ''}</div></section>
  </div>`;
}
const potSettings = () => { const p = (L.settings.pots ||= {}); p.income ||= []; p.loans ||= {}; return p; };
function savePots(msg, was) {
  closeSheet();
  commit({ settings: {} }, msg, () => { L.settings.pots = was; commit({ settings: {} }, 'Put back'); });
}
function incomeSheet(id) {
  const s = (L.settings.pots?.income || []).find((x) => x.id === id);
  sheet(s ? esc(s.name) : 'Add household income', `<div class="t-form">
    <label class="t-field"><span>Name</span><input class="t-input" id="in-name" placeholder="e.g. Salary" value="${esc(s?.name || '')}"></label>
    <label class="t-field"><span>How often</span><select class="t-select" id="in-every">${Object.entries(EVERY).map(([k, v]) => `<option value="${k}" ${s?.every === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="t-field"><span>Amount each time, in pounds</span><input class="t-input t-num" id="in-amount" inputmode="decimal" placeholder="0.00" value="${s?.amount ? (s.amount / 100).toFixed(2) : ''}"></label>
    <label class="t-field"><span>Words on its bank line</span><input class="t-input" id="in-match" value="${esc(s?.match || '')}"><span class="t-help">With these, the latest payment’s amount is used, and a yearly one shows when it has come.</span></label>
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-income" data-id="${s?.id || ''}">${s ? 'Save' : 'Add'}</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button>${s ? `<button class="t-btn t-btn-quiet" data-act="del-income" data-id="${s.id}">${icon('trash')}Remove</button>` : ''}</div></div>`);
}
function saveIncome(id) {
  const name = $('#in-name').value.trim(), amount = parseAmount($('#in-amount').value);
  if (!name || !(amount > 0)) { toast('Enter a name and an amount.'); return; }
  const was = structuredClone(L.settings.pots), p = potSettings(), row = { ...(p.income.find((x) => x.id === id) || {}), id: id || 'in-' + uid().slice(0, 8), name, every: $('#in-every').value, amount, match: $('#in-match').value.trim() };
  p.income = id ? p.income.map((x) => (x.id === id ? row : x)) : [...p.income, row];
  savePots('Income saved', was);
}
function dropIncome(id) { const was = structuredClone(L.settings.pots), p = potSettings(); p.income = p.income.filter((x) => x.id !== id); savePots('Income removed', was); }
function loanSheet(id) {
  const loans = L.accounts.filter((a) => a.kind === 'loan' && !a.archived && (id ? a.id === id : !L.settings.pots?.loans?.[a.id])), total = id && L.settings.pots?.loans?.[id];
  sheet(id ? esc(acct(id).name) : 'A loan still to come', `<div class="t-form">
    ${id ? '' : `<label class="t-field"><span>Loan</span><select class="t-select" id="ln-acc">${loans.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>`}
    <label class="t-field"><span>Total agreed, in pounds</span><input class="t-input t-num" id="ln-total" inputmode="decimal" placeholder="0.00" value="${total ? (total / 100).toFixed(2) : ''}"><span class="t-help">What hasn’t arrived yet counts as still to come for renovations. Leave it empty to stop counting it.</span></label>
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-loan" data-id="${id || ''}">Save</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button></div></div>`);
}
function saveLoan(id) {
  const raw = $('#ln-total').value.trim(), total = raw ? parseAmount(raw) : 0, acc = id || $('#ln-acc').value;
  if (raw && !(total > 0)) { toast('That total isn’t a number.'); return; }
  const was = structuredClone(L.settings.pots), p = potSettings();
  if (total) p.loans[acc] = total; else delete p.loans[acc];
  savePots('Loan saved', was);
}

// The day-by-day chart draws when it is opened: it needs its box's width.
after.overview = () => { const d = $('#pace-more'); if (!d) return; d.open = !!ui.pace; if (d.open) drawPace($('#pace')); d.addEventListener('toggle', () => { ui.pace = d.open; if (d.open) drawPace($('#pace')); }); };

function drawPace(el) {
  const fx = fxo(), p = { current: spendByDay(L.txns, L.buckets, ui.month, fx, L.projects), previous: spendByDay(L.txns, L.buckets, addMonths(ui.month, -1), fx, L.projects) };
  const W = Math.max(280, el.clientWidth || 560), H = 220, pl = 52, pr = 12, pt = 12, pb = 26, days = Math.max(p.current.length, p.previous.length);
  // This month's line stops where the bank lines do.
  const reach = linesReach(L.txns, L.accounts) || '', now = monthOf(todayISO());
  const cur = ui.month < now ? p.current : monthOf(reach) === ui.month ? p.current.slice(0, +reach.slice(8)) : [];
  const max = Math.max(100, ...cur, ...p.previous) * 1.08;
  const x = (i) => pl + (i / (days - 1)) * (W - pl - pr), y = (v) => pt + (1 - v / max) * (H - pt - pb);
  const line = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const ticks = [0, max / 2, max].map((v) => Math.round(v / 1000) * 1000);
  el.innerHTML = `<svg class="t-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Regular spending by day, adding up: ${gbpStr(cur[cur.length - 1] || 0)} so far this month against ${gbpStr(p.previous[p.previous.length - 1] || 0)} last month">
    ${ticks.map((t) => `<line class="t-grid-line" x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}"/><text class="t-axis" x="${pl - 6}" y="${y(t) + 4}" text-anchor="end">£${Math.round(t / 100).toLocaleString('en-GB')}</text>`).join('')}
    ${[1, 8, 15, 22, days].map((d) => `<text class="t-axis" x="${x(d - 1)}" y="${H - 6}" text-anchor="middle">${d}</text>`).join('')}
    <path d="${line(p.previous)}" fill="none" stroke="var(--ink-3)" stroke-width="2" stroke-dasharray="4 4"/>
    <path d="${line(cur)}" fill="none" stroke="var(--mark)" stroke-width="2.5"/>
    ${cur.length ? `<circle cx="${x(cur.length - 1)}" cy="${y(cur[cur.length - 1])}" r="4" fill="var(--mark)" stroke="var(--surface)" stroke-width="2"/>` : ''}
    <line id="pace-x" x1="0" x2="0" y1="${pt}" y2="${H - pb}" stroke="var(--ink-3)" stroke-width="1" opacity="0"/>
    <rect x="${pl}" y="${pt}" width="${W - pl - pr}" height="${H - pt - pb}" fill="transparent" id="pace-hit"/>
  </svg><div class="t-legend"><span><i style="background:var(--mark)"></i>This month</span><span><i style="background:var(--ink-3)"></i>Last month</span></div>`;
  const svg = el.querySelector('svg'), hit = el.querySelector('#pace-hit'), xl = el.querySelector('#pace-x'), tip = $('#tip');
  const move = (e) => {
    const r = svg.getBoundingClientRect(), sx = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(days - 1, Math.round(((sx - pl) / (W - pl - pr)) * (days - 1))));
    xl.setAttribute('x1', x(i)); xl.setAttribute('x2', x(i)); xl.setAttribute('opacity', 1);
    tip.innerHTML = `Day ${i + 1}<br>This month ${cur[i] != null ? gbpStr(cur[i]) : '–'}<br>Last month ${gbpStr(p.previous[i] || 0)}`;
    tip.style.left = e.clientX + 12 + 'px'; tip.style.top = e.clientY - 40 + 'px'; tip.style.opacity = 1;
  };
  hit.addEventListener('pointermove', move); hit.addEventListener('pointerleave', () => { tip.style.opacity = 0; xl.setAttribute('opacity', 0); });
}

// ---------- review queue ----------
function bucketOptions(sel, scope) {
  const groups = {};
  for (const b of L.buckets.filter((b) => !b.archived)) {
    if (scope === 'business' ? b.kind !== 'business' : b.kind === 'business') continue;
    (groups[b.group] ||= []).push(b);
  }
  return `<option value="">Choose a bucket</option>` + Object.entries(groups).map(([g, bs]) => `<optgroup label="${esc(g)}">${bs.map((b) => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</optgroup>`).join('');
}
const projectOptions = (sel) => {
  const opt = (p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`;
  return `<option value="">No project</option><optgroup label="Renovations">${L.projects.filter((p) => !isFamily(p)).map(opt).join('')}</optgroup><optgroup label="Family: trips and university">${L.projects.filter(isFamily).map(opt).join('')}</optgroup>`;
};
const whoSeg = (id, cur) => `<div class="t-seg" role="group" aria-label="Whose">${PEOPLE.map((p) => `<button data-act="who" data-id="${id}" data-v="${p.id}" aria-pressed="${cur === p.id}">${p.name}</button>`).join('')}</div>`;
// A French account's line is the business's or a holiday's, never household.
const FRENCH_KINDS = SCOPES.filter((s) => s.id !== 'household');
const scopeSelect = (id, cur, acc) => acc?.scope === 'business'
  ? `<label class="t-field"><span>Kind</span><select class="t-select" data-act="scope" data-id="${id}">${FRENCH_KINDS.map((s) => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${s.name}</option>`).join('')}</select></label>` : '';

function review() {
  const q = L.txns.filter((t) => t.status === 'review').sort((a, b) => b.date.localeCompare(a.date));
  const ready = q.filter((t) => t.bucket_id);
  if (!q.length) return appbar('To review') + `<section class="t-panel t-empty"><h3>All caught up</h3><p>New transactions appear here after an import until you confirm their bucket and whose they were.</p></section>`;
  return appbar('To review', ready.length ? `<button class="t-btn t-btn-secondary" data-act="confirm-all">${icon('check')}Confirm ${ready.length} suggested</button>` : '') +
  `<p class="t-muted t-small" style="margin-bottom:var(--s4)">Tick “Always” and the same payee is filed the same way next time.</p><div class="m-review">${q.slice(0, 20).map((t) => {
    const a = acct(t.account_id);
    return `<section class="t-panel" data-id="${t.id}">
      <div class="m-review-top"><div><h3>${esc(t.payee)}</h3><div class="t-meta t-small t-faint">${longDate(t.date)} · ${esc(a?.name || '')} · <span title="${esc(t.payee_raw)}">${esc(t.payee_raw)}</span></div></div>${amt(t.amount, t.currency, t.date)}</div>
      ${t.flag ? `<div class="t-notice t-warn">${icon('warn')}<span>${esc(t.flag)}</span></div>` : ''}
      <div class="m-review-fields">
        <label class="t-field"><span>Bucket</span><select class="t-select" data-act="bucket" data-id="${t.id}">${bucketOptions(t.bucket_id, t.scope)}</select></label>
        ${scopeSelect(t.id, t.scope, a)}
        <label class="t-field"><span>Project</span><select class="t-select" data-act="project" data-id="${t.id}">${projectOptions(t.project_id)}</select></label>
      </div>
      ${whoSeg(t.id, t.owner)}
      <div class="t-actions"><button class="t-btn t-btn-primary" data-act="confirm" data-id="${t.id}">${icon('check')}Confirm</button><label class="t-check"><input type="checkbox" data-always="${t.id}">Always for ${esc(t.payee)}</label><button class="t-btn t-btn-quiet" data-act="open-txn" data-id="${t.id}">Split or note</button></div>
    </section>`;
  }).join('')}</div>${q.length > 20 ? `<p class="t-muted t-small m-top-gap">Showing the newest 20 of ${q.length}. Confirm these and the next ones appear.</p>` : ''}`;
}

// ---------- buckets ----------
// Every bucket on one line, in three groups by how its money goes out. "Set
// amounts" swaps the lines for boxes to type in, for the start of a month.
function budget() {
  const f = monthFigures(), { b, groups, renovations, notOurs } = f, mon = monthWord(ui.month), shown = [...groups, renovations, notOurs].filter(Boolean);
  const WASH = { fixed: 'data-wash="blue"', flexible: 'data-wash="teal"', now: 'data-wash="violet"', reno: 'data-wash="sand"', other: '' };
  const head = appbar('Buckets', monthNav()) + `
  <div class="t-grid t-3">
    <section class="t-panel t-hero"><span class="t-label">Ready to assign</span><span class="t-value ${b.readyToAssign < 0 ? 't-over' : ''}">${gbpStr(b.readyToAssign)}</span><span class="t-sub">NatWest money only. The French accounts count once money moves to NatWest.</span></section>
    <section class="t-panel t-stat"><span class="t-small t-muted">Put in buckets</span><span class="t-value">${gbpStr(b.assigned)}</span><span class="t-small t-muted">Income ${gbpStr(b.income)}</span></section>
    <section class="t-panel t-stat"><span class="t-small t-muted">Regular spending</span><span class="t-value">${gbpStr(f.regular)}</span>${renovations?.spent ? `<span class="t-small t-muted">Renovations apart: ${gbpStr(renovations.spent)}</span>` : ''}<span class="t-small ${b.overspent.length ? 't-over' : 't-muted'}">${b.overspent.length ? `${b.overspent.length} bucket${b.overspent.length === 1 ? '' : 's'} overspent` : 'Nothing overspent'}</span></section>
  </div>
  <div class="t-actions m-top-gap">${ui.setting ? `<button class="t-btn t-btn-primary" data-act="amounts-done">${icon('check')}Done</button><button class="t-btn t-btn-secondary" data-act="copy-last">Same as last month</button>` : `<button class="t-btn t-btn-primary" data-act="set-amounts">Set ${mon}’s amounts</button><button class="t-btn t-btn-secondary" data-act="add-bucket">${icon('plus')}Add a bucket</button>`}</div>`;
  const foot = `<p class="t-xs t-faint m-top-gap">All in pounds. Euro spending during France holidays is converted at ${L.settings.fxMode === 'today' ? 'today’s rate' : 'the rate on each day'}. Gîte business spending is not in these buckets.</p>`;
  if (ui.setting) {
    // What each usually takes: its spending over the three months before, averaged.
    const back = [1, 2, 3].map((k) => monthActivity(L.txns, L.buckets, addMonths(ui.month, -k), f.fx).spend);
    const usual = (id) => Math.max(0, -back.reduce((s, m) => s + (m[id] || 0), 0) / 3);
    return head + `<div class="m-stack m-top-gap">${shown.filter((g) => g.rows.length).map((g) => `<section class="t-panel" ${WASH[g.id]}><div class="t-panel-head"><h2>${g.name}</h2><span class="t-small t-muted">${g.note}</span></div>
      ${g.rows.map((r) => `<label class="m-set"><span>${esc(r.bucket.name)}<small>About ${pounds(usual(r.bucket.id))} a month lately${r.bucket.target ? `, target ${pounds(r.bucket.target)}` : ''}${r.carried ? `, ${pounds(r.carried)} carried in` : ''}</small></span><input class="t-input t-num" inputmode="decimal" aria-label="Amount for ${esc(r.bucket.name)}" data-assign="${r.bucket.id}" value="${r.assigned ? (r.assigned / 100).toFixed(2) : ''}" placeholder="0.00"></label>`).join('')}</section>`).join('')}</div>${foot}`;
  }
  const panel = (g) => {
    const busy = g.rows.filter((r) => !r.quiet), quiet = g.rows.filter((r) => r.quiet);
    return `<section class="t-panel" ${WASH[g.id]}><div class="t-panel-head"><h2>${g.name}</h2><span class="t-num"><strong>${pounds(g.spent)}</strong> of ${pounds(g.had)}</span></div><p class="t-small t-muted">${g.note}</p>
      ${busy.length ? `${glanceKey}<ul class="t-glance">${busy.map(glanceLine).join('')}</ul>` : ''}
      ${quiet.length ? `<details class="m-more"><summary>${quiet.length} not used in ${mon}</summary><ul class="t-glance">${quiet.map(glanceLine).join('')}</ul></details>` : ''}</section>`;
  };
  const [fixed, flex, now] = groups, has = (g) => g && g.rows.length;
  return head + `<div class="m-cols m-top-gap"><div class="m-stack">${has(flex) ? panel(flex) : ''}</div><div class="m-stack">${[fixed, now, renovations, notOurs].filter(has).map(panel).join('')}</div></div>${foot}`;
}
function openBucket(id) {
  const f = monthFigures(), row = f.b.rows.find((r) => r.bucket.id === id); if (!row) return;
  const r = glanceRow(row), b = r.bucket, mon = monthWord(ui.month), cur = rhythmOf(b);
  sheet(esc(b.name), `<div class="t-form">
    <div class="m-sub3">${[['Spent', gbpStr(r.spent)], ['Budget', gbpStr(r.had)], [r.available < 0 ? 'Overspent' : 'Left', gbpStr(Math.abs(r.available)), r.available < 0 ? 't-over' : '']].map(([l, v, c = '']) => `<div class="t-stat"><span class="t-small t-muted">${l}</span><span class="t-value ${c}">${v}</span></div>`).join('')}</div>
    <label class="t-field"><span>Put in for ${monthName(ui.month)}</span><input class="t-input t-num" inputmode="decimal" id="bo-amount" value="${r.assigned ? (r.assigned / 100).toFixed(2) : ''}" placeholder="0.00"><span class="t-help">${r.carried ? `Plus ${gbpStr(r.carried)} carried in from last month.` : 'Nothing was carried in from last month.'}${b.target ? ` Its target is ${gbpStr(b.target)} a month.` : ''}</span></label>
    ${cur ? `<div class="t-field"><span>How this money goes out</span><div class="t-seg" role="group" aria-label="How this money goes out" id="bo-rhythm">${RHYTHMS.map((k) => `<button type="button" data-edit-who="${k.id}" aria-pressed="${cur === k.id}">${k.name}</button>`).join('')}</div><span class="t-help">Fixed is much the same every month. Flexible counts towards what is left per day. Now and then doesn’t come every month.</span></div>` : ''}
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-open-bucket" data-id="${id}">Save</button><a class="t-btn t-btn-secondary" href="#txns" data-act="filter-bucket" data-id="${id}">See ${mon}’s payments</a></div></div>`);
}
function saveOpenBucket(id) {
  const b = bucket(id), raw = $('#bo-amount').value.trim(), amount = raw ? parseAmount(raw) : 0;
  if (amount == null) { toast('That amount isn’t a number.'); return; }
  const pick = $('#bo-rhythm [aria-pressed="true"]')?.dataset.editWho, changes = {};
  if (pick && pick !== rhythmOf(b)) { b.rhythm = pick; changes.buckets = { upsert: [b] }; }
  const key = `${ui.month}|${id}`; let a = L.allocations.find((x) => x.id === key);
  if (amount !== (a?.amount || 0)) { if (!a) { a = { id: key, month: ui.month, bucket_id: id, amount: 0 }; L.allocations.push(a); } a.amount = amount; changes.allocations = { upsert: [a] }; }
  closeSheet(); if (Object.keys(changes).length) commit(changes, `${b.name} saved`);
}

// ---------- transactions ----------
function filtered() {
  const q = ui.q.toLowerCase();
  return L.txns.filter((t) => (!ui.acc || t.account_id === ui.acc) && (!ui.who || t.owner === ui.who) && (!ui.scope || t.scope === ui.scope)
    && (!ui.bucket || t.bucket_id === ui.bucket || (t.splits || []).some((s) => s.bucket_id === ui.bucket)) && (!ui.reviewOnly || t.status === 'review')
    && (!q || `${t.payee} ${t.payee_raw} ${t.note} ${bucket(t.bucket_id)?.name || ''}`.toLowerCase().includes(q))
    && (ui.q || ui.acc || ui.reviewOnly || monthOf(t.date) === ui.month)).sort((a, b) => b.date.localeCompare(a.date) || a.payee.localeCompare(b.payee));
}
function txns() {
  const rows = filtered(); let day = '';
  const sel = (id, opts, cur, label) => `<select class="t-select" data-filter="${id}" aria-label="${label}">${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const searching = ui.q || ui.acc || ui.reviewOnly;
  return appbar('Transactions', searching ? '' : monthNav()) + `
  <div class="m-filters">
    <input class="t-input m-search" type="search" placeholder="Search payee, note or bucket" value="${esc(ui.q)}" data-filter="q" aria-label="Search">
    ${sel('acc', [['', 'All accounts'], ...L.accounts.map((a) => [a.id, a.name])], ui.acc, 'Account')}
    ${sel('who', [['', 'Everyone'], ...PEOPLE.map((p) => [p.id, p.name])], ui.who, 'Whose')}
    ${sel('scope', [['', 'All kinds'], ...SCOPES.map((s) => [s.id, s.name])], ui.scope, 'Kind')}
    ${sel('bucket', [['', 'All buckets'], ...L.buckets.map((b) => [b.id, b.name])], ui.bucket, 'Bucket')}
  </div>
  <div class="t-actions" style="margin-bottom:var(--s3)"><label class="t-check"><input type="checkbox" data-filter="reviewOnly" ${ui.reviewOnly ? 'checked' : ''}>To review only</label><span class="t-small t-muted" style="margin-left:auto">${rows.length} shown${searching ? ', all months' : ''}</span>${showSeg()}</div>
  <section class="t-panel">${rows.length ? `<ul class="t-list">${rows.slice(0, 400).map((t) => {
    const head = t.date !== day ? `<li class="t-day">${longDate(day = t.date)}</li>` : '';
    const bk = t.splits?.length ? `Split ${t.splits.length} ways` : bucket(t.bucket_id)?.name || 'No bucket';
    return head + `<li class="t-row t-clickable" data-act="open-txn" data-id="${t.id}" tabindex="0" role="button"><div><div class="t-main-line">${esc(t.payee)}</div><div class="t-meta">${esc(bk)} · ${esc(acct(t.account_id)?.name || '')} · ${who(t.owner)} ${scopeTag(t.scope)} ${t.status === 'review' ? '<span class="t-tag t-warn">To review</span>' : ''} ${t.transfer_id ? '<span class="t-tag">Transfer</span>' : ''} ${t.receipt_id ? '<span class="t-tag t-accent">Receipt</span>' : ''}</div></div>${amt(t.amount, t.currency, t.date)}</li>`;
  }).join('')}</ul>` : '<div class="t-empty"><h3>No transactions</h3><p>Nothing matches these filters.</p></div>'}</section>`;
}

function openTxn(id) {
  const t = L.txns.find((x) => x.id === id); if (!t) return;
  const a = acct(t.account_id), r = t.receipt_id && L.receipts.find((x) => x.id === t.receipt_id);
  const splits = t.splits?.length ? t.splits : null;
  sheet(esc(t.payee), `
    <div style="margin-bottom:var(--s4)">${amt(t.amount, t.currency, t.date)}</div>
    <dl class="m-kv"><dt>Date</dt><dd>${longDate(t.date)}</dd><dt>Account</dt><dd>${esc(a?.name)}</dd><dt>Bank text</dt><dd>${esc(t.payee_raw)}${t.memo ? ' · ' + esc(t.memo) : ''}</dd>
    ${t.currency !== 'GBP' ? `<dt>In pounds</dt><dd>${fmt(toGBP(t.amount, t.currency, { ...fxo(), mode: 'today' }))} today · ${fmt(toGBP(t.amount, t.currency, { ...fxo(), mode: 'day', date: t.date }))} on the day</dd>` : ''}
    ${r ? `<dt>Receipt</dt><dd>${esc(r.merchant)}, ${r.lines.length} lines</dd>` : ''}</dl>
    <div class="t-form m-top-gap">
      <label class="t-field"><span>Payee</span><input class="t-input" data-edit="payee" value="${esc(t.payee)}"></label>
      <label class="t-field"><span>Bucket</span><select class="t-select" data-edit="bucket_id" ${splits ? 'disabled' : ''}>${bucketOptions(t.bucket_id, t.scope)}</select>${splits ? '<span class="t-help">Split below.</span>' : ''}</label>
      ${a?.scope === 'business' ? `<label class="t-field"><span>Kind</span><select class="t-select" data-edit="scope">${FRENCH_KINDS.map((s) => `<option value="${s.id}" ${s.id === t.scope ? 'selected' : ''}>${s.name}</option>`).join('')}</select></label>` : ''}
      <label class="t-field"><span>Project</span><select class="t-select" data-edit="project_id">${projectOptions(t.project_id)}</select></label>
      <div class="t-field"><span>Whose</span><div class="t-seg" role="group">${PEOPLE.map((p) => `<button data-edit-who="${p.id}" aria-pressed="${t.owner === p.id}">${p.name}</button>`).join('')}</div></div>
      <label class="t-field"><span>Note</span><textarea class="t-textarea" data-edit="note">${esc(t.note)}</textarea></label>
      <div class="t-field"><span>Split across buckets</span><div class="m-lines" id="splits">${(splits || []).map((s, i) => splitRow(s, i, t)).join('')}</div>
        <div class="t-actions"><button class="t-btn t-btn-secondary t-btn-sm" data-act="add-split">${icon('plus')}Add a part</button><span class="t-help" id="split-sum"></span></div></div>
      <label class="t-check"><input type="checkbox" data-edit-check="transfer" ${t.transfer_id ? 'checked' : ''}>Transfer between our own accounts (not spending)</label>
      <label class="t-check"><input type="checkbox" data-edit-check="void" ${t.status === 'void' ? 'checked' : ''}>Ignore this line (duplicate or reversed)</label>
    </div>
    <div class="t-actions m-top-gap"><button class="t-btn t-btn-primary" data-act="save-txn" data-id="${t.id}">Save</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button></div>`);
  const sum = () => {
    if (!$('#split-sum')) return;
    const parts = [...document.querySelectorAll('#splits .m-line')].map((l) => parseAmount(l.querySelector('[data-s=amount]').value) || 0);
    const total = parts.reduce((a, b) => a + b, 0), want = Math.abs(t.amount);
    $('#split-sum').textContent = parts.length ? (total === want ? 'Parts add up.' : `Parts ${fmt(total, t.currency)} of ${fmt(want, t.currency)}: ${fmt(want - total, t.currency)} left.`) : '';
  };
  $('#sheet').addEventListener('input', sum); sum();
}
const splitRow = (s, i, t) => `<div class="m-line"><input class="t-input" data-s="note" placeholder="What" value="${esc(s.note || '')}" aria-label="Part ${i + 1} description"><input class="t-input t-num" data-s="amount" inputmode="decimal" value="${s.amount ? (Math.abs(s.amount) / 100).toFixed(2) : ''}" aria-label="Part ${i + 1} amount"><select class="t-select" data-s="bucket_id" aria-label="Part ${i + 1} bucket">${bucketOptions(s.bucket_id, t.scope)}</select><select class="t-select" data-s="project_id" aria-label="Part ${i + 1} project">${projectOptions(s.project_id)}</select></div>`;

function saveTxn(id) {
  const t = L.txns.find((x) => x.id === id), sh = $('#sheet'), locked = new Set(t.locked || []);
  const was = JSON.parse(JSON.stringify(t));
  sh.querySelectorAll('[data-edit]').forEach((el) => { if (el.disabled) return; const k = el.dataset.edit; if ((t[k] ?? '') !== el.value) { t[k] = el.value || (k === 'note' || k === 'payee' ? el.value : null); locked.add(k); } });
  const w = sh.querySelector('[data-edit-who][aria-pressed="true"]'); if (w && w.dataset.editWho !== t.owner) { t.owner = w.dataset.editWho; locked.add('owner'); }
  const lines = [...sh.querySelectorAll('#splits .m-line')].map((l) => ({ note: l.querySelector('[data-s=note]').value, amount: parseAmount(l.querySelector('[data-s=amount]').value), bucket_id: l.querySelector('[data-s=bucket_id]').value || null, project_id: l.querySelector('[data-s=project_id]').value || null })).filter((s) => s.amount);
  if (lines.length) {
    const total = lines.reduce((a, b) => a + b.amount, 0);
    if (total !== Math.abs(t.amount)) { toast(`The parts add up to ${fmt(total, t.currency)}, not ${fmt(Math.abs(t.amount), t.currency)}.`); return; }
    const sign = Math.sign(t.amount); t.splits = lines.map((s) => ({ ...s, amount: s.amount * sign }));
  } else t.splits = null;
  const tr = sh.querySelector('[data-edit-check=transfer]').checked;
  if (tr && !t.transfer_id) t.transfer_id = 'manual-' + uid(); if (!tr) t.transfer_id = null;
  const vd = sh.querySelector('[data-edit-check=void]').checked;
  t.status = vd ? 'void' : (t.bucket_id || t.splits || t.transfer_id) ? 'done' : 'review';
  locked.add('status'); t.locked = [...locked];
  closeSheet();
  commit({ txns: { upsert: [t] } }, 'Saved', () => { Object.assign(t, was); commit({ txns: { upsert: [t] } }, 'Put back'); });
}

// ---------- import ----------
function importView() {
  const pend = ui.pending;
  return appbar('Import') + `
  <section class="t-panel"><div class="t-drop" id="drop"><p><strong>Drop statement files here</strong></p><p class="t-small">OFX or QFX (best: the bank’s own ids stop duplicates), QIF, or CSV. Receipts as .json too.</p>
    <div class="t-actions" style="justify-content:center;margin-top:var(--s4)"><label class="t-btn t-btn-primary">${icon('upload')}Choose files<input type="file" id="file" multiple accept=".ofx,.qfx,.qif,.csv,.txt,.json" class="t-sr"></label></div></div>
    <details class="m-top-gap"><summary class="t-small"><strong>How to download statements</strong></summary><div class="t-small t-muted" style="padding-top:var(--s2)">
      <p><strong>NatWest International:</strong> online banking on a computer, choose the account, Statements, then Download transactions. Pick a date range and the Microsoft Money / Quicken (OFX) option if offered, otherwise CSV.</p>
      <p class="m-top-gap"><strong>CMB:</strong> Mes comptes, the account, Télécharger, format OFX (Money / Quicken). Both comptes chèques download separately.</p>
      <p class="m-top-gap">Overlapping dates are fine: anything already here is skipped.</p></div></details></section>
  ${pend.map((p, i) => `<section class="t-panel m-top-gap"><div class="t-panel-head"><h2>${esc(p.name)}</h2><span class="t-tag">${p.format.toUpperCase()}</span></div>
    ${p.error ? `<div class="t-notice t-fail">${icon('warn')}<span>${esc(p.error)}</span></div>` : p.statements.map((s, j) => {
      const dates = s.txns.map((t) => t.date).sort();
      return `<div class="t-form t-2"><label class="t-field"><span>Account${s.account.accountId ? ` (file says ${maskAccount(s.account.accountId)}, ${s.account.currency})` : ''}</span><select class="t-select" data-pend="${i}" data-stmt="${j}">${L.accounts.map((a) => `<option value="${a.id}" ${a.id === s.accountId ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('')}<option value="_new" ${s.accountId ? '' : 'selected'}>New account…</option></select></label>
        <div class="t-small t-muted" style="align-self:end">${s.txns.length} transactions${dates.length ? `, ${longDate(dates[0])} to ${longDate(dates[dates.length - 1])}` : ''}${s.balance ? `. Balance ${fmt(s.balance.amount, s.account.currency)} on ${longDate(s.balance.date)}` : ''}</div></div>`;
    }).join('')}
    ${p.receipts ? `<p>${p.receipts.length} receipt${p.receipts.length === 1 ? '' : 's'}: ${p.receipts.map((r) => esc(r.merchant) + ' ' + fmt(r.total, r.currency)).join(', ')}</p>` : ''}
    <div class="t-actions m-top-gap">${p.error ? '' : `<button class="t-btn t-btn-primary" data-act="do-import" data-i="${i}">Bring it in</button>`}<button class="t-btn t-btn-quiet" data-act="drop-pend" data-i="${i}">Remove</button></div></section>`).join('')}
  <section class="t-panel m-top-gap"><h2>Past imports</h2>${L.imports.length ? `<ul class="t-list">${[...L.imports].reverse().slice(0, 30).map((im) => `<li class="t-row"><div><div class="t-main-line">${esc(im.file)}</div><div class="t-meta">${esc(new Date(im.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))} · ${esc(acct(im.account_id)?.name || 'Receipts')} · ${im.added} new, ${im.skipped} already here</div></div><button class="t-btn t-btn-danger t-btn-sm" data-act="undo-import" data-id="${im.id}">Undo</button></li>`).join('')}</ul>` : '<p class="t-muted t-small">None yet.</p>'}</section>`;
}
after.import = () => {
  const drop = $('#drop'), file = $('#file');
  file.addEventListener('change', () => readFiles(file.files));
  ['dragenter', 'dragover'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.dataset.over = 'true'; }));
  ['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.dataset.over = 'false'; }));
  drop.addEventListener('drop', (ev) => readFiles(ev.dataTransfer.files));
};
async function readFiles(files) {
  for (const f of files) {
    const text = await f.text();
    try {
      if (/\.json$/i.test(f.name) || /^\s*[\[{]/.test(text)) {
        const j = JSON.parse(text); const list = Array.isArray(j) ? j : j.receipts || [j];
        if (j.app === 'money') { ui.pending.push({ name: f.name, format: 'backup', statements: [], backup: j }); continue; }
        ui.pending.push({ name: f.name, format: 'receipt', statements: [], receipts: list.map(normReceipt) });
        continue;
      }
      const { format, statements } = parseStatement(text, { filename: f.name });
      statements.forEach((s) => { const a = matchAccount(s, L.accounts); s.accountId = a?.id || null; });
      ui.pending.push({ name: f.name, format, statements });
    } catch (e) { ui.pending.push({ name: f.name, format: '?', statements: [], error: e.message || 'Could not read this file.' }); }
  }
  render();
}
function normReceipt(r) {
  const money = (v) => (typeof v === 'number' ? Math.round(v * 100) : parseAmount(v));
  return { id: uid(), merchant: r.merchant, date: r.date, currency: r.currency || 'GBP', total: money(r.total), tax: money(r.tax || 0), ref: r.ref || r.invoice || '', note: r.note || '',
    lines: (r.lines || []).map((l) => ({ description: l.description, qty: l.qty ?? null, amount: money(l.amount), bucket_id: l.bucket_id || null, project_id: l.project_id || null, owner: l.owner || null })), txn_id: null };
}
function doImport(i) {
  const p = ui.pending[i]; const changes = { txns: { upsert: [] }, accounts: { upsert: [] }, imports: { upsert: [] }, receipts: { upsert: [] } };
  let added = 0, skipped = 0;
  if (p.backup) { if (!confirm('Replace everything on this page with the backup? This cannot be undone here.')) return; Object.assign(L, p.backup); ui.pending.splice(i, 1); store.save(L, {}).then(render); toast('Backup restored'); return; }
  if (p.receipts) {
    for (const r of p.receipts) { L.receipts.push(r); changes.receipts.upsert.push(r); const m = matchReceipt(r, L.txns)[0]; if (m) applyReceipt(r, m, changes); added++; }
    const im = { id: uid(), file: p.name, at: new Date().toISOString(), account_id: null, added, skipped: 0, receipt_ids: p.receipts.map((r) => r.id) };
    L.imports.push(im); changes.imports.upsert.push(im); ui.pending.splice(i, 1);
    return commit(changes, `${added} receipt${added === 1 ? '' : 's'} added`);
  }
  const keys = new Set(L.txns.map((t) => t.dedupe_key));
  const im = { id: uid(), file: p.name, at: new Date().toISOString(), account_id: null, added: 0, skipped: 0 };
  document.querySelectorAll(`[data-pend="${i}"]`).forEach((sel) => { p.statements[+sel.dataset.stmt].accountId = sel.value; });
  for (const s of p.statements) {
    let a = acct(s.accountId);
    if (!a) {
      a = { id: uid(), name: s.account.currency === 'EUR' ? 'New euro account' : 'New account', bank: '', currency: s.account.currency, kind: s.account.kind === 'card' ? 'card' : 'current', owner: 'joint', scope: s.account.currency === 'EUR' ? 'business' : 'household', number_tail: s.account.accountId ? String(s.account.accountId).replace(/\W/g, '').slice(-4) : null, opening: 0, anchor: null, sort: L.accounts.length + 1 };
      L.accounts.push(a); changes.accounts.upsert.push(a);
    }
    if (s.account.accountId && !a.number_tail) { a.number_tail = String(s.account.accountId).replace(/\W/g, '').slice(-4); changes.accounts.upsert.push(a); }
    s.txns.forEach((t) => { t.currency = a.currency; });
    const { fresh, dupes } = prepareImport(s, { account: a, existingKeys: keys, holidays: L.holidays, rules: L.rules, importId: im.id, newId: uid });
    L.txns.push(...fresh); changes.txns.upsert.push(...fresh); added += fresh.length; skipped += dupes.length;
    if (s.balance && s.balance.amount != null && (!a.anchor || s.balance.date >= a.anchor.date)) { a.anchor = { amount: s.balance.amount, date: s.balance.date }; changes.accounts.upsert.push(a); }
    im.account_id = a.id;
  }
  // Pair up transfers between our own accounts among everything now held.
  for (const [o, n] of findTransferPairs(L.txns, { rates: L.settings.rates })) {
    const tid = 'tr-' + uid();
    for (const t of [o, n]) { t.transfer_id = tid; if (t.status === 'review' && !t.bucket_id) t.status = 'done'; changes.txns.upsert.push(t); }
  }
  // A receipt waiting for its bank line finds it now.
  for (const r of L.receipts.filter((r) => !r.txn_id)) { const m = matchReceipt(r, L.txns)[0]; if (m) applyReceipt(r, m, changes); }
  im.added = added; im.skipped = skipped; L.imports.push(im); changes.imports.upsert.push(im);
  ui.pending.splice(i, 1);
  // An account may have just learned its number: let files still waiting find it.
  for (const q of ui.pending) for (const s of q.statements || []) if (!s.accountId) s.accountId = matchAccount(s, L.accounts)?.id || null;
  // New lines may pay a bill: keep its paid dates current for Open Brain's calendar.
  const paidBills = billsSeen(L.bills, L.txns, todayISO()); if (paidBills.length) changes.bills = { upsert: paidBills };
  commit(changes, `${added} new transaction${added === 1 ? '' : 's'}${skipped ? `, ${skipped} already here` : ''}`);
  if (L.txns.some((t) => t.currency !== 'GBP')) refreshRates(true);
}
function undoImport(id) {
  const im = L.imports.find((x) => x.id === id); if (!im) return;
  const gone = L.txns.filter((t) => t.import_id === id).map((t) => t.id);
  if (!confirm(`Remove the ${gone.length || (im.receipt_ids || []).length} item(s) this import added?`)) return;
  L.txns = L.txns.filter((t) => t.import_id !== id);
  const rgone = im.receipt_ids || [];
  L.receipts = L.receipts.filter((r) => !rgone.includes(r.id));
  L.imports = L.imports.filter((x) => x.id !== id);
  commit({ txns: { delete: gone }, receipts: { delete: rgone }, imports: { delete: [id] } }, 'Import removed');
}

// ---------- receipts ----------
function applyReceipt(r, t, changes) {
  r.txn_id = t.id; t.receipt_id = r.id;
  if (r.lines.some((l) => l.bucket_id || l.project_id)) {
    t.splits = splitsFromReceipt(r, t.amount);
    if (t.splits.length === 1) { t.bucket_id = t.splits[0].bucket_id || t.bucket_id; t.project_id = t.splits[0].project_id; t.splits = null; }
  }
  if (t.bucket_id || t.splits) { t.status = 'done'; t.locked = [...new Set([...(t.locked || []), 'status', 'bucket_id'])]; }
  changes.txns.upsert.push(t); changes.receipts.upsert.push(r);
}
function receipts() {
  const list = [...L.receipts].sort((a, b) => b.date.localeCompare(a.date));
  return appbar('Receipts', `<button class="t-btn t-btn-primary" data-act="new-receipt">${icon('plus')}Add a receipt</button>`) +
  (list.length ? `<div class="t-grid t-2">${list.map((r) => {
    const c = receiptCheck(r), t = r.txn_id && L.txns.find((x) => x.id === r.txn_id);
    const cand = !t ? matchReceipt(r, L.txns) : [];
    return `<section class="t-panel"><div class="t-panel-head"><h2>${esc(r.merchant)}</h2>${amt(-r.total, r.currency, r.date)}</div>
      <p class="t-small t-muted">${longDate(r.date)}${r.ref ? ' · ' + esc(r.ref) : ''} · ${r.lines.length} line${r.lines.length === 1 ? '' : 's'}${r.tax ? ` · tax ${fmt(r.tax, r.currency)}` : ''}</p>
      ${c.ok ? '' : `<div class="t-notice t-warn m-top-gap">${icon('warn')}<span>Lines and tax add to ${fmt(c.expected, r.currency)}, the total says ${fmt(r.total, r.currency)}.</span></div>`}
      <div class="m-top-gap">${t ? `<span class="t-tag t-ok">${icon('link')}Matched</span> <span class="t-small">${esc(t.payee)}, ${longDate(t.date)}, ${esc(acct(t.account_id)?.name)}</span>` : cand.length ? `<button class="t-btn t-btn-secondary t-btn-sm" data-act="match-receipt" data-id="${r.id}" data-t="${cand[0].id}">${icon('link')}Match to ${esc(cand[0].payee)}, ${longDate(cand[0].date)}</button>` : '<span class="t-tag t-warn">Waiting for the bank line</span> <span class="t-xs t-faint">It matches itself when that statement comes in.</span>'}</div>
      <details class="m-top-gap"><summary class="t-small">Lines</summary><ul class="t-list">${r.lines.map((l) => `<li class="t-row"><div><div class="t-small">${l.qty ? l.qty + ' × ' : ''}${esc(l.description)}</div><div class="t-meta">${esc(bucket(l.bucket_id)?.name || 'No bucket')}${l.project_id ? ' · ' + esc(L.projects.find((p) => p.id === l.project_id)?.name || '') : ''}</div></div><span class="t-num t-small">${fmt(l.amount, r.currency)}</span></li>`).join('')}</ul></details>
      <div class="t-actions m-top-gap"><button class="t-btn t-btn-quiet t-btn-sm" data-act="edit-receipt" data-id="${r.id}">Edit</button><button class="t-btn t-btn-danger t-btn-sm" data-act="del-receipt" data-id="${r.id}">Delete</button></div></section>`;
  }).join('')}</div>` : `<section class="t-panel t-empty"><h3>No receipts yet</h3><p>Add one by hand, or bring in a receipt file on the Import page. A receipt matches its bank line by amount and date, then splits it across buckets and projects.</p></section>`);
}
function receiptSheet(id) {
  const r = id ? L.receipts.find((x) => x.id === id) : { merchant: '', date: todayISO(), currency: 'GBP', total: 0, tax: 0, ref: '', lines: [{ description: '', amount: 0 }] };
  sheet(id ? 'Edit receipt' : 'Add a receipt', `<div class="t-form">
    <div class="t-form t-2"><label class="t-field"><span>Shop</span><input class="t-input" data-r="merchant" value="${esc(r.merchant)}"></label><label class="t-field"><span>Date</span><input class="t-input" type="date" data-r="date" value="${r.date}"></label>
    <label class="t-field"><span>Total paid</span><input class="t-input t-num" data-r="total" inputmode="decimal" value="${r.total ? (r.total / 100).toFixed(2) : ''}"></label><label class="t-field"><span>Tax included (GST/TVA)</span><input class="t-input t-num" data-r="tax" inputmode="decimal" value="${r.tax ? (r.tax / 100).toFixed(2) : ''}"></label>
    <label class="t-field"><span>Currency</span><select class="t-select" data-r="currency"><option ${r.currency === 'GBP' ? 'selected' : ''}>GBP</option><option ${r.currency === 'EUR' ? 'selected' : ''}>EUR</option></select></label><label class="t-field"><span>Invoice number</span><input class="t-input" data-r="ref" value="${esc(r.ref || '')}"></label></div>
    <div class="t-field"><span>Lines (before tax, if the receipt lists them that way)</span><div class="m-lines" id="rlines">${r.lines.map((l, i) => splitRow({ note: l.description, amount: l.amount, bucket_id: l.bucket_id, project_id: l.project_id }, i, { scope: 'household' })).join('')}</div>
      <div class="t-actions"><button class="t-btn t-btn-secondary t-btn-sm" data-act="add-rline">${icon('plus')}Add a line</button></div></div>
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-receipt" data-id="${id || ''}">Save</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button></div></div>`);
}
function saveReceipt(id) {
  const sh = $('#sheet'), g = (k) => sh.querySelector(`[data-r=${k}]`).value;
  const r = id ? L.receipts.find((x) => x.id === id) : { id: uid(), txn_id: null };
  Object.assign(r, { merchant: g('merchant').trim(), date: g('date'), currency: g('currency'), total: parseAmount(g('total')) || 0, tax: parseAmount(g('tax')) || 0, ref: g('ref') });
  r.lines = [...sh.querySelectorAll('#rlines .m-line')].map((l) => ({ description: l.querySelector('[data-s=note]').value, amount: parseAmount(l.querySelector('[data-s=amount]').value) || 0, bucket_id: l.querySelector('[data-s=bucket_id]').value || null, project_id: l.querySelector('[data-s=project_id]').value || null })).filter((l) => l.description || l.amount);
  if (!r.merchant || !r.total) { toast('A receipt needs a shop and a total.'); return; }
  if (!id) L.receipts.push(r);
  const changes = { receipts: { upsert: [r] }, txns: { upsert: [] } };
  if (!r.txn_id) { const m = matchReceipt(r, L.txns)[0]; if (m) applyReceipt(r, m, changes); }
  else { const t = L.txns.find((x) => x.id === r.txn_id); if (t) applyReceipt(r, t, changes); }
  closeSheet(); commit(changes, r.txn_id ? 'Receipt saved and matched' : 'Receipt saved');
}

// ---------- projects ----------
// Each project: the estimate item by item, what has been paid against it, and
// every payment (bank lines tagged with the project, and costs paid elsewhere).
// Projects are the house renovations; Family holds trips and the children's
// university costs, itemised the same way (Stewart, 25 Nov 2026). A project
// with kind 'family' belongs on Family; anything else is a renovation.
const isFamily = (p) => p.kind === 'family';
const projects = () => projectsPage('renovation');
const family = () => projectsPage('family');
function projectsPage(kind) {
  const fam = kind === 'family';
  const list = L.projects.filter((p) => isFamily(p) === fam).sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (b.started || '').localeCompare(a.started || ''));
  const reps = list.map((p) => projectReport(p, L.txns, fxo()));
  // Renovations count what is on the go; Family counts everything, finished
  // trips included, so the year's trips and university costs add up.
  const live = fam ? reps : reps.filter((r) => !r.project.done);
  // Totals across projects are in pounds: euro estimates at today's rate,
  // payments at the rate on the day.
  const totE = live.reduce((s, r) => s + r.estimateGBP, 0), totP = live.reduce((s, r) => s + r.paidGBP, 0);
  const anyEuro = live.some((r) => r.currency !== 'GBP');
  const year = todayISO().slice(0, 4);
  return appbar(fam ? 'Family' : 'Projects', `<button class="t-btn t-btn-primary" data-act="new-project" data-kind="${kind}">${icon('plus')}${fam ? 'Add a trip or course' : 'Add a project'}</button>`) + `
  ${fam ? '<p class="t-small t-muted" style="margin-bottom:var(--s4)">Trips and the children’s university costs, each itemised with its own total. House renovations are on Projects.</p>' : ''}
  <div class="t-grid t-3">
    <section class="t-panel t-hero" data-wash="teal"><span class="t-label">Paid so far</span><span class="t-value">${gbpStr(totP)}</span><span class="t-sub">${fam ? `Across ${live.length} trip${live.length === 1 ? '' : 's'} and course${live.length === 1 ? '' : 's'}.` : `Across ${live.length} project${live.length === 1 ? '' : 's'} on the go.`}</span></section>
    <section class="t-panel t-stat" data-wash="blue"><span class="t-small t-muted">Estimated</span><span class="t-value">${gbpStr(totE)}</span>${anyEuro ? '<span class="t-xs t-faint">Euro projects at today’s rate.</span>' : ''}</section>
    <section class="t-panel t-stat" data-wash="sand"><span class="t-small t-muted">${totP > totE && totE ? 'Over the estimate by' : 'Still to pay'}</span><span class="t-value ${totP > totE && totE ? 't-over' : ''}">${totE ? gbpStr(Math.abs(totE - totP)) : '–'}</span>${totE ? '' : '<span class="t-xs t-faint">Add estimates to see what is left.</span>'}</section>
  </div>
  ${reps.length ? '' : `<section class="t-panel t-empty m-top-gap"><h3>Nothing here yet</h3><p>${fam ? 'Add a trip or a university course, then tag its bank lines with it when you review them.' : 'Add a project, then tag its bank lines with it when you review them.'}</p></section>`}
  <p class="t-small t-muted m-top-gap">Tag a bank line with a ${fam ? 'trip or course' : 'project'} when you review it, or split a receipt across projects. Pick the item it paid for below. Anything paid another way (cash, a card not brought in here) goes in with “Add a payment”.</p>
  <div class="m-proj m-top-gap">${reps.map(projectPanel).join('')}</div>`;
}
function projectPanel(r) {
  const p = r.project, items = p.items || [], cur = r.currency;
  // A project's own figures are in its own currency; a euro project shows
  // pounds beneath its headline figures (estimate at today's rate, paid as it cost).
  const pStr = (m) => fmt(m, cur);
  const under = (g) => cur === 'GBP' || g == null ? '' : `<span class="t-xs t-faint">≈ ${gbpStr(g)}</span>`;
  const leftLabel = r.state === 'over' ? 'Over by' : 'Left';
  const itemOpts = (sel) => `<option value="">No item</option>` + items.map((i) => `<option value="${i.id}" ${i.id === sel ? 'selected' : ''}>${esc(i.name)}</option>`).join('');
  return `<section class="t-panel" id="proj-${p.id}"><div class="t-panel-head"><div><h2>${esc(p.name)}${p.done ? ' <span class="t-tag t-ok">Finished</span>' : ''}</h2>${p.note ? `<p class="t-small t-muted">${esc(p.note)}</p>` : ''}</div>
      <div class="t-actions"><button class="t-btn t-btn-secondary t-btn-sm" data-act="new-item" data-id="${p.id}">${icon('plus')}Add an item</button><button class="t-btn t-btn-quiet t-btn-sm" data-act="edit-project" data-id="${p.id}">Edit estimate</button><button class="t-btn t-btn-quiet t-btn-sm" data-act="new-payment" data-id="${p.id}">${icon('plus')}Add a payment</button></div></div>
    <div class="m-split"><div class="t-stat"><span class="t-small t-muted">Estimate</span><span class="t-value">${r.estimate ? pStr(r.estimate) : '–'}</span>${r.estimate ? under(r.estimateGBP) : ''}</div><div class="t-stat"><span class="t-small t-muted">Paid</span><span class="t-value">${pStr(r.paid)}</span>${r.paid ? under(r.paidGBP) : ''}</div><div class="t-stat"><span class="t-small t-muted">${leftLabel}</span><span class="t-value ${r.state === 'over' ? 't-over' : ''}">${r.estimate ? pStr(Math.abs(r.left)) : '–'}</span></div></div>
    ${r.estimate ? `<div class="t-meter m-top-gap" data-state="${r.state}" role="img" aria-label="${Math.round((r.share || 0) * 100)}% of the estimate paid"><span style="width:${Math.min(100, (r.share || 0) * 100)}%"></span></div>` : p.done ? '' : `<div class="t-notice m-top-gap">${icon('info')}<span>No estimate yet. “Add an item” for each thing it needs and what you think it will cost.</span></div>`}
    ${items.length ? `<div class="t-table-wrap m-top-gap"><table class="t-table"><thead><tr><th>Item</th><th class="t-r">Estimate</th><th class="t-r">Paid</th><th class="t-r">Left</th></tr></thead><tbody>
      ${r.rows.map((x) => `<tr class="m-item-row" data-act="edit-item" data-id="${p.id}" data-item="${x.item.id}" tabindex="0" title="Change or remove this item"><td>${esc(x.item.name)}${x.item.rough ? ' <span class="t-tag">Rough</span>' : ''}${x.item.note ? `<div class="t-xs t-faint">${esc(x.item.note)}</div>` : ''}</td><td class="t-r t-num">${x.estimate ? pStr(x.estimate) : '–'}</td><td class="t-r t-num">${pStr(x.paid)}</td><td class="t-r">${x.estimate ? `<span class="t-avail" data-state="${x.over ? 'over' : 'ok'}">${x.over ? 'Over ' : ''}${pStr(Math.abs(x.left))}</span>` : '–'}</td></tr>`).join('')}
      ${r.unplanned ? `<tr class="m-item-row" data-act="move-lines" data-id="${p.id}" data-from="" tabindex="0" title="Put these payments under an item"><td>Not linked to an item<div class="t-xs t-faint">Tap to put them under an item, or a new one.</div></td><td class="t-r t-num">–</td><td class="t-r t-num">${pStr(r.unplanned)}</td><td class="t-r">–</td></tr>` : ''}
    </tbody><tfoot><tr><td>Total</td><td class="t-r t-num">${pStr(r.estimate)}</td><td class="t-r t-num">${pStr(r.paid)}</td><td class="t-r t-num">${r.estimate ? (r.left < 0 ? 'Over ' : '') + pStr(Math.abs(r.left)) : '–'}</td></tr></tfoot></table></div>` : ''}
    <details class="m-top-gap" ${r.lines.length && r.lines.length <= 6 ? 'open' : ''}><summary class="t-small"><strong>Payments (${r.lines.length})</strong></summary>
      ${r.lines.length ? `<ul class="t-list">${r.lines.map((l) => `<li class="t-row m-pay-row"><div><div class="t-main-line">${esc(l.payee)}</div><div class="t-meta">${longDate(l.date)} · ${l.source === 'bank' ? 'Bank line' : 'Paid elsewhere'}${l.note && l.source === 'bank' ? ' · ' + esc(l.note) : ''}</div></div>
        ${items.length ? `<select class="t-select" aria-label="Item this paid for" data-pitem="${p.id}" ${l.source === 'bank' ? `data-txn="${l.txn_id}" data-part="${l.part ?? ''}"` : `data-pay="${l.id}"`}>${itemOpts(l.item_id)}</select>` : ''}
        <div class="t-actions">${amt(-l.amount, l.currency, l.date)}${l.source === 'manual' ? `<button class="t-icon-btn" data-act="del-payment" data-id="${p.id}" data-pay="${l.id}" aria-label="Remove this payment">${icon('trash')}</button>` : ''}</div></li>`).join('')}</ul>` : '<p class="t-muted t-small">Nothing paid yet.</p>'}
    </details></section>`;
}
const pItemRow = (it = {}) => `<div class="m-pline" data-pi="${it.id || ''}"><input class="t-input" data-p="name" placeholder="What, e.g. Units and worktop" value="${esc(it.name || '')}" aria-label="Item"><input class="t-input t-num" data-p="estimate" inputmode="decimal" placeholder="0.00" value="${it.estimate ? (it.estimate / 100).toFixed(2) : ''}" aria-label="Estimate"><button class="t-icon-btn" data-act="del-pitem" aria-label="Remove this item">${icon('trash')}</button></div>`;
function projectSheet(id, kind = 'renovation') {
  const p = id ? L.projects.find((x) => x.id === id) : { name: '', note: '', items: [], done: false, kind };
  sheet(id ? `${esc(p.name)}: estimate` : (kind === 'family' ? 'Add a trip or course' : 'Add a project'), `<div class="t-form">
    <label class="t-field"><span>Name</span><input class="t-input" id="p-name" value="${esc(p.name)}"></label>
    <label class="t-field"><span>Note</span><input class="t-input" id="p-note" value="${esc(p.note || '')}"></label>
    <label class="t-field"><span>Currency</span><select class="t-select" id="p-cur">${['GBP', 'EUR'].map((c) => `<option value="${c}" ${projectCurrency(p) === c ? 'selected' : ''}>${c === 'GBP' ? 'Pounds' : 'Euros'}</option>`).join('')}</select><span class="t-help">Estimates are in this currency. Payments in the other one are converted at the rate on the day.</span></label>
    <div class="t-field"><span>What it needs, and what you think each part will cost</span><div class="m-lines" id="pitems">${(p.items?.length ? p.items : [{}]).map(pItemRow).join('')}</div>
      <div class="t-actions"><button class="t-btn t-btn-secondary t-btn-sm" data-act="add-pitem">${icon('plus')}Add an item</button><span class="t-help" id="p-total"></span></div></div>
    ${id ? `<label class="t-check"><input type="checkbox" id="p-done" ${p.done ? 'checked' : ''}>Finished (kept, but off the overview)</label>` : ''}
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-project" data-id="${id || ''}" data-kind="${p.kind || 'renovation'}">Save</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button></div></div>`);
  const total = () => { if (!$('#p-total')) return; const t = [...document.querySelectorAll('#pitems [data-p=estimate]')].reduce((s, el) => s + (parseAmount(el.value) || 0), 0); $('#p-total').textContent = `Estimate ${fmt(t, $('#p-cur')?.value || 'GBP')}`; };
  $('#sheet').addEventListener('input', total); total();
}
function saveProject(id, kind = 'renovation') {
  const name = $('#p-name').value.trim(); if (!name) { toast('A project needs a name.'); return; }
  const p = id ? L.projects.find((x) => x.id === id) : { id: 'p-' + uid().slice(0, 8), started: todayISO(), budget: null, payments: [], ...(kind === 'family' ? { kind } : {}) };
  const was = id ? JSON.parse(JSON.stringify(p)) : null;
  p.name = name; p.note = $('#p-note').value.trim(); p.done = !!$('#p-done')?.checked;
  const cur = $('#p-cur')?.value || 'GBP'; if (cur === 'GBP') delete p.currency; else p.currency = cur;
  p.items = [...document.querySelectorAll('#pitems .m-pline')].map((r) => ({ id: r.dataset.pi || 'i-' + uid().slice(0, 8), name: r.querySelector('[data-p=name]').value.trim(), estimate: parseAmount(r.querySelector('[data-p=estimate]').value) || 0 }))
    .filter((i) => i.name || i.estimate).map((i) => ({ ...i, name: i.name || 'Unnamed', note: (was?.items || []).find((o) => o.id === i.id)?.note || '' }));
  if (!id) L.projects.push(p);
  closeSheet();
  commit({ projects: { upsert: [p] } }, id ? 'Estimate saved' : 'Project added', was ? () => { Object.assign(p, was); commit({ projects: { upsert: [p] } }, 'Put back'); } : null);
}
// One item, added or changed by hand from the project's own panel (7 Dec 2026).
function itemSheet(pid, iid) {
  const p = L.projects.find((x) => x.id === pid), it = iid ? (p.items || []).find((x) => x.id === iid) : null, cur = projectCurrency(p);
  const linked = it ? projectReport(p, L.txns, fxo()).lines.filter((l) => l.item_id === iid).length : 0;
  sheet(it ? `${esc(p.name)}: ${esc(it.name)}` : `${esc(p.name)}: add an item`, `<div class="t-form">
    <label class="t-field"><span>What it is</span><input class="t-input" id="it-name" placeholder="e.g. Units and worktop" value="${esc(it?.name || '')}"></label>
    <label class="t-field"><span>Estimate, in ${cur === 'GBP' ? 'pounds' : 'euros'}</span><input class="t-input t-num" id="it-est" inputmode="decimal" placeholder="0.00" value="${it?.estimate ? (it.estimate / 100).toFixed(2) : ''}"><span class="t-help">Leave it empty if you don’t know yet.</span></label>
    <label class="t-field"><span>Note</span><input class="t-input" id="it-note" value="${esc(it?.note || '')}"></label>
    <label class="t-check"><input type="checkbox" id="it-rough" ${it?.rough ? 'checked' : ''}><span>A rough figure, not a quote yet</span></label>
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-item" data-id="${pid}" data-item="${iid || ''}">${it ? 'Save' : 'Add'}</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button>
      ${linked ? `<button class="t-btn t-btn-quiet" data-act="move-lines" data-id="${pid}" data-from="${iid}">Move its ${linked} payment${linked === 1 ? '' : 's'}</button>` : ''}
      ${it ? `<button class="t-btn t-btn-quiet" data-act="del-item" data-id="${pid}" data-item="${iid}" data-linked="${linked}">${icon('trash')}Remove</button>` : ''}</div></div>`);
}
// Move several payments under an item at once, or under a new item made here
// (9 Dec 2026). from '' is the payments not linked to an item; otherwise an item's own.
function moveSheet(pid, from) {
  const p = L.projects.find((x) => x.id === pid), items = p.items || [], known = new Set(items.map((i) => i.id));
  const lines = projectReport(p, L.txns, fxo()).lines.filter((l) => from ? l.item_id === from : (!l.item_id || !known.has(l.item_id)));
  if (!lines.length) { toast('Nothing to move.'); return; }
  const fromName = from ? items.find((i) => i.id === from)?.name : 'Not linked to an item';
  const opts = items.filter((i) => i.id !== from).map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join('');
  ui.moving = lines;
  sheet(`${esc(p.name)}: move payments`, `<div class="t-form"><p class="t-small t-muted">From “${esc(fromName)}”. Untick any that belong somewhere else.</p>
    <ul class="t-list">${lines.map((l, i) => `<li class="t-row"><label class="t-check" style="flex:1"><input type="checkbox" data-mv="${i}" checked><span><span class="t-main-line">${esc(l.payee)}</span><span class="t-meta" style="display:block">${longDate(l.date)} · ${l.source === 'bank' ? 'Bank line' : 'Paid elsewhere'}</span></span></label>${amt(-l.amount, l.currency, l.date)}</li>`).join('')}</ul>
    <label class="t-field"><span>Put them under</span><select class="t-select" id="mv-to"><option value="+new">A new item…</option>${opts}${from ? '<option value="">No item</option>' : ''}</select></label>
    <label class="t-field" id="mv-new-f"><span>New item’s name</span><input class="t-input" id="mv-new" placeholder="e.g. Kitchen and laundry room"></label>
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-move" data-id="${pid}">Move</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button></div></div>`);
  if (opts) $('#mv-to').value = items.find((i) => i.id !== from).id;
  const show = () => { $('#mv-new-f').style.display = $('#mv-to').value === '+new' ? '' : 'none'; };
  $('#mv-to').addEventListener('change', show); show();
}
function saveMove(pid) {
  const p = L.projects.find((x) => x.id === pid);
  const refs = [...document.querySelectorAll('[data-mv]')].filter((el) => el.checked).map((el) => ui.moving[+el.dataset.mv]);
  if (!refs.length) { toast('Tick at least one payment.'); return; }
  let to = $('#mv-to').value;
  const wasP = JSON.parse(JSON.stringify(p));
  const ids = new Set(refs.filter((r) => r.source === 'bank').map((r) => r.txn_id));
  const wasT = L.txns.filter((t) => ids.has(t.id)).map((t) => JSON.parse(JSON.stringify(t)));
  if (to === '+new') {
    const name = $('#mv-new').value.trim(); if (!name) { toast('Give the new item a name.'); return; }
    to = 'i-' + uid().slice(0, 8);
    upsertItem(p, { id: to, name, estimate: 0, note: '' });
  }
  const changed = moveLines(p, L.txns, refs, to || null);
  const name = to ? p.items.find((i) => i.id === to)?.name : 'no item';
  closeSheet(); ui.moving = null;
  commit({ projects: { upsert: [p] }, ...(changed.length ? { txns: { upsert: changed } } : {}) }, `${refs.length} moved to ${name}`, () => {
    Object.assign(p, wasP);
    const back = wasT.map((w) => (L.txns[L.txns.findIndex((t) => t.id === w.id)] = w));
    commit({ projects: { upsert: [p] }, ...(back.length ? { txns: { upsert: back } } : {}) }, 'Put back');
  });
}
function saveItem(pid, iid) {
  const p = L.projects.find((x) => x.id === pid);
  const name = $('#it-name').value.trim(); if (!name) { toast('An item needs a name.'); return; }
  const raw = $('#it-est').value.trim(), est = raw ? parseAmount(raw) : 0;
  if (raw && est == null) { toast('That estimate isn’t a number.'); return; }
  const was = JSON.parse(JSON.stringify(p));
  upsertItem(p, { id: iid || 'i-' + uid().slice(0, 8), name, estimate: est || 0, note: $('#it-note').value.trim(), rough: $('#it-rough').checked });
  closeSheet();
  commit({ projects: { upsert: [p] } }, iid ? 'Item saved' : 'Item added', () => { Object.assign(p, was); commit({ projects: { upsert: [p] } }, 'Put back'); });
}
function deleteItem(pid, iid, linked) {
  const p = L.projects.find((x) => x.id === pid), it = (p.items || []).find((x) => x.id === iid);
  if (!confirm(`Remove “${it.name}”?${linked ? ` Its ${linked} payment${linked === 1 ? '' : 's'} stay in the project, as not linked to an item.` : ''}`)) return;
  const changed = removeItem(p, iid, L.txns);
  closeSheet();
  commit({ projects: { upsert: [p] }, ...(changed.length ? { txns: { upsert: changed } } : {}) }, 'Item removed');
}
// A bucket added from the Buckets page itself (7 Dec 2026); Settings still edits them all.
function bucketSheet() {
  const groups = [...new Set(L.buckets.filter((b) => b.kind === 'spend' && !b.archived).map((b) => b.group))];
  sheet('Add a bucket', `<div class="t-form">
    <label class="t-field"><span>Name</span><input class="t-input" id="bk-name" placeholder="e.g. Christmas"></label>
    <label class="t-field"><span>Group</span><input class="t-input" id="bk-group" list="bk-groups" value="${esc(groups[0] || 'Everyday')}"><datalist id="bk-groups">${groups.map((g) => `<option value="${esc(g)}">`).join('')}</datalist></label>
    <label class="t-field"><span>Monthly target (optional)</span><input class="t-input t-num" id="bk-target" inputmode="decimal" placeholder="0.00"></label>
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-bucket">Add</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button></div></div>`);
}
function saveBucket() {
  const name = $('#bk-name').value.trim(); if (!name) { toast('A bucket needs a name.'); return; }
  const n = { id: 'b-' + uid().slice(0, 8), name, group: $('#bk-group').value.trim() || 'Everyday', kind: 'spend', target: parseAmount($('#bk-target').value) || null, rollover: true, archived: false };
  L.buckets.push(n); closeSheet(); commit({ buckets: { upsert: [n] } }, 'Bucket added');
}
function paymentSheet(pid) {
  const p = L.projects.find((x) => x.id === pid);
  sheet(`${esc(p.name)}: add a payment`, `<div class="t-form"><p class="t-small t-muted">For costs paid another way: cash, a card or account not brought in here. Bank lines already here are tagged with the project instead.</p>
    <div class="t-form t-2"><label class="t-field"><span>Date</span><input class="t-input" type="date" id="pay-date" value="${todayISO()}"></label><label class="t-field"><span>Amount</span><input class="t-input t-num" id="pay-amount" inputmode="decimal" placeholder="0.00"></label>
    <label class="t-field"><span>Currency</span><select class="t-select" id="pay-cur">${['GBP', 'EUR'].map((c) => `<option ${projectCurrency(p) === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
    <label class="t-field"><span>Item</span><select class="t-select" id="pay-item"><option value="">No item</option>${(p.items || []).map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join('')}</select></label></div>
    <label class="t-field"><span>What and who</span><input class="t-input" id="pay-note" placeholder="Electrician, cash"></label>
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-payment" data-id="${pid}">Save</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button></div></div>`);
}
function savePayment(pid) {
  const p = L.projects.find((x) => x.id === pid), amount = parseAmount($('#pay-amount').value), date = $('#pay-date').value;
  if (!amount || !date) { toast('Enter a date and an amount.'); return; }
  const m = { id: 'm-' + uid().slice(0, 8), date, amount, currency: $('#pay-cur').value, note: $('#pay-note').value.trim(), item_id: $('#pay-item').value || null };
  (p.payments ||= []).push(m); closeSheet();
  commit({ projects: { upsert: [p] } }, 'Payment added', () => { p.payments = p.payments.filter((x) => x.id !== m.id); commit({ projects: { upsert: [p] } }, 'Put back'); });
}
function setLineItem(el) {
  const p = L.projects.find((x) => x.id === el.dataset.pitem), v = el.value || null;
  if (el.dataset.pay) { const m = (p.payments || []).find((x) => x.id === el.dataset.pay); if (m) { m.item_id = v; commit({ projects: { upsert: [p] } }); } return; }
  const t = L.txns.find((x) => x.id === el.dataset.txn); if (!t) return;
  if (el.dataset.part !== '' && t.splits?.[+el.dataset.part]) t.splits[+el.dataset.part].item_id = v; else t.item_id = v;
  t.locked = [...new Set([...(t.locked || []), 'item_id'])];
  commit({ txns: { upsert: [t] } });
}

// ---------- France ----------
function france() {
  const fx = { ...fxo(), mode: 'day' };
  const rows = businessByMonth(L.txns, ui.year, fx);
  const tot = rows.reduce((s, r) => ({ in: s.in + r.in, out: s.out + r.out, inGBP: s.inGBP + r.inGBP, outGBP: s.outGBP + r.outGBP }), { in: 0, out: 0, inGBP: 0, outGBP: 0 });
  const cats = {};
  L.txns.filter((t) => t.scope === 'business' && !t.transfer_id && t.status !== 'void' && t.date.startsWith(String(ui.year))).forEach((t) => { const k = t.bucket_id || '_none'; cats[k] = (cats[k] || 0) + t.amount; });
  const hol = L.txns.filter((t) => t.scope === 'holiday' && t.status !== 'void' && t.date.startsWith(String(ui.year)));
  const holTot = hol.reduce((s, t) => s + t.amount, 0);
  const cell = (v) => `<td class="t-r">${amt(v, 'EUR', null)}</td>`;
  const cellDay = (eur, gbp) => `<td class="t-r"><span class="t-amt"><span class="t-orig">${fmt(eur, 'EUR')}</span>${L.settings.show !== 'orig' ? `<span class="t-gbp">${fmt(gbp)} on the day</span>` : ''}</span></td>`;
  return appbar('France', `<div class="m-month"><button class="t-icon-btn" data-act="year" data-d="-1" aria-label="Previous year">${icon('left')}</button><strong>${ui.year}</strong><button class="t-icon-btn" data-act="year" data-d="1" aria-label="Next year">${icon('right')}</button></div>`) + `
  <p class="t-small t-muted" style="margin-bottom:var(--s4)">The CMB accounts are the gîtes’ money. Everything spent from them is a gîte cost unless it falls in your holiday dates, when it counts as joint holiday spending instead. Euros are exact (the bank’s figures, for URSSAF and the accountant); pounds use the rate on each day.</p>
  <section class="t-panel"><div class="t-panel-head m-wrap"><h2>Month by month</h2>${showSeg()}</div><div class="t-table-wrap"><table class="t-table"><thead><tr><th>Month</th><th class="t-r">In</th><th class="t-r">Costs</th><th class="t-r">Net</th></tr></thead><tbody>
  ${rows.length ? rows.map((r) => `<tr><td>${monthName(r.month).split(' ')[0]}</td>${cellDay(r.in, r.inGBP)}${cellDay(r.out, r.outGBP)}${cellDay(r.in + r.out, r.inGBP + r.outGBP)}</tr>`).join('') : `<tr><td colspan="4" class="t-muted">No gîte transactions in ${ui.year}.</td></tr>`}
  </tbody>${rows.length ? `<tfoot><tr><td>Year</td>${cellDay(tot.in, tot.inGBP)}${cellDay(tot.out, tot.outGBP)}${cellDay(tot.in + tot.out, tot.inGBP + tot.outGBP)}</tr></tfoot>` : ''}</table></div>
  <p class="t-xs t-faint m-top-gap">Bank lines only. Vrbo pays out net of commission, so “In” here is what reached CMB, not the gross turnover URSSAF counts. The gross figures stay on the owner page.</p></section>
  <div class="t-grid t-2 m-top-gap">
    <section class="t-panel"><h2>Costs by kind</h2><ul class="t-list">${Object.entries(cats).filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]).map(([k, v]) => `<li class="t-row"><span>${esc(bucket(k)?.name || 'Not yet sorted')}</span>${cell(v).replace(/<\/?td[^>]*>/g, '')}</li>`).join('') || '<li class="t-muted t-small">None yet.</li>'}</ul></section>
    <section class="t-panel"><div class="t-panel-head"><h2>Holiday dates</h2><button class="t-btn t-btn-secondary t-btn-sm" data-act="new-holiday">${icon('plus')}Add</button></div>
      <ul class="t-list">${L.holidays.length ? [...L.holidays].sort((a, b) => b.start.localeCompare(a.start)).map((h) => `<li class="t-row"><div><div class="t-main-line">${esc(h.label || 'Family holiday')}</div><div class="t-meta">${longDate(h.start)} to ${longDate(h.end)}${h.account_ids?.length ? ' · ' + esc(h.account_ids.map((id) => acct(id)?.name || '').join(', ')) : ''}</div></div><button class="t-icon-btn" data-act="del-holiday" data-id="${h.id}" aria-label="Remove ${esc(h.label || 'holiday')}">${icon('trash')}</button></li>`).join('') : '<li class="t-muted t-small">None yet. Add the dates you are there, and spending from the French accounts in those dates is counted as holiday, not gîte cost.</li>'}</ul>
      <p class="t-small m-top-gap">Holiday spending in ${ui.year}: ${amt(holTot, 'EUR')}</p></section>
  </div>`;
}

// ---------- bills (9 Dec 2026) ----------
// Big payments that come round on a date. lib/bills.js decides what is paid;
// this draws the year as twelve months and the next 60 days.
const DUE_STATE = { paid: ['Paid', 't-ok'], skipped: ['Not due this time', ''], overdue: ['Not seen paid', 't-warn'], soon: ['Due soon', 't-accent'], upcoming: ['Coming up', ''] };
const dueTag = (s) => `<span class="t-tag ${DUE_STATE[s][1]}">${DUE_STATE[s][0]}</span>`;
const shortDate = (d) => longDate(d).replace(/ \d{4}$/, '');
const liveBills = () => L.bills.filter((b) => !b.archived);
function dueRow(r) {
  return `<li class="t-row t-clickable" data-act="open-due" data-id="${r.bill.id}" data-due="${r.due}" tabindex="0" role="button"><div><div class="t-main-line">${esc(r.bill.name)}</div><div class="t-meta">${longDate(r.due)} · ${dueTag(r.status)}${r.paid ? ` · ${r.paid.manual ? 'marked paid' : 'paid'} ${shortDate(r.paid.date)}` : ''}</div></div>${r.amount ? amt(-r.amount, r.currency, r.paid?.date) : '<span class="t-small t-muted">Varies</span>'}</li>`;
}
function billsPanel() {
  const sb = splitBills(L.bills, L.accounts), d = dueAhead(sb.household, L.txns, todayISO(), 60, fxo()), f = dueAhead(sb.french, L.txns, todayISO(), 60, fxo());
  const body = !liveBills().length
    ? `<p class="t-muted t-small">No bills yet. Add the yearly ones (insurance, rates, French taxes) and they show here before they are due.</p>`
    : d.rows.length
      ? `<p class="t-small">Hold back <strong class="t-num">${gbpStr(d.gbp)}</strong> for ${d.rows.length} bill${d.rows.length === 1 ? '' : 's'}${d.missingRate ? ' (some left out: no rate yet)' : ''}.</p><ul class="t-list">${d.rows.slice(0, 6).map(dueRow).join('')}</ul>${d.rows.length > 6 ? `<p class="t-xs t-faint">And ${d.rows.length - 6} more on the Bills page.</p>` : ''}`
      : '<p class="t-muted t-small">Nothing due in the next 60 days.</p>';
  return `<section class="t-panel" data-wash="sand"><div class="t-panel-head"><h2>Bills due in the next 60 days</h2><a class="t-btn t-btn-quiet t-btn-sm" href="#bills">All bills</a></div>${body}${f.rows.length ? `<a class="m-apart" href="#bills"><span>French bills<small>${f.rows.length} due, paid from the gîtes’ money</small></span><b>${gbpStr(f.gbp)}</b></a>` : ''}</section>`;
}
function bills() {
  const today = todayISO(), y = ui.year, fx = fxo(), live = liveBills();
  const head = appbar('Bills', `<div class="m-month"><button class="t-icon-btn" data-act="year" data-d="-1" aria-label="Previous year">${icon('left')}</button><strong>${y}</strong><button class="t-icon-btn" data-act="year" data-d="1" aria-label="Next year">${icon('right')}</button></div>`);
  if (!live.length) return head + `<section class="t-panel t-empty"><h3>No bills yet</h3><p>Add the big ones that come round each year: insurance, the parish rates, French property tax, URSSAF, yearly subscriptions. Give each the words its bank line carries, and it shows as paid when the statement comes in.</p><div class="t-actions"><button class="t-btn t-btn-primary" data-act="new-bill">${icon('plus')}Add a bill</button></div></section>`;
  const rows = billDates(L.bills, L.txns, { from: `${y}-01-01`, to: `${y}-12-31`, today });
  const sb = splitBills(L.bills, L.accounts), frenchIds = new Set(sb.french.map((b) => b.id)), isFrench = (r) => frenchIds.has(r.bill.id);
  const ahead = dueAhead(sb.household, L.txns, today, 60, fx), aside = setAside(sb.household, fx);
  const aheadF = dueAhead(sb.french, L.txns, today, 60, fx), asideF = setAside(sb.french, fx);
  const apart = (v) => (sb.french.some((b) => !b.archived) ? `<span class="t-small t-muted">French bills apart: ${gbpStr(v)}</span>` : '');
  const g = (r) => (r.currency === 'GBP' ? r.amount : toGBP(r.amount, r.currency, { ...fx, mode: 'day', date: r.paid?.date || r.due }) || 0);
  const paid = rows.filter((r) => r.status === 'paid'), paidYear = paid.filter((r) => !isFrench(r)).reduce((s, r) => s + g(r), 0), paidF = paid.filter(isFrench).reduce((s, r) => s + g(r), 0);
  const leftYear = rows.filter((r) => !isFrench(r) && ['overdue', 'soon', 'upcoming'].includes(r.status)).reduce((s, r) => s + g(r), 0);
  const nowMonth = today.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`).map((m) => {
    const rs = rows.filter((r) => r.due.startsWith(m)), tot = rs.filter((r) => !isFrench(r)).reduce((s, r) => s + g(r), 0), totF = rs.filter(isFrench).reduce((s, r) => s + g(r), 0);
    return `<section class="m-cal-month" ${m === nowMonth ? 'aria-current="date"' : ''}><div class="m-cal-head"><h3>${monthName(m).split(' ')[0]}</h3>${tot ? `<span class="t-num t-small">${gbpStr(tot)}</span>` : ''}</div>${totF ? `<p class="t-xs t-faint">French bills apart: <span class="t-num">${gbpStr(totF)}</span></p>` : ''}
      ${rs.length ? `<ul class="m-cal-list">${rs.map((r) => `<li class="m-cal-bill" data-state="${r.status}" data-act="open-due" data-id="${r.bill.id}" data-due="${r.due}" tabindex="0" role="button" aria-label="${esc(r.bill.name)}, ${longDate(r.due)}, ${DUE_STATE[r.status][0]}"><span class="m-cal-day t-num">${+r.due.slice(8)}</span><span class="m-cal-name">${esc(r.bill.name)}<span class="t-xs t-faint">${DUE_STATE[r.status][0]}${r.paid ? ' ' + shortDate(r.paid.date) : ''}</span></span><span class="t-num t-small">${r.amount ? fmt(r.amount, r.currency) : '–'}</span></li>`).join('')}</ul>` : '<p class="t-xs t-faint">Nothing due.</p>'}</section>`;
  }).join('');
  const sorted = [...live].sort((a, b) => a.name.localeCompare(b.name));
  const next = (b) => billDates([b], L.txns, { from: today, to: `${+today.slice(0, 4) + 2}-12-31`, today }).find((r) => r.status !== 'paid' && r.status !== 'skipped');
  const table = (title, bs) => { const own = sorted.filter((b) => bs.includes(b)); return own.length ? `<section class="t-panel m-top-gap"><div class="t-panel-head"><h2>${title}</h2></div>
    <div class="t-table-wrap"><table class="t-table"><thead><tr><th>Bill</th><th>Repeats</th><th>Next due</th><th class="t-r">Amount</th><th class="t-r">Each month</th></tr></thead><tbody>
    ${own.map((b) => { const n = next(b); const per = b.amount ? Math.round(b.amount / (REPEATS[b.repeat] || 12)) : 0; return `<tr class="m-item-row" data-act="edit-bill" data-id="${b.id}" tabindex="0" title="Change this bill"><td>${esc(b.name)}<div class="t-xs t-faint">${esc([bucket(b.bucket_id)?.name, b.account_id && acct(b.account_id)?.name].filter(Boolean).join(' · '))}</div></td><td>${REPEAT_NAMES[b.repeat] || 'Every year'}</td><td>${n ? longDate(n.due) : '–'}</td><td class="t-r">${b.amount ? amt(-b.amount, b.currency) : 'Varies'}</td><td class="t-r">${per ? amt(-per, b.currency) : '–'}</td></tr>`; }).join('')}
    </tbody></table></div></section>` : ''; };
  return head + `
  <div class="t-grid t-3">
    <section class="t-panel t-hero" data-wash="teal"><span class="t-label">Due in the next 60 days</span><span class="t-value">${gbpStr(ahead.gbp)}</span><span class="t-sub">${ahead.rows.length} bill${ahead.rows.length === 1 ? '' : 's'} still to pay, in pounds at today’s rate${ahead.rows.some((r) => r.status === 'overdue') ? ', including some whose date has passed with no payment seen' : ''}.</span>${apart(aheadF.gbp)}</section>
    <section class="t-panel t-stat" data-wash="blue"><span class="t-small t-muted">Put aside each month</span><span class="t-value">${gbpStr(aside.total)}</span><span class="t-xs t-faint">Every household bill spread over the months between its dates.</span>${apart(asideF.total)}</section>
    <section class="t-panel t-stat" data-wash="sand"><span class="t-small t-muted">Paid in ${y}</span><span class="t-value">${gbpStr(paidYear)}</span><span class="t-xs t-faint">${leftYear ? `${gbpStr(leftYear)} still to come or not seen paid.` : 'Nothing left this year.'}</span>${apart(paidF)}</section>
  </div>
  <section class="t-panel m-top-gap"><div class="t-panel-head"><h2>Month by month</h2><button class="t-btn t-btn-primary t-btn-sm" data-act="new-bill">${icon('plus')}Add a bill</button></div>
    <p class="m-cal-key t-xs">${['paid', 'soon', 'overdue', 'upcoming'].map((s) => `<span class="m-cal-bill" data-state="${s}"><span class="m-cal-day"></span>${DUE_STATE[s][0]}</span>`).join('')}</p>
    <div class="m-cal">${months}</div>
    <p class="t-xs t-faint m-top-gap">Tap a bill to see the payment that paid it, or to mark it paid by hand. A bill shows as paid when a bank line with its words and about its amount comes in up to six weeks either side of a yearly date (three weeks for quarterly, nine days for monthly). Month totals in pounds are the household’s; French bills are paid from the gîtes’ money and shown apart, at the rate on the day.</p></section>
  ${table('Household bills', sb.household)}${table('French bills', sb.french)}`;
}
function billBucketOptions(sel) {
  const groups = {};
  for (const b of L.buckets.filter((b) => !b.archived && b.kind !== 'income')) (groups[b.kind === 'business' ? 'Gîte business' : b.group] ||= []).push(b);
  return `<option value="">No bucket</option>` + Object.entries(groups).map(([g, bs]) => `<optgroup label="${esc(g)}">${bs.map((b) => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</optgroup>`).join('');
}
function billSheet(id) {
  const b = id ? L.bills.find((x) => x.id === id) : { name: '', amount: 0, currency: 'GBP', first_due: '', repeat: 'yearly', match: '', account_id: null, bucket_id: null, note: '' };
  sheet(id ? esc(b.name) : 'Add a bill', `<div class="t-form">
    <label class="t-field"><span>Name</span><input class="t-input" id="bl-name" placeholder="e.g. Gîte insurance" value="${esc(b.name)}"></label>
    <div class="t-form t-2"><label class="t-field"><span>Usual amount</span><input class="t-input t-num" id="bl-amount" inputmode="decimal" placeholder="0.00" value="${b.amount ? (b.amount / 100).toFixed(2) : ''}"><span class="t-help">Leave empty if it changes a lot.</span></label>
    <label class="t-field"><span>Currency</span><select class="t-select" id="bl-cur">${['GBP', 'EUR'].map((c) => `<option value="${c}" ${(b.currency || 'GBP') === c ? 'selected' : ''}>${c === 'GBP' ? 'Pounds' : 'Euros'}</option>`).join('')}</select></label>
    <label class="t-field"><span>Due date</span><input class="t-input" type="date" id="bl-due" value="${esc(b.first_due || '')}"><span class="t-help">The last or the next one; the rest follow from it.</span></label>
    <label class="t-field"><span>Repeats</span><select class="t-select" id="bl-repeat">${Object.entries(REPEAT_NAMES).map(([k, l]) => `<option value="${k}" ${b.repeat === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <label class="t-field"><span>Words on the bank line</span><input class="t-input" id="bl-match" placeholder="e.g. axa" value="${esc(b.match || '')}"><span class="t-help">A line with these words and about this amount counts as paying it. Separate alternatives with a bar: parish | rates.</span></label>
    <div class="t-form t-2"><label class="t-field"><span>Paid from</span><select class="t-select" id="bl-acc"><option value="">Any account</option>${L.accounts.map((a) => `<option value="${a.id}" ${a.id === b.account_id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    <label class="t-field"><span>Bucket</span><select class="t-select" id="bl-bucket">${billBucketOptions(b.bucket_id)}</select></label></div>
    <label class="t-field"><span>Note</span><input class="t-input" id="bl-note" value="${esc(b.note || '')}"></label>
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-bill" data-id="${id || ''}">${id ? 'Save' : 'Add'}</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button>
      ${id ? `<button class="t-btn t-btn-quiet" data-act="stop-bill" data-id="${id}">${icon('trash')}Stop tracking</button>` : ''}</div></div>`);
}
function saveBill(id) {
  const name = $('#bl-name').value.trim(), due = $('#bl-due').value;
  if (!name || !due) { toast('A bill needs a name and a due date.'); return; }
  const raw = $('#bl-amount').value.trim(), amount = raw ? parseAmount(raw) : 0;
  if (raw && amount == null) { toast('That amount isn’t a number.'); return; }
  const b = id ? L.bills.find((x) => x.id === id) : { id: 'bl-' + uid().slice(0, 8), marks: {}, seen: {} };
  const was = id ? JSON.parse(JSON.stringify(b)) : null;
  Object.assign(b, { name, amount: Math.abs(amount || 0), currency: $('#bl-cur').value, first_due: due, repeat: $('#bl-repeat').value, match: $('#bl-match').value.trim(), account_id: $('#bl-acc').value || null, bucket_id: $('#bl-bucket').value || null, note: $('#bl-note').value.trim() });
  if (!id) L.bills.push(b);
  billsSeen([b], L.txns, todayISO());
  const found = Object.keys(b.seen || {}).length;
  closeSheet();
  commit({ bills: { upsert: [b] } }, `${id ? 'Saved' : 'Added'}: ${found ? `paid ${found} time${found === 1 ? '' : 's'} in the bank lines` : b.match ? 'no payment found yet' : 'no words to find it by, so mark it paid by hand'}`,
    was ? () => { Object.assign(b, was); commit({ bills: { upsert: [b] } }, 'Put back'); } : () => { L.bills = L.bills.filter((x) => x !== b); commit({ bills: { delete: [b.id] } }, 'Put back'); });
}
function stopBill(id) {
  const b = L.bills.find((x) => x.id === id); b.archived = true; closeSheet();
  commit({ bills: { upsert: [b] } }, `${b.name} no longer tracked`, () => { b.archived = false; commit({ bills: { upsert: [b] } }, 'Put back'); });
}
function dueSheet(id, due) {
  const b = L.bills.find((x) => x.id === id); if (!b) return;
  const r = billDates([b], L.txns, { from: due, to: due, today: todayISO() })[0]; if (!r) return;
  const mark = b.marks?.[due], t = r.paid?.txn_id && L.txns.find((x) => x.id === r.paid.txn_id);
  sheet(`${esc(b.name)}, ${longDate(due)}`, `<div class="t-form">
    <p>${dueTag(r.status)}</p>
    ${t ? `<ul class="t-list"><li class="t-row"><div><div class="t-main-line">${esc(t.payee)}</div><div class="t-meta">${longDate(t.date)} · ${esc(acct(t.account_id)?.name || '')}</div></div>${amt(t.amount, t.currency, t.date)}</li></ul><p class="t-small t-muted">This bank line paid it. If it is the wrong line, change the bill’s words or amount.</p>` : ''}
    ${r.paid?.manual ? `<p class="t-small">You marked it paid on ${longDate(r.paid.date)}${r.paid.note ? `: ${esc(r.paid.note)}` : ''}.</p>` : ''}
    ${!r.paid && r.status !== 'skipped' ? `<p class="t-small t-muted">${r.status === 'overdue' ? 'No bank line has paid it yet. If it was paid another way, mark it here.' : 'Not paid yet.'}</p>
      <div class="t-form t-2"><label class="t-field"><span>Paid on</span><input class="t-input" type="date" id="due-date" value="${todayISO()}"></label><label class="t-field"><span>How (optional)</span><input class="t-input" id="due-note" placeholder="Cheque, another card"></label></div>` : ''}
    <div class="t-actions">
      ${!r.paid && r.status !== 'skipped' ? `<button class="t-btn t-btn-primary" data-act="mark-due" data-id="${id}" data-due="${due}" data-v="paid">${icon('check')}Mark as paid</button><button class="t-btn t-btn-secondary" data-act="mark-due" data-id="${id}" data-due="${due}" data-v="skipped">Not due this time</button>` : ''}
      ${mark ? `<button class="t-btn t-btn-secondary" data-act="mark-due" data-id="${id}" data-due="${due}" data-v="clear">Undo my mark</button>` : ''}
      <button class="t-btn t-btn-quiet" data-act="edit-bill" data-id="${id}">Change the bill</button></div></div>`);
}
function markDue(id, due, v) {
  const b = L.bills.find((x) => x.id === id), was = JSON.parse(JSON.stringify(b.marks || {}));
  b.marks ||= {};
  if (v === 'clear') delete b.marks[due];
  else b.marks[due] = v === 'paid' ? { status: 'paid', date: $('#due-date')?.value || todayISO(), note: $('#due-note')?.value.trim() || '' } : { status: 'skipped' };
  billsSeen([b], L.txns, todayISO()); closeSheet();
  commit({ bills: { upsert: [b] } }, v === 'paid' ? 'Marked paid' : v === 'skipped' ? 'Marked not due this time' : 'Mark taken off',
    () => { b.marks = was; billsSeen([b], L.txns, todayISO()); commit({ bills: { upsert: [b] } }, 'Put back'); });
}

// ---------- subscriptions (29 Dec 2026) ----------
// Every membership that renews by itself and what it is for. lib/subs.js has
// the dates, totals and the search for ones not on the list yet.
const PER = { weekly: 'a week', monthly: 'a month', quarterly: 'a quarter', yearly: 'a year' };
const usdMissing = () => !latestRate(L.settings.rates, 'USD');
function subRow(s) {
  const today = todayISO(), st = subState(s, today), next = nextPayment(s, today), since = chargedSince(s, L.txns, fxo());
  const when = st === 'active' ? (next ? `Next payment ${longDate(next)}` : 'No payment date') : st === 'ending' ? `Works until ${longDate(s.access_until)}` : s.access_until ? `Ended ${longDate(s.access_until)}` : 'Cancelled';
  const url = safeUrl(s.manage_url);
  return `<li class="t-row t-clickable" data-act="edit-sub" data-id="${s.id}" tabindex="0" role="button"><div><div class="t-main-line">${esc(s.name)}</div>
    <div class="t-small ${s.purpose ? 't-muted' : ''}">${s.purpose ? esc(s.purpose) : '<span class="t-tag t-warn">Say what it is for</span>'}</div>
    <div class="t-meta">${when}${since.length ? ` · <span class="t-tag t-fail">Charged ${shortDate(since[0].date)} after you cancelled</span>` : ''} · ${who(s.owner)}${url ? ` · <a href="${esc(url)}" target="_blank" rel="noopener" data-act="link">Manage</a>` : ''}</div>${s.note ? `<div class="t-xs t-faint">${esc(s.note)}</div>` : ''}</div>
    <div class="m-sub-amt">${s.amount ? amt(-s.amount, s.currency) : '<span class="t-small t-muted">Varies</span>'}<span class="t-xs t-faint">${PER[s.repeat] || ''}</span></div></li>`;
}
let subFound = [];
function subs() {
  const today = todayISO(), fx = fxo(), live = L.subscriptions.filter((s) => !s.archived), tot = subTotals(live, today, fx, 31);
  const active = live.filter((s) => s.status !== 'cancelled').sort((a, b) => (nextPayment(a, today) || '9').localeCompare(nextPayment(b, today) || '9') || a.name.localeCompare(b.name));
  const gone = live.filter((s) => s.status === 'cancelled').sort((a, b) => (b.access_until || '').localeCompare(a.access_until || ''));
  subFound = findSubs({ txns: L.txns, buckets: L.buckets, subs: L.subscriptions, bills: L.bills, notSubs: L.settings.notSubs || [], fx });
  const last = L.txns.reduce((m, t) => (t.date > m ? t.date : m), '');
  const foundRow = (f, i) => `<li class="t-row"><div><div class="t-main-line">${esc(f.name)}</div><div class="t-meta">${f.once ? `Paid once, ${longDate(f.last)}` : `${SUB_REPEATS[f.repeat]}, ${f.count} payments, last ${longDate(f.last)}`}</div></div>${amt(-f.amount, f.currency, f.last)}<div class="t-actions m-sub-acts"><button class="t-btn t-btn-secondary t-btn-sm" data-act="add-found" data-i="${i}">${icon('plus')}Add</button><button class="t-btn t-btn-quiet t-btn-sm" data-act="not-sub" data-i="${i}">Not a subscription</button></div></li>`;
  const list = (once) => subFound.map((f, i) => (!!f.once === once ? foundRow(f, i) : '')).join('');
  const regular = list(false), once = list(true);
  return appbar('Subscriptions', `<button class="t-btn t-btn-primary" data-act="new-sub">${icon('plus')}Add</button>`) + `
  <div class="t-grid t-3">
    <section class="t-panel t-hero" data-wash="teal"><span class="t-label">Each month</span><span class="t-value">${gbpStr(tot.month)}</span><span class="t-sub">${active.length} active, yearly ones spread over the year, in pounds at today’s rate.${tot.missingRate ? ' Some are left out: no exchange rate yet.' : ''}</span></section>
    <section class="t-panel t-stat" data-wash="blue"><span class="t-small t-muted">Each year</span><span class="t-value">${gbpStr(tot.year)}</span><span class="t-xs t-faint">If you keep them all.</span></section>
    <section class="t-panel t-stat" data-wash="sand"><span class="t-small t-muted">Next 31 days</span><span class="t-value">${gbpStr(tot.soon)}</span><span class="t-xs t-faint">${tot.soonCount} payment${tot.soonCount === 1 ? '' : 's'} due.</span></section>
  </div>
  <section class="t-panel m-top-gap"><div class="t-panel-head"><h2>Active</h2></div>${active.length ? `<ul class="t-list">${active.map(subRow).join('')}</ul>` : '<p class="t-muted t-small">None yet. Add one, or pick from the ones found in your bank lines below.</p>'}</section>
  ${gone.length ? `<section class="t-panel m-top-gap"><div class="t-panel-head"><h2>Cancelled</h2></div><ul class="t-list">${gone.map(subRow).join('')}</ul></section>` : ''}
  ${subFound.length ? `<section class="t-panel m-top-gap"><div class="t-panel-head"><h2>Found in your bank lines</h2></div><p class="t-small t-muted">These look like subscriptions but are not on your list. Bank lines go up to ${longDate(last)}.</p>
    ${regular ? `<h3 class="m-sub-h">Paid regularly</h3><ul class="t-list">${regular}</ul>` : ''}${once ? `<h3 class="m-sub-h">Paid once in the last year, so perhaps yearly</h3><ul class="t-list">${once}</ul>` : ''}</section>` : ''}`;
}
function subSheet(id, from) {
  const today = todayISO(), hint = from ? subHint(from.name) : {};
  const s = id ? L.subscriptions.find((x) => x.id === id)
    : { name: '', purpose: '', amount: 0, currency: 'GBP', repeat: 'monthly', next_due: '', status: 'active', owner: 'stewart', match: '', manage_url: '', note: '',
      ...(from ? { name: from.name, amount: from.amount, currency: from.currency, repeat: from.repeat, next_due: nextPayment({ next_due: from.last, repeat: from.repeat }, today), owner: from.owner, match: from.match, purpose: hint.purpose, manage_url: hint.manage_url } : {}) };
  const paid = id ? subPayments(s, L.txns, fxo()).slice(0, 6) : [], off = s.status === 'cancelled', url = safeUrl(s.manage_url);
  const opts = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
  sheet(id ? esc(s.name) : 'Add a subscription', `<div class="t-form">
    ${hint.help ? `<p class="t-notice">${icon('info')}<span>${hint.help}</span></p>` : ''}
    <label class="t-field"><span>Name</span><input class="t-input" id="sb-name" placeholder="e.g. Netflix" value="${esc(s.name)}"></label>
    <label class="t-field"><span>What it is for</span><input class="t-input" id="sb-purpose" placeholder="e.g. Weekly flexibility classes" value="${esc(s.purpose || '')}"></label>
    <div class="t-form t-2"><label class="t-field"><span>Price</span><input class="t-input t-num" id="sb-amount" inputmode="decimal" placeholder="0.00" value="${s.amount ? (s.amount / 100).toFixed(2) : ''}"></label>
    <label class="t-field"><span>Currency</span><select class="t-select" id="sb-cur">${opts({ GBP: 'Pounds', EUR: 'Euros', USD: 'Dollars' }, s.currency || 'GBP')}</select></label>
    <label class="t-field"><span>Renews</span><select class="t-select" id="sb-repeat">${opts(SUB_REPEATS, s.repeat)}</select></label>
    <label class="t-field"><span>Whose</span><select class="t-select" id="sb-owner">${opts(Object.fromEntries(PEOPLE.map((p) => [p.id, p.name])), s.owner)}</select></label>
    <label class="t-field"><span>Status</span><select class="t-select" id="sb-status">${opts({ active: 'Active', cancelled: 'Cancelled' }, s.status)}</select></label>
    <label class="t-field" id="sb-next-f" ${off ? 'hidden' : ''}><span>Next payment</span><input class="t-input" type="date" id="sb-next" value="${esc((s.status !== 'cancelled' && nextPayment(s, today)) || s.next_due || '')}"></label>
    <label class="t-field" id="sb-until-f" ${off ? '' : 'hidden'}><span>Works until</span><input class="t-input" type="date" id="sb-until" value="${esc(s.access_until || (id && !off && nextPayment(s, today)) || '')}"></label></div>
    <p class="t-help" id="sb-off-help" ${off ? '' : 'hidden'}>This only records it. Cancel it with the company too${url ? `: <a href="${esc(url)}" target="_blank" rel="noopener">open its page</a>` : ''}.</p>
    <label class="t-field"><span>Where to manage or cancel it</span><input class="t-input" type="url" id="sb-url" placeholder="https://" value="${esc(s.manage_url || '')}"></label>
    <label class="t-field"><span>Words on the bank line</span><input class="t-input" id="sb-match" placeholder="e.g. netflix" value="${esc(s.match || '')}"><span class="t-help">Finds its payments, and warns you if it is charged after you cancel.</span></label>
    <label class="t-field"><span>Note</span><input class="t-input" id="sb-note" value="${esc(s.note || '')}"></label>
    ${id ? `<div><h3>Payments seen</h3>${paid.length ? `<ul class="t-list">${paid.map((t) => `<li class="t-row"><div><div class="t-main-line">${esc(t.payee)}</div><div class="t-meta">${longDate(t.date)} · ${esc(acct(t.account_id)?.name || '')}</div></div>${amt(t.amount, t.currency, t.date)}</li>`).join('')}</ul>` : `<p class="t-small t-muted">${s.match ? 'None in the bank lines so far.' : 'Add the words on its bank line to see them.'}</p>`}</div>` : ''}
    <div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-sub" data-id="${id || ''}">${id ? 'Save' : 'Add'}</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button>
      ${id ? `<button class="t-btn t-btn-quiet" data-act="drop-sub" data-id="${id}">${icon('trash')}Remove from the list</button>` : ''}</div></div>`);
}
function saveSub(id) {
  const v = (k) => $('#sb-' + k).value.trim(), name = v('name'), status = v('status'), raw = v('amount'), amount = raw ? parseAmount(raw) : 0;
  if (!name) { toast('A subscription needs a name.'); return; }
  if (raw && amount == null) { toast('That price isn’t a number.'); return; }
  if (status === 'active' && !v('next')) { toast('Add the next payment date.'); return; }
  if (v('url') && !safeUrl(v('url'))) { toast('The web address should start with https://'); return; }
  const s = id ? L.subscriptions.find((x) => x.id === id) : { id: 'sb-' + uid().slice(0, 8) }, was = JSON.parse(JSON.stringify(s));
  const cancelled = status === 'cancelled';
  Object.assign(s, { name, purpose: v('purpose'), amount: Math.abs(amount || 0), currency: v('cur'), repeat: v('repeat'), next_due: v('next') || s.next_due || '', owner: v('owner'), status,
    cancelled_on: cancelled ? s.cancelled_on || todayISO() : null, access_until: cancelled ? v('until') || null : null, match: v('match'), manage_url: v('url'), note: v('note') });
  if (!id) L.subscriptions.push(s);
  closeSheet();
  commit({ subscriptions: { upsert: [s] } }, id ? 'Saved' : 'Added',
    id ? () => { for (const k of Object.keys(s)) if (!(k in was)) delete s[k]; Object.assign(s, was); commit({ subscriptions: { upsert: [s] } }, 'Put back'); }
      : () => { L.subscriptions = L.subscriptions.filter((x) => x !== s); commit({ subscriptions: { delete: [s.id] } }, 'Put back'); });
}
function dropSub(id) {
  const s = L.subscriptions.find((x) => x.id === id); s.archived = true; closeSheet();
  commit({ subscriptions: { upsert: [s] } }, `${s.name} removed from the list`, () => { s.archived = false; commit({ subscriptions: { upsert: [s] } }, 'Put back'); });
}
function notSub(i) {
  const f = subFound[i]; if (!f) return;
  L.settings.notSubs = [...(L.settings.notSubs || []), f.key];
  commit({ settings: {} }, `${f.name} left off`, () => { L.settings.notSubs = L.settings.notSubs.filter((k) => k !== f.key); commit({ settings: {} }, 'Put back'); });
}

// ---------- settings ----------
function settings() {
  const s = L.settings, rate = latestRate(s.rates, 'EUR'), cfg = store.serverConfig();
  const seg = (k, opts) => `<div class="t-seg" role="group">${opts.map(([v, l]) => `<button data-act="set" data-k="${k}" data-v="${v}" aria-pressed="${s[k] === v}">${l}</button>`).join('')}</div>`;
  return appbar('Settings') + `<div class="t-grid t-2">
  <section class="t-panel"><h2>Currency</h2><div class="t-form">
    <div class="t-field"><span>Show euro amounts as</span>${seg('show', [['both', 'Euros and pounds'], ['orig', 'Euros only'], ['gbp', 'Pounds first']])}</div>
    <div class="t-field"><span>Convert to pounds at</span>${seg('fxMode', [['today', 'Today’s rate'], ['day', 'Rate on the day']])}<span class="t-help">Today’s rate: what it is all worth now. Rate on the day: what it cost then. The France page always uses the rate on the day.</span></div>
    <p class="t-small">${rate ? `€1 = £${rate.rate.toFixed(4)} (European Central Bank, ${longDate(rate.date)}).` : 'No rate yet.'} <button class="t-btn t-btn-quiet t-btn-sm" data-act="rates">Update rates</button></p></div></section>
  <section class="t-panel"><h2>Where the ledger is kept</h2><p class="t-small t-muted">${cfg ? `Server: ${esc(cfg.url)}. This device keeps a copy.` : 'On this device only, until the server is switched on.'} Now reading from: ${esc(WHERE)}.</p>
    <div class="t-form m-top-gap"><label class="t-field"><span>Server address</span><input class="t-input" id="srv-url" placeholder="https://….supabase.co/functions/v1/money" value="${esc(cfg?.url || SERVER)}"></label><label class="t-field"><span>Money key</span><input class="t-input" id="srv-key" type="password" autocomplete="off" value="${esc(cfg?.key || '')}"></label>
    <div class="t-actions"><button class="t-btn t-btn-secondary" data-act="srv-save">Connect</button>${cfg ? '<button class="t-btn t-btn-secondary" data-act="srv-push">Send this device’s ledger to the server</button><button class="t-btn t-btn-quiet" data-act="srv-off">Disconnect</button>' : ''}</div></div>
    <div class="t-actions m-top-gap"><button class="t-btn t-btn-secondary" data-act="export">Download a backup</button></div></section>
  </div>
  <section class="t-panel m-top-gap"><div class="t-panel-head"><h2>Accounts</h2><button class="t-btn t-btn-secondary t-btn-sm" data-act="new-account">${icon('plus')}Add</button></div>
    <div class="t-table-wrap"><table class="t-table"><thead><tr><th>Name</th><th>Bank</th><th>Last 4</th><th>Balance</th><th>on</th><th>Currency</th><th>Whose by default</th><th>Kind</th><th></th></tr></thead><tbody>
    ${L.accounts.map((a) => `<tr data-acc="${a.id}"><td><input class="t-input" data-a="name" value="${esc(a.name)}" aria-label="Name"></td><td><input class="t-input" data-a="bank" value="${esc(a.bank || '')}" aria-label="Bank"></td><td><input class="t-input" data-a="number_tail" value="${esc(a.number_tail || '')}" maxlength="4" style="width:72px" aria-label="Last 4 digits"></td>
      <td><input class="t-input t-num" data-a="anchor_amount" inputmode="decimal" style="width:120px" value="${a.anchor ? (a.anchor.amount / 100).toFixed(2) : ''}" aria-label="Balance from the bank"></td><td><input class="t-input" type="date" data-a="anchor_date" value="${a.anchor?.date || ''}" aria-label="Balance date"></td>
      <td><select class="t-select" data-a="currency" aria-label="Currency"><option ${a.currency === 'GBP' ? 'selected' : ''}>GBP</option><option ${a.currency === 'EUR' ? 'selected' : ''}>EUR</option></select></td>
      <td><select class="t-select" data-a="owner" aria-label="Whose">${PEOPLE.map((p) => `<option value="${p.id}" ${a.owner === p.id ? 'selected' : ''}>${p.name}</option>`).join('')}</select></td>
      <td><select class="t-select" data-a="scope" aria-label="Kind"><option value="household" ${a.scope === 'household' ? 'selected' : ''}>Household</option><option value="business" ${a.scope === 'business' ? 'selected' : ''}>Gîte business</option></select></td>
      <td><label class="t-check"><input type="checkbox" data-a="archived" ${a.archived ? 'checked' : ''}>Hide</label></td></tr>`).join('')}</tbody></table></div>
    <div class="t-actions m-top-gap"><button class="t-btn t-btn-primary" data-act="save-accounts">Save accounts</button></div></section>
  <section class="t-panel m-top-gap"><div class="t-panel-head"><h2>Buckets</h2><button class="t-btn t-btn-secondary t-btn-sm" data-act="new-bucket">${icon('plus')}Add</button></div>
    <div class="t-table-wrap"><table class="t-table"><thead><tr><th>Name</th><th>Group</th><th class="t-r">Monthly target</th><th>Carry over</th><th></th></tr></thead><tbody>
    ${L.buckets.map((b) => `<tr data-bk="${b.id}"><td><input class="t-input" data-b="name" value="${esc(b.name)}" aria-label="Name"></td><td><input class="t-input" data-b="group" value="${esc(b.group)}" aria-label="Group"></td><td class="t-r"><input class="t-input t-num" data-b="target" inputmode="decimal" style="width:110px" value="${b.target ? (b.target / 100).toFixed(2) : ''}" aria-label="Target"></td><td><input type="checkbox" data-b="rollover" ${b.rollover !== false ? 'checked' : ''} aria-label="Carry over"></td><td><label class="t-check"><input type="checkbox" data-b="archived" ${b.archived ? 'checked' : ''}>Hide</label></td></tr>`).join('')}</tbody></table></div>
    <div class="t-actions m-top-gap"><button class="t-btn t-btn-primary" data-act="save-buckets">Save buckets</button></div></section>
  <div class="t-grid t-2 m-top-gap">
  <section class="t-panel"><h2>Rules</h2><p class="t-small t-muted">Made when you tick “Always” in review. Auto rules file silently; the others only suggest.</p><ul class="t-list">${L.rules.map((r) => `<li class="t-row"><div><div class="t-main-line">${esc(r.match.value || 'everything')}${r.match.direction ? (r.match.direction === 'in' ? ' (money in)' : ' (money out)') : ''}</div><div class="t-meta">→ ${esc(bucket(r.set.bucket_id)?.name || '')} ${r.set.owner ? who(r.set.owner) : ''} ${r.set.scope ? esc(r.set.scope) : ''}</div></div><div class="t-actions"><label class="t-check"><input type="checkbox" data-act="rule-auto" data-id="${r.id}" ${r.auto ? 'checked' : ''}>Auto</label><button class="t-icon-btn" data-act="del-rule" data-id="${r.id}" aria-label="Delete rule">${icon('trash')}</button></div></li>`).join('')}</ul></section>
  <section class="t-panel"><div class="t-panel-head"><h2>Projects</h2><a class="t-btn t-btn-secondary t-btn-sm" href="#projects">Open projects</a></div><ul class="t-list">${L.projects.map((p) => `<li class="t-row"><div><div class="t-main-line">${esc(p.name)}</div><div class="t-meta">${esc(p.note || '')}${isFamily(p) ? ' · Family' : ''}${p.done ? ' · Finished' : ''}</div></div></li>`).join('')}</ul></section>
  </div>`;
}
function more() {
  return appbar('More') + `<section class="t-panel"><ul class="t-list m-menu">${VIEWS.filter(([id]) => !PHONE.includes(id)).map(([id, l, i]) => `<li><a href="#${id}">${icon(i)}${l}</a></li>`).join('')}</ul></section>`;
}

// ---------- sheet & toast ----------
function sheet(title, body) {
  $('#sheet').innerHTML = `<div class="t-sheet-head"><h2 id="sheet-title">${title}</h2><button class="t-icon-btn" data-act="close" aria-label="Close">${icon('close')}</button></div>${body}`;
  $('#sheet').dataset.open = 'true'; $('#scrim').dataset.open = 'true';
  setTimeout(() => ($('#sheet .t-form input, #sheet .t-form select') || $('#sheet').querySelector('input,select,button'))?.focus(), 50);
}
function closeSheet() { $('#sheet').dataset.open = 'false'; $('#scrim').dataset.open = 'false'; }
let toastTimer;
function toast(msg, undo) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  if (undo) t.querySelector('button').onclick = () => { t.dataset.open = 'false'; undo(); };
  t.dataset.open = 'true'; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.dataset.open = 'false'), undo ? 6000 : 3000);
}

// ---------- actions ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act],[data-edit-who]'); if (!el) return;
  if (el.dataset.editWho) { el.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b === el)); return; }
  const a = el.dataset.act, id = el.dataset.id;
  if (el.tagName === 'SELECT' || (el.tagName === 'INPUT' && el.type !== 'checkbox')) return;
  const T = id && L.txns.find((t) => t.id === id);
  switch (a) {
    case 'month': ui.month = addMonths(ui.month, +el.dataset.d); render(); break;
    case 'year': ui.year += +el.dataset.d; render(); break;
    case 'show': L.settings.show = el.dataset.v; commit({ settings: {} }); break;
    case 'joint': L.settings.jointView = el.dataset.v; commit({ settings: {} }); break;
    case 'set': L.settings[el.dataset.k] = el.dataset.v; commit({ settings: {} }); break;
    case 'who': T.owner = el.dataset.v; T.locked = [...new Set([...(T.locked || []), 'owner'])]; el.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b === el)); break;
    case 'confirm': confirmTxn(T, document.querySelector(`[data-always="${id}"]`)?.checked); break;
    case 'confirm-all': { const ready = L.txns.filter((t) => t.status === 'review' && t.bucket_id); ready.forEach((t) => { t.status = 'done'; }); commit({ txns: { upsert: ready } }, `${ready.length} confirmed`, () => { ready.forEach((t) => (t.status = 'review')); commit({ txns: { upsert: ready } }, 'Put back'); }); break; }
    case 'open-txn': openTxn(id); break;
    case 'save-txn': saveTxn(id); break;
    case 'add-split': { const t = L.txns.find((x) => x.id === $('[data-act=save-txn]').dataset.id); $('#splits').insertAdjacentHTML('beforeend', splitRow({}, $('#splits').children.length, t)); break; }
    case 'add-rline': $('#rlines').insertAdjacentHTML('beforeend', splitRow({}, $('#rlines').children.length, { scope: 'household' })); break;
    case 'close': closeSheet(); break;
    case 'edit-income': incomeSheet(id); break;
    case 'save-income': saveIncome(id); break;
    case 'del-income': dropIncome(id); break;
    case 'edit-loan': loanSheet(id); break;
    case 'save-loan': saveLoan(id); break;
    case 'go-projects': location.hash = 'projects'; break;
    case 'filter-bucket': ui.bucket = id; ui.q = ''; ui.acc = ''; ui.reviewOnly = false; closeSheet(); break;
    case 'do-import': doImport(+el.dataset.i); break;
    case 'drop-pend': ui.pending.splice(+el.dataset.i, 1); render(); break;
    case 'undo-import': undoImport(id); break;
    case 'new-receipt': receiptSheet(); break;
    case 'edit-receipt': receiptSheet(id); break;
    case 'save-receipt': saveReceipt(id); break;
    case 'del-receipt': { const r = L.receipts.find((x) => x.id === id); if (!confirm(`Delete the ${r.merchant} receipt?`)) break; const t = L.txns.find((x) => x.receipt_id === id); if (t) { t.receipt_id = null; t.splits = null; } L.receipts = L.receipts.filter((x) => x.id !== id); commit({ receipts: { delete: [id] }, txns: { upsert: t ? [t] : [] } }, 'Receipt deleted'); break; }
    case 'match-receipt': { const r = L.receipts.find((x) => x.id === id), t = L.txns.find((x) => x.id === el.dataset.t); const ch = { txns: { upsert: [] }, receipts: { upsert: [] } }; applyReceipt(r, t, ch); commit(ch, 'Matched'); break; }
    case 'copy-last': copyLastMonth(); break;
    case 'set-amounts': ui.setting = true; if (ui.view === 'budget') render(); else location.hash = 'budget'; break;
    case 'amounts-done': ui.setting = false; render(); break;
    case 'open-bucket': openBucket(id); break;
    case 'save-open-bucket': saveOpenBucket(id); break;
    case 'new-holiday': holidaySheet(); break;
    case 'save-holiday': saveHoliday(); break;
    case 'del-holiday': L.holidays = L.holidays.filter((h) => h.id !== id); reclassifyFrench(); commit({ holidays: { delete: [id] }, txns: { upsert: L.txns.filter((t) => acct(t.account_id)?.scope === 'business') } }, 'Holiday removed'); break;
    case 'rates': refreshRates(true, true); break;
    case 'srv-save': { const url = $('#srv-url').value.trim(), key = $('#srv-key').value.trim(); if (!url || !key) { toast('Enter the address and the key.'); break; } store.setServerConfig({ url, key }); boot('Connected'); break; }
    case 'srv-off': store.setServerConfig(null); boot('Disconnected: this device only'); break;
    case 'srv-push': store.pushAll(L).then(() => toast('Sent to the server')).catch((er) => toast('Could not send: ' + er.message)); break;
    case 'export': { const blob = new Blob([store.exportJSON(L)], { type: 'application/json' }); const u = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = u; link.download = `money-backup-${todayISO()}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); break; }
    case 'save-accounts': saveTable('acc', L.accounts, 'a', 'accounts'); break;
    case 'save-buckets': saveTable('bk', L.buckets, 'b', 'buckets'); break;
    case 'new-account': { const n = { id: uid(), name: 'New account', bank: '', currency: 'GBP', kind: 'current', owner: 'joint', scope: 'household', number_tail: null, opening: 0, anchor: null }; L.accounts.push(n); commit({ accounts: { upsert: [n] } }); break; }
    case 'new-bucket': { const n = { id: 'b-' + uid().slice(0, 8), name: 'New bucket', group: 'Everyday', kind: 'spend', target: null, rollover: true, archived: false }; L.buckets.push(n); commit({ buckets: { upsert: [n] } }); break; }
    case 'new-project': projectSheet(null, el.dataset.kind); break;
    case 'edit-project': projectSheet(id); break;
    case 'save-project': saveProject(id, el.dataset.kind); break;
    case 'add-pitem': $('#pitems').insertAdjacentHTML('beforeend', pItemRow()); $('#pitems .m-pline:last-child input').focus(); break;
    case 'del-pitem': el.closest('.m-pline').remove(); $('#sheet').dispatchEvent(new Event('input')); break;
    case 'new-item': itemSheet(id); break;
    case 'add-bucket': bucketSheet(); break;
    case 'save-bucket': saveBucket(); break;
    case 'edit-item': itemSheet(id, el.dataset.item); break;
    case 'save-item': saveItem(id, el.dataset.item); break;
    case 'del-item': deleteItem(id, el.dataset.item, +el.dataset.linked || 0); break;
    case 'move-lines': moveSheet(id, el.dataset.from || ''); break;
    case 'save-move': saveMove(id); break;
    case 'new-payment': paymentSheet(id); break;
    case 'save-payment': savePayment(id); break;
    case 'del-payment': { const p = L.projects.find((x) => x.id === id); const m = p.payments.find((x) => x.id === el.dataset.pay); p.payments = p.payments.filter((x) => x !== m); commit({ projects: { upsert: [p] } }, 'Payment removed', () => { p.payments.push(m); commit({ projects: { upsert: [p] } }, 'Put back'); }); break; }
    case 'new-bill': billSheet(); break;
    case 'edit-bill': billSheet(id); break;
    case 'save-bill': saveBill(id); break;
    case 'stop-bill': stopBill(id); break;
    case 'open-due': dueSheet(id, el.dataset.due); break;
    case 'mark-due': markDue(id, el.dataset.due, el.dataset.v); break;
    case 'new-sub': subSheet(); break;
    case 'edit-sub': subSheet(id); break;
    case 'add-found': subSheet(null, subFound[+el.dataset.i]); break;
    case 'not-sub': notSub(+el.dataset.i); break;
    case 'save-sub': saveSub(id); break;
    case 'drop-sub': dropSub(id); break;
    case 'del-rule': L.rules = L.rules.filter((r) => r.id !== id); commit({ rules: { delete: [id] } }, 'Rule deleted'); break;
    case 'rule-auto': { const r = L.rules.find((x) => x.id === id); r.auto = el.checked; commit({ rules: { upsert: [r] } }); break; }
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheet();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.t-row[data-act=open-txn]')) { e.preventDefault(); openTxn(e.target.dataset.id); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-act=open-due]')) { e.preventDefault(); dueSheet(e.target.dataset.id, e.target.dataset.due); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-act=edit-bill]')) { e.preventDefault(); billSheet(e.target.dataset.id); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.t-row[data-act=edit-sub]')) { e.preventDefault(); subSheet(e.target.dataset.id); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-act=edit-item]')) { e.preventDefault(); itemSheet(e.target.dataset.id, e.target.dataset.item); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-act=move-lines]')) { e.preventDefault(); moveSheet(e.target.dataset.id, ''); }
});
$('#scrim').addEventListener('click', closeSheet);
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.filter) { ui[el.dataset.filter] = el.type === 'checkbox' ? el.checked : el.value; render(); return; }
  if (el.id === 'sb-status') { const off = el.value === 'cancelled'; $('#sb-next-f').hidden = off; $('#sb-until-f').hidden = $('#sb-off-help').hidden = !off; return; }
  if (el.dataset.pitem) { setLineItem(el); return; }
  if (el.dataset.assign) { setAssign(el.dataset.assign, parseAmount(el.value) || 0); return; }
  // Keep an account choice on a waiting file, so bringing in another file doesn't reset it.
  if (el.dataset.pend != null) { const s = ui.pending[+el.dataset.pend]?.statements[+el.dataset.stmt]; if (s) s.accountId = el.value; return; }
  const id = el.dataset.id, T = id && L.txns.find((t) => t.id === id);
  if (!T) return;
  const lock = (k) => (T.locked = [...new Set([...(T.locked || []), k])]);
  if (el.dataset.act === 'bucket') { T.bucket_id = el.value || null; lock('bucket_id'); }
  if (el.dataset.act === 'project') { T.project_id = el.value || null; lock('project_id'); }
  if (el.dataset.act === 'scope') { T.scope = el.value; lock('scope'); render(); }
});
document.addEventListener('input', (e) => { if (e.target.dataset.filter === 'q') { ui.q = e.target.value; clearTimeout(window._q); window._q = setTimeout(() => { const pos = e.target.selectionStart; render(); const s = $('[data-filter=q]'); s.focus(); s.setSelectionRange(pos, pos); }, 250); } });

function confirmTxn(t, always) {
  if (!t.bucket_id && !t.transfer_id) { toast('Choose a bucket first.'); return; }
  t.status = 'done'; t.locked = [...new Set([...(t.locked || []), 'status', 'bucket_id', 'owner'])];
  const changes = { txns: { upsert: [t] } };
  if (always) {
    const r = { ...ruleFromTransaction(t), id: 'r-' + uid().slice(0, 8) };
    L.rules = L.rules.filter((x) => !(x.match.op === 'key' && x.match.value === r.match.value && x.match.direction === r.match.direction));
    L.rules.push(r); changes.rules = { upsert: [r] };
    // File the rest of this payee's waiting transactions the same way.
    const acc = acct(t.account_id);
    L.txns.filter((x) => x.status === 'review' && x.id !== t.id).forEach((x) => { const before = x.bucket_id; classify(x, { account: acct(x.account_id), holidays: L.holidays, rules: [r] }); if (x.rule_id === r.id) { x.status = x.flag ? 'review' : 'done'; changes.txns.upsert.push(x); } else x.bucket_id = before; });
  }
  commit(changes, always ? `Done. ${t.payee} will be filed the same way from now on.` : 'Done');
}
function setAssign(bucketId, amount) {
  const key = `${ui.month}|${bucketId}`;
  let a = L.allocations.find((x) => x.id === key);
  if (!a) { a = { id: key, month: ui.month, bucket_id: bucketId, amount: 0 }; L.allocations.push(a); }
  a.amount = amount; commit({ allocations: { upsert: [a] } });
}
function copyLastMonth() {
  const prev = addMonths(ui.month, -1), src = L.allocations.filter((a) => a.month === prev && a.amount);
  if (!src.length) { toast(`Nothing was assigned in ${monthName(prev)}.`); return; }
  const up = src.map((s) => { const key = `${ui.month}|${s.bucket_id}`; let a = L.allocations.find((x) => x.id === key); if (!a) { a = { id: key, month: ui.month, bucket_id: s.bucket_id, amount: 0 }; L.allocations.push(a); } a.amount = s.amount; return a; });
  commit({ allocations: { upsert: up } }, `Copied ${up.length} amounts from ${monthName(prev)}`);
}
function saveTable(rowAttr, list, fieldAttr, coll) {
  const up = [];
  document.querySelectorAll(`[data-${rowAttr}]`).forEach((tr) => {
    const o = list.find((x) => x.id === tr.dataset[rowAttr]); if (!o) return;
    tr.querySelectorAll(`[data-${fieldAttr}]`).forEach((f) => {
      const k = f.dataset[fieldAttr];
      o[k] = f.type === 'checkbox' ? f.checked : k === 'target' ? parseAmount(f.value) : f.value.trim() || null;
    });
    if (o.name == null) o.name = 'Unnamed';
    // Balance as the bank shows it on a date: the anchor every balance is worked from.
    if ('anchor_amount' in o) {
      const amt = parseAmount(o.anchor_amount), d = o.anchor_date;
      o.anchor = amt != null && d ? { amount: amt, date: d, manual: true } : o.anchor_amount === null ? null : o.anchor;
      delete o.anchor_amount; delete o.anchor_date;
    }
    up.push(o);
  });
  if (coll === 'accounts') reclassifyFrench();
  commit({ [coll]: { upsert: up }, ...(coll === 'accounts' ? { txns: { upsert: L.txns } } : {}) }, 'Saved');
}
function holidaySheet() {
  sheet('Add holiday dates', `<div class="t-form"><label class="t-field"><span>Name</span><input class="t-input" id="h-label" placeholder="Summer at the gîtes"></label><div class="t-form t-2"><label class="t-field"><span>From</span><input class="t-input" type="date" id="h-start"></label><label class="t-field"><span>To</span><input class="t-input" type="date" id="h-end"></label></div>
  <label class="t-field"><span>Spent from</span><select class="t-select" id="h-acc">${L.accounts.filter((a) => a.scope === 'business' && !a.archived).map((a) => `<option value="${a.id}" ${a.id === 'acc-cmb-2' ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="">All French accounts</option></select><span class="t-help">The account the trip was paid from. Bills and booking money on the other account stay gîte business.</span></label>
  <p class="t-help">French-account spending in these dates moves from gîte business to France holiday, and is flagged so you can check each line.</p><div class="t-actions"><button class="t-btn t-btn-primary" data-act="save-holiday">Save</button><button class="t-btn t-btn-secondary" data-act="close">Cancel</button></div></div>`);
}
function saveHoliday() {
  const acc = $('#h-acc').value;
  const h = { id: uid(), label: $('#h-label').value.trim(), start: $('#h-start').value, end: $('#h-end').value, account_ids: acc ? [acc] : [] };
  if (!h.start || !h.end || h.end < h.start) { toast('Enter a start and an end date.'); return; }
  L.holidays.push(h); const n = reclassifyFrench(); closeSheet();
  commit({ holidays: { upsert: [h] }, txns: { upsert: L.txns.filter((t) => acct(t.account_id)?.scope === 'business') } }, `Holiday added${n ? `: ${n} line${n === 1 ? '' : 's'} now count as holiday` : ''}`);
}
// Re-run the defaults on French lines a person has not set by hand. Transfers
// between our own accounts are left alone: they are not spending, and re-running
// them sent filed transfers back to review (25 Nov 2026, after a balance was set
// in Settings). A line whose status is locked keeps its question; one filed by
// an auto rule stays filed, as in tools/plan.js.
function reclassifyFrench() {
  let n = 0;
  for (const t of L.txns) {
    const a = acct(t.account_id), locked = t.locked || [];
    if (a?.scope !== 'business' || t.transfer_id || t.status === 'void' || locked.includes('scope')) continue;
    const before = t.scope;
    if (!locked.includes('status')) t.flag = null;
    classify(t, { account: a, holidays: L.holidays, rules: L.rules });
    const r = L.rules.find((x) => x.id === t.rule_id);
    if (!locked.includes('status') && r?.auto && (t.bucket_id || t.splits)) { t.status = 'done'; t.flag = null; }
    if (t.scope === 'holiday' && before !== 'holiday') n++;
  }
  return n;
}

async function refreshRates(force, loud) {
  const s = L.settings, age = s.ratesFetched ? Date.now() - Date.parse(s.ratesFetched) : Infinity;
  // Dollars are only for subscriptions priced in them (29 Dec 2026).
  if (!force && age < 6 * 3600e3 && !usdMissing()) return;
  const eur = L.txns.filter((t) => t.currency === 'EUR').map((t) => t.date).sort()[0];
  try {
    const now = await fetchRates({ currencies: ['EUR', 'USD'] });
    const hist = eur ? await fetchRates({ currencies: ['EUR'], from: eur }) : {};
    s.rates = mergeRates(mergeRates(s.rates, hist), now); s.ratesFetched = new Date().toISOString();
    await store.save(L, { settings: {} }); render();
    if (loud) toast('Rates updated');
  } catch (e) { if (loud) toast('Could not reach the rates service. Using the last rates saved.'); }
}

// A one-time connect link: #connect=<key> saves the server and key on this
// device, then the key is wiped from the address bar and history.
const SERVER = 'https://uftlxeahciewiitclkbu.supabase.co/functions/v1/money';
function takeConnectLink() {
  const m = location.hash.match(/^#connect=([A-Za-z0-9]{20,})$/);
  if (!m) return false;
  store.setServerConfig({ url: SERVER, key: m[1] });
  history.replaceState(null, '', location.pathname + '#overview');
  return true;
}

async function boot(msg) {
  if (takeConnectLink()) msg = 'This device is connected';
  const r = await store.load(); L = r.ledger; WHERE = r.where;
  ui.view = location.hash.slice(1) || 'overview';
  render(); if (msg) toast(msg);
  refreshRates(false);
  // Bills paid by lines brought in elsewhere (the Mac's ledger tool): bring
  // their paid dates up to date, quietly.
  const paidBills = billsSeen(L.bills, L.txns, todayISO());
  if (paidBills.length) store.save(L, { bills: { upsert: paidBills } }).catch((e) => console.warn('Bills not saved to the server', e));
}
boot();
// A tab left open keeps running the code it loaded. publish.sh writes
// version.json; when the tab comes back into view and the live version has
// changed, reload so the page never mixes old code with new data. Every change
// is saved as it is made, so a reload loses nothing.
let builtAs = null;
const liveVersion = () => fetch('version.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => j?.v || null).catch(() => null);
liveVersion().then((v) => { builtAs = v; });
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !builtAs) return;
  const v = await liveVersion();
  if (v && v !== builtAs) location.reload();
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
