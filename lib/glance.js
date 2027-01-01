// The month at a glance (30 Dec 2026): what is left and what that is per day,
// the buckets in three groups by how the money goes out, and this month
// against the same point in the ones before. Plain figures; nothing draws.
import { monthOf, daysInMonth, addMonths } from './dates.js';
import { spendingSplit, RENOVATIONS } from './summary.js';

// How a bucket's money goes out. A person's choice is kept on the bucket as
// `rhythm`; until then its group suggests one.
export const RHYTHMS = [
  { id: 'fixed', name: 'Fixed', note: 'Much the same every month' },
  { id: 'flexible', name: 'Flexible', note: 'Everyday spending you can steer' },
  { id: 'now', name: 'Now and then', note: 'Doesn’t come every month' },
];
const BY_GROUP = { Bills: 'fixed', Everyday: 'flexible', Personal: 'flexible' };
const YEARLY = new Set(['b-insurance', 'b-rates']);   // in Bills, but paid once or twice a year

// null: not regular spending (income, the gîtes, money held for someone else,
// and renovations, which have a panel of their own).
export function rhythmOf(b) {
  if (b.kind !== 'spend' || b.group === 'Not ours' || b.id === RENOVATIONS) return null;
  if (RHYTHMS.some((r) => r.id === b.rhythm)) return b.rhythm;
  return YEARLY.has(b.id) ? 'now' : BY_GROUP[b.group] || 'now';
}

// A budgetMonth row as the glance shows it: spent, out of what the bucket had
// this month (put in, plus what was carried from last month).
export const glanceRow = (r) => ({ ...r, spent: -r.activity, had: r.assigned + r.carried, quiet: !r.activity && !r.assigned && !r.available });

export function rhythmGroups(rows) {
  const make = (id, name, note, rs) => ({ id, name, note, rows: rs, spent: rs.reduce((s, r) => s + r.spent, 0), had: rs.reduce((s, r) => s + r.had, 0), left: rs.reduce((s, r) => s + r.available, 0) });
  const all = rows.filter((r) => r.bucket.kind === 'spend').map(glanceRow);
  const out = RHYTHMS.map((k) => make(k.id, k.name, k.note, all.filter((r) => rhythmOf(r.bucket) === k.id)));
  const reno = all.filter((r) => r.bucket.id === RENOVATIONS), other = all.filter((r) => rhythmOf(r.bucket) === null && r.bucket.id !== RENOVATIONS);
  return {
    groups: out, regular: out.reduce((s, g) => s + g.spent, 0),
    renovations: reno.length ? make('reno', 'Renovations', 'Kept out of regular spending', reno) : null,
    notOurs: other.length ? make('other', 'Not ours', 'Kept out of regular spending', other) : null,
  };
}

// The last day the household's own bank lines reach. Statements are brought in
// by hand, so "this month so far" stops there, not today.
export function linesReach(txns, accounts) {
  const mine = new Set(accounts.filter((a) => a.scope !== 'business' && a.kind !== 'loan').map((a) => a.id));
  return txns.reduce((m, t) => (t.status !== 'void' && mine.has(t.account_id) && t.date > m ? t.date : m), '') || null;
}

// What is left in the flexible buckets, and per day to the end of the month
// (today counts). Spending with no bucket yet comes off too: it has gone.
//   when     'past' | 'now' | 'future'
//   unset    nothing has been put in the flexible buckets this month
//   noLines  this month, but no bank lines for it yet: nothing spent is known
//   perDay   null unless there is something left to share out this month
export function leftToSpend({ budget, today, reach }) {
  const flex = rhythmGroups(budget.rows).groups.find((g) => g.id === 'flexible'), month = budget.month, now = monthOf(today);
  const when = month < now ? 'past' : month > now ? 'future' : 'now';
  const left = flex.left + (budget.unbucketed || 0), days = when === 'now' ? daysInMonth(month) - Number(today.slice(8)) + 1 : 0;
  const unset = !flex.rows.some((r) => r.assigned), noLines = when === 'now' && (!reach || monthOf(reach) < month);
  return { when, left, had: flex.had, spent: flex.spent - (budget.unbucketed || 0), days, unset, noLines, perDay: when === 'now' && !unset && !noLines && left > 0 ? Math.floor(left / days) : null };
}

// Living and holiday spending day by day, adding up, refunds taken off: the
// same sum as the overview's "Regular spending" (summary.js, spendingSplit).
export function spendByDay(txns, buckets, month, fx, projects = []) {
  const days = {};
  for (const t of txns) if (monthOf(t.date) === month) (days[+t.date.slice(8)] ||= []).push(t);
  let run = 0;
  return Array.from({ length: daysInMonth(month) }, (_, i) => {
    if (days[i + 1]) { const s = spendingSplit(days[i + 1], buckets, month, fx, projects); run += s.jersey + s.holiday; }
    return run;
  });
}

// This month against the two before it, each counted to the same day. For this
// month that day is where the bank lines stop; for an earlier one, its end.
export function samePoint(txns, buckets, month, fx, { today, reach, projects = [] }) {
  const current = month === monthOf(today), known = !!reach && monthOf(reach) >= month;
  const stop = current ? (monthOf(reach || '') === month ? Math.min(+reach.slice(8), +today.slice(8)) : 0) : daysInMonth(month);
  const whole = stop >= daysInMonth(month);
  const months = [addMonths(month, -2), addMonths(month, -1), month].map((m) => {
    const series = spendByDay(txns, buckets, m, fx, projects), upto = whole ? series.length : Math.min(stop, series.length);
    return { month: m, series, value: upto ? series[upto - 1] : 0, any: txns.some((t) => monthOf(t.date) === m) };
  });
  const [, prev, cur] = months;
  return { months, day: stop, whole, value: cur.value, diff: known && stop && prev.any ? cur.value - prev.value : null };
}
