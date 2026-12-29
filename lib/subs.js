// Subscriptions: every membership and app that renews by itself, and what it
// is for (29 Dec 2026, Stewart: "every subscription is stored and what it is
// for as this is not always obvious"). Bills (lib/bills.js) are the big dated
// payments; these are kept apart so Open Brain's calendar stays about bills.
//
// A subscription:
//   { id, name, purpose, amount, currency, repeat, next_due, status,
//     cancelled_on, access_until, owner, match, manage_url, note, archived }
//   purpose      what it is for, in Stewart's words
//   amount       its price, positive minor units in the currency it is priced
//                in (often dollars, though the bank line is in pounds)
//   repeat       'weekly' | 'monthly' | 'quarterly' | 'yearly'
//   next_due     'YYYY-MM-DD', any payment date; later ones step from it
//   status       'active' | 'cancelled'
//   cancelled_on the day it was marked cancelled
//   access_until last day it still works, once cancelled (optional)
//   match        payee words on its bank line, alternatives split by a bar
import { addDays, daysBetween } from './dates.js';
import { nthDue } from './bills.js';
import { toGBP } from './fx.js';
import { payeeKey } from './payee.js';

export const SUB_REPEATS = { weekly: 'Every week', monthly: 'Every month', quarterly: 'Every quarter', yearly: 'Every year' };
const PER_YEAR = { weekly: 52, monthly: 12, quarterly: 4, yearly: 1 };
const MONTHS = { monthly: 1, quarterly: 3, yearly: 12 };
// How far a bank line may stray from the price: exchange rates and card fees
// move it a few per cent. Tight, so two memberships billed under one payee
// name stay apart.
const TOLERANCE = 0.15;
// Days after cancelling when a payment is probably one already on its way.
const GRACE = 7;

const gbp = (minor, currency, fx) => toGBP(minor, currency || 'GBP', { ...fx, mode: 'today' });

// The first payment date on or after `today`, or null once cancelled.
export function nextPayment(sub, today) {
  if (sub.status === 'cancelled' || !sub.next_due) return null;
  if (sub.next_due >= today) return sub.next_due;
  if (sub.repeat === 'weekly') return addDays(sub.next_due, Math.ceil(daysBetween(sub.next_due, today) / 7) * 7);
  const step = MONTHS[sub.repeat] || 1;
  for (let k = 1; k < 2400; k++) { const d = nthDue(sub.next_due, k * step); if (d >= today) return d; }
  return null;
}

// Every payment date from `from` to `to`, both included.
export function paymentDates(sub, from, to) {
  const out = [];
  for (let d = nextPayment(sub, from); d && d <= to; d = nextPayment(sub, addDays(d, 1))) out.push(d);
  return out;
}

// 'active', 'ending' (cancelled, still works) or 'ended'.
export function subState(sub, today) {
  if (sub.status !== 'cancelled') return 'active';
  return sub.access_until && sub.access_until >= today ? 'ending' : 'ended';
}

// What the active ones cost in pounds at today's rate, and what is due in the
// next `days` days. missingRate: some were left out for want of a rate.
export function subTotals(subs, today, fx = {}, days = 30) {
  let year = 0, soon = 0, soonCount = 0, missingRate = false;
  for (const s of subs) {
    if (s.archived || s.status === 'cancelled' || !s.amount) continue;
    const g = gbp(s.amount, s.currency, fx);
    if (g == null) { missingRate = true; continue; }
    year += g * (PER_YEAR[s.repeat] || 12);
    const n = paymentDates(s, today, addDays(today, days)).length;
    soon += g * n; soonCount += n;
  }
  return { month: Math.round(year / 12), year, soon, soonCount, missingRate };
}

const words = (m) => String(m || '').toLowerCase().split('|').map((s) => s.trim()).filter(Boolean);
const hay = (t) => `${t.payee_raw || ''} ${t.payee || ''} ${t.memo || ''}`.toLowerCase();
const spent = (t) => t.amount < 0 && t.status !== 'void' && !t.transfer_id;

// Does this bank line pay this subscription? The line is usually in pounds and
// the price often is not, so both are compared in pounds.
export function linePaysSub(sub, t, fx = {}) {
  if (!spent(t)) return false;
  const ws = words(sub.match);
  if (!ws.length || !ws.some((w) => hay(t).includes(w))) return false;
  if (!sub.amount) return true;
  if ((t.currency || 'GBP') === (sub.currency || 'GBP')) return Math.abs(-t.amount - sub.amount) <= sub.amount * TOLERANCE;
  const price = gbp(sub.amount, sub.currency, fx), paid = gbp(-t.amount, t.currency, fx);
  if (price == null || paid == null) return true; // no rate: the words decide
  return Math.abs(paid - price) <= price * TOLERANCE;
}

// Its bank lines, newest first.
export const subPayments = (sub, txns, fx) => txns.filter((t) => linePaysSub(sub, t, fx)).sort((a, b) => b.date.localeCompare(a.date));

// Payments taken after it was cancelled.
export function chargedSince(sub, txns, fx) {
  if (sub.status !== 'cancelled' || !sub.cancelled_on) return [];
  const after = addDays(sub.cancelled_on, GRACE);
  return subPayments(sub, txns, fx).filter((t) => t.date > after);
}

