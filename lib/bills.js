// Bills: the big payments that come round on a date (9 Dec 2026, Stewart:
// "track big bills and when they are due each year, highlight them in a
// calendar if they have been paid"). Insurance, the parish rates, French
// property tax, URSSAF, yearly subscriptions.
//
// A bill:
//   { id, name, amount, currency, first_due, repeat, account_id, bucket_id,
//     match, tolerance, transfer, ended, note, marks, seen }
//   amount     what it usually costs, positive minor units in its currency
//              (0 when it varies too much to say)
//   first_due  'YYYY-MM-DD', the date it falls due; later dates step from it
//   repeat     'yearly' | 'quarterly' | 'monthly'
//   match      payee words a bank line must contain to count as paying it
//   account_id only lines from this account count (optional)
//   tolerance  how far the amount may stray, as a share (default 0.25)
//   transfer   true when its bank line is a transfer between accounts kept here
//              (a loan repayment, whose loan is an account); otherwise transfers
//              never pay a bill
//   ended      'YYYY-MM-DD': no dates on or after it (a cancelled policy)
//   marks      { [due]: { status: 'paid' | 'skipped', date, note } }, a
//              person's word on one date; it beats whatever the bank lines say
//   seen       { [due]: { date, amount } }, what the page last worked out, kept
//              so Open Brain's calendar can say "paid" without reading the bank
//              lines. Written by the page (billsSeen); never read here.
//
// A bank line pays a due date when it is money out, in the bill's currency,
// from its account if one is named, its payee holds the match words, its
// amount is within the tolerance, and its date is within the window around
// the date. Each line pays one date at most; the nearest date wins.
import { addDays, daysBetween } from './dates.js';
import { toGBP } from './fx.js';

export const REPEATS = { yearly: 12, quarterly: 3, monthly: 1 };
export const REPEAT_NAMES = { yearly: 'Every year', quarterly: 'Every quarter', monthly: 'Every month' };
// Days either side of the date where a payment still counts. Wide for yearly
// bills (a renewal paid a month early), narrow for monthly ones, so two
// months' payments never compete for one date.
const WINDOW = { yearly: 45, quarterly: 21, monthly: 9 };
export const SOON_DAYS = 30;

const pad = (n) => String(n).padStart(2, '0');

// The n-th date of a bill, counted in months from its first date and kept on
// the same day of the month where the month has it (31 Jan, 28 Feb, 31 Mar).
export function nthDue(first, months) {
  const [y, m, d] = first.split('-').map(Number);
  const t = (m - 1) + months, yy = y + Math.floor(t / 12), mm = ((t % 12) + 12) % 12 + 1;
  const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${pad(mm)}-${pad(Math.min(d, last))}`;
}

// Every date the bill falls due from `from` to `to`, both included.
export function dueDates(bill, from, to) {
  const step = REPEATS[bill.repeat] || 12, out = [];
  if (!bill.first_due) return out;
  // Jump near `from` instead of walking from a first date years back.
  const [fy, fm] = bill.first_due.split('-').map(Number), [sy, sm] = from.split('-').map(Number);
  let k = Math.max(0, Math.floor(((sy - fy) * 12 + (sm - fm)) / step) - 1);
  for (let i = 0; i < 400; i++, k++) {
    const d = nthDue(bill.first_due, k * step);
    if (d > to || (bill.ended && d >= bill.ended)) break;
    if (d >= from) out.push(d);
  }
  return out;
}

const hay = (t) => `${t.payee_raw || ''} ${t.payee || ''} ${t.memo || ''}`.toLowerCase();

// Could this line pay this bill at all, leaving dates aside?
export function linePays(bill, t) {
  if (!bill.match || t.status === 'void' || (t.transfer_id && !bill.transfer) || t.amount >= 0) return false;
  if ((t.currency || 'GBP') !== (bill.currency || 'GBP')) return false;
  if (bill.account_id && t.account_id !== bill.account_id) return false;
  const words = String(bill.match).toLowerCase().split('|').map((s) => s.trim()).filter(Boolean);
  if (!words.some((w) => hay(t).includes(w))) return false;
  if (bill.amount) {
    const tol = bill.tolerance ?? 0.25, paid = -t.amount;
    if (Math.abs(paid - bill.amount) > bill.amount * tol) return false;
  }
  return true;
}

// Each date of each bill in the range, with its state:
//   paid      a bank line paid it, or a person marked it paid
//   skipped   a person said it was not due this time
//   overdue   the date has passed and nothing paid it
//   soon      due within SOON_DAYS
//   upcoming  later than that
export function billDates(bills, txns, { from, to, today }) {
  const out = [];
  for (const bill of bills) {
    if (bill.archived) continue;
    const win = WINDOW[bill.repeat] || 45;
    // Look a window beyond each end, so a date near the edge still finds
    // its payment and a payment near the edge goes to the right date.
    const dates = dueDates(bill, addDays(from, -win * 2), addDays(to, win * 2));
    const lines = txns.filter((t) => linePays(bill, t));
    // Nearest pairs first: every (date, line) pair within the window, closest
    // first, each date and each line used once.
    const pairs = [];
    for (const d of dates) for (const t of lines) {
      const gap = Math.abs(daysBetween(d, t.date));
      if (gap <= win) pairs.push({ d, t, gap });
    }
    pairs.sort((a, b) => a.gap - b.gap || a.d.localeCompare(b.d) || a.t.date.localeCompare(b.t.date));
    const byDate = new Map(), used = new Set();
    for (const p of pairs) {
      if (byDate.has(p.d) || used.has(p.t.id)) continue;
      byDate.set(p.d, p.t); used.add(p.t.id);
    }
    for (const due of dates) {
      if (due < from || due > to) continue;
      const mark = bill.marks?.[due], t = byDate.get(due);
      let status, paid = null;
      if (mark?.status === 'skipped') status = 'skipped';
      else if (mark?.status === 'paid') { status = 'paid'; paid = { date: mark.date || due, amount: mark.amount ?? bill.amount, currency: bill.currency, manual: true, note: mark.note || '' }; }
      else if (t) { status = 'paid'; paid = { date: t.date, amount: -t.amount, currency: t.currency, txn_id: t.id, payee: t.payee }; }
      else if (due < today) status = 'overdue';
      else if (daysBetween(today, due) <= SOON_DAYS) status = 'soon';
      else status = 'upcoming';
      out.push({ bill, due, status, paid, amount: paid?.amount ?? bill.amount ?? 0, currency: bill.currency || 'GBP' });
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.bill.name.localeCompare(b.bill.name));
}

// French bills are the gîtes' cost, paid from their money, so they are kept out
// of the household's totals (Stewart, 1 Jan 2027). A bill is French when it is
// paid from a business account or, with no account named, when it is in euros.
export function splitBills(bills, accounts) {
  const biz = new Set(accounts.filter((a) => a.scope === 'business').map((a) => a.id));
  const french = (b) => (b.account_id ? biz.has(b.account_id) : b.currency === 'EUR');
  return { household: bills.filter((b) => !french(b)), french: bills.filter(french) };
}

// What is still to pay in the next `days` days, overdue dates of the last
// 90 days included, with the total in pounds (today's rate) to hold back.
export function dueAhead(bills, txns, today, days = 60, fx = {}) {
  const rows = billDates(bills, txns, { from: addDays(today, -90), to: addDays(today, days), today })
    .filter((r) => r.status === 'overdue' || r.status === 'soon' || (r.status === 'upcoming' && r.due >= today));
  let gbp = 0, missingRate = false;
  for (const r of rows) {
    const g = r.currency === 'GBP' ? r.amount : toGBP(r.amount, r.currency, { ...fx, mode: 'today' });
    if (g == null) missingRate = true; else gbp += g;
  }
  return { rows, gbp, missingRate };
}

// What to put aside each month so each bill is covered when it comes: its
// amount spread over the months between dates. In pounds at today's rate,
// with the buckets they come from.
export function setAside(bills, fx = {}) {
  const byBucket = new Map(); let total = 0, missingRate = false;
  for (const b of bills) {
    if (b.archived || !b.amount) continue;
    const per = Math.round(b.amount / (REPEATS[b.repeat] || 12));
    const g = (b.currency || 'GBP') === 'GBP' ? per : toGBP(per, b.currency, { ...fx, mode: 'today' });
    if (g == null) { missingRate = true; continue; }
    total += g; byBucket.set(b.bucket_id || null, (byBucket.get(b.bucket_id || null) || 0) + g);
  }
  return { total, byBucket, missingRate };
}

// The `seen` map each bill should carry for the year either side of today,
// and the bills whose map changed (to save). Open Brain's calendar reads it.
export function billsSeen(bills, txns, today) {
  const rows = billDates(bills, txns, { from: addDays(today, -400), to: addDays(today, 400), today });
  const changed = [];
  for (const b of bills) {
    const seen = {};
    for (const r of rows) if (r.bill === b && r.paid) seen[r.due] = { date: r.paid.date, amount: r.paid.amount };
    if (JSON.stringify(seen) !== JSON.stringify(b.seen || {})) { b.seen = seen; changed.push(b); }
  }
  return changed;
}