// Payments that look like subscriptions but are not on the list:
//  - the same payee and about the same amount at a steady gap, still going;
//  - in the Subscriptions bucket, a payee paid only once (maybe a yearly one).
// Household bills (their bucket's group), gîte costs, lines a bill or a
// subscription already accounts for, and ones a person dismissed are left out.
//   notSubs: the `key`s dismissed.
const KNOWN_NAME = { 'amazon prime': 'Amazon Prime', netflix: 'Netflix', spotify: 'Spotify', 'google one': 'Google One' };
// The start of the payee's name, as the bank writes it, less any reference
// code on the end ("Spotify P43d291245" -> "spotify").
const wordsFor = (t) => String(t.payee || '').toLowerCase().replace(/\s+\S*\d\S*$/, '').replace(/[^\p{L}\p{N})]+$/u, '').trim();
const GAPS = [['weekly', 6, 8], ['monthly', 25, 36], ['quarterly', 84, 98], ['yearly', 350, 380]];
export function findSubs({ txns, buckets, subs = [], bills = [], notSubs = [], fx = {} }) {
  const last = txns.reduce((m, t) => (t.date > m ? t.date : m), '');
  if (!last) return [];
  const bucketOf = new Map(buckets.map((b) => [b.id, b]));
  const live = subs.filter((s) => !s.archived), billWords = bills.filter((b) => !b.archived).flatMap((b) => words(b.match));
  const byPayee = new Map();
  for (const t of txns) {
    if (!spent(t) || t.scope === 'business') continue;
    const b = bucketOf.get(t.bucket_id), isSubs = t.bucket_id === 'b-subs';
    if (!isSubs && (!b || b.kind !== 'spend' || b.group === 'Bills' || b.id === 'b-car')) continue;
    // Amazon Prime's bank line says only "Amazon"; the memo tells it from shopping.
    const prime = /^amazon/i.test(t.payee || '') && /^prime\*/i.test(t.memo || '');
    const key = prime ? 'amazon prime' : payeeKey(t.payee_raw || t.payee); if (!key) continue;
    // "Spotify P43d291245", "Google Google One" / "Google One": one name each.
    const name = key.replace(/^(\w+) \1\b/, '$1').replace(/^(spotify|google one|netflix) ?.*$/, '$1');
    // Per account: Stewart's Google One and Trisha's are two subscriptions.
    const k = `${name}|${t.currency || 'GBP'}|${t.account_id || ''}`;
    if (!byPayee.has(k)) byPayee.set(k, []);
    byPayee.get(k).push(t);
  }
  const out = [];
  for (const [k, list] of byPayee) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    // Split a payee into runs of about the same amount.
    const runs = [];
    for (const t of list) {
      const r = runs.find((r) => Math.abs(r[r.length - 1].amount - t.amount) <= Math.abs(r[r.length - 1].amount) * TOLERANCE);
      if (r) r.push(t); else runs.push([t]);
    }
    for (const run of runs) {
      const t = run[run.length - 1], key = `${k}|${Math.round(-run[0].amount / 100)}`;
      if (notSubs.includes(key)) continue;
      if (live.some((s) => linePaysSub(s, t, fx)) || billWords.some((w) => hay(t).includes(w))) continue;
      const gaps = run.slice(1).map((x, i) => daysBetween(run[i].date, x.date));
      const g = run.length >= 3 || (run.length === 2 && gaps[0] >= 84) ? GAPS.find(([, lo, hi]) => gaps.filter((d) => d >= lo && d <= hi).length >= gaps.length * 0.7) : null;
      const base = { key, name: KNOWN_NAME[k.split('|')[0]] || t.payee, match: k.startsWith('amazon prime|') ? 'prime*' : wordsFor(t), amount: -t.amount, currency: t.currency || 'GBP', owner: t.owner, count: run.length, last: t.date };
      // Outside the Subscriptions bucket only a clear monthly habit counts:
      // a shop visited three times is not a membership.
      if (g && t.bucket_id !== 'b-subs' && (g[0] !== 'monthly' || run.length < 4)) continue;
      if (g) { if (daysBetween(t.date, last) <= g[2] * 1.5) out.push({ ...base, repeat: g[0] }); }
      else if (list.length === 1 && t.bucket_id === 'b-subs' && daysBetween(t.date, last) <= 366) out.push({ ...base, repeat: 'yearly', once: true });
    }
  }
  return out.sort((a, b) => !!a.once - !!b.once || a.name.localeCompare(b.name) || b.amount - a.amount);
}

// What the common services are, and where each is managed: a start for "what
// it is for", which the person can change. Matched on the payee's name.
const HINTS = [
  [/netflix/i, 'TV and films', 'https://www.netflix.com/account'],
  [/spotify/i, 'Music', 'https://www.spotify.com/account'],
  [/audible/i, 'Audiobooks', 'https://www.audible.co.uk/account'],
  [/amazon prime/i, 'Amazon delivery and Prime Video', 'https://www.amazon.co.uk/prime'],
  [/google one/i, 'Google storage: Gmail, Drive and photos', 'https://one.google.com'],
  [/disney/i, 'TV and films', 'https://www.disneyplus.com/account'],
  [/tv licence/i, 'TV licence', 'https://www.tvlicensing.co.uk'],
  [/playstation/i, 'PlayStation games', ''],
  [/apple\.com/i, '', 'https://reportaproblem.apple.com', 'Apple bills for many apps under this one name. The link lists which app it is.'],
  [/gocardless/i, '', '', 'GoCardless collects payments for other companies. The confirmation email says which.'],
  [/paddle|gumroad|polar/i, '', '', 'This company takes payments for other makers. The receipt email says which.'],
];
export function subHint(name) {
  const h = HINTS.find(([re]) => re.test(name || ''));
  return { purpose: h?.[1] || '', manage_url: h?.[2] || '', help: h?.[3] || '' };
}
// Only web links: anything else typed as a "manage" address is not made a link.
export const safeUrl = (u) => (/^https?:\/\/[^\s]+$/i.test(u || '') ? u : '');
