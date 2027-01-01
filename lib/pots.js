// Three pots (1 Jan 2027, Stewart): every pound and euro belongs to one of them.
//   france       the euro accounts: the euro projects and the French bills to come
//   household    what the month's buckets hold, paid for by the regular income
//   renovations  the rest of the sterling money, for the house projects
// The three add up to the accounts (loans left out, and money held for someone
// else). Nothing is stored per pot: it is all worked out from the ledger, apart
// from what a person has to say, kept in settings.pots:
//   { income: [{ id, name, owner, every: 'month' | '4weeks' | 'year', amount, match }],
//     loans:  { [loan account id]: total agreed, in pence } }
// An income's amount is the latest Income line holding its words, once there is
// one; a yearly one keeps its typed amount, and a line within 25% of it is this
// year's payment. Plain figures; nothing here draws.
import { toGBP } from './fx.js';
import { monthOf, addMonths, addDays, daysInMonth } from './dates.js';
import { parts, budgetMonth, countsInHousehold } from './buckets.js';
import { balances, budgetBase, heldForOthers, renovationTest, spendingSplit } from './summary.js';
import { rhythmOf } from './glance.js';
import { projectReport } from './projects.js';

export const EVERY = { month: 'Every month', '4weeks': 'Every four weeks', year: 'Once a year' };
const PER_MONTH = { month: 1, '4weeks': 13 / 12, year: 1 / 12 };
// Bills that come whatever happens; the other gîte costs can be put off.
const MUST_PAY = new Set(['g-tax', 'g-utilities', 'g-bank', 'g-insurance']);
const sum = (rows, f) => rows.reduce((s, r) => s + f(r), 0);

// Take each cost in turn from what the pot holds: what is left after it, below
// nil when the money has run out.
export function cover(holds, steps) {
  let left = holds;
  return steps.map((s) => ({ ...s, after: (left -= s.amount) }));
}

// ---------- France ----------
// A project's unpaid cost by phase: items named "Phase 1: …" go together, the
// rest as one. Money paid with no item comes off the phases in order.
export function phases(project, txns, fx) {
  const r = projectReport(project, txns, fx), groups = new Map(), unpriced = [];
  let loose = r.unplanned;
  for (const x of r.rows) {
    if (!x.estimate) { if (!x.item.done) unpriced.push(x.item.name); continue; }
    const key = x.item.name.match(/^(Phase \d+)\b/i)?.[1] || '';
    if (!groups.has(key)) groups.set(key, { name: key, left: 0, rough: false });
    const g = groups.get(key);
    g.left += Math.max(0, x.left); g.rough ||= !!x.item.rough;
  }
  const out = [...groups.values()];
  for (const g of out) { const off = Math.min(g.left, Math.max(0, loose)); g.left -= off; loose -= off; }
  return { project, phases: out.filter((g) => g.left > 0), unpriced };
}

// The month the gîtes' bookings start again: the next month that had booking
// money a year earlier when the month before it had none. Null if there is none.
export function bookingsRestart(txns, buckets, month) {
  const income = new Set(['g-income', ...buckets.filter((b) => b.kind === 'income').map((b) => b.id)]), had = new Set();
  for (const t of txns) if (t.scope === 'business' && !t.transfer_id && t.status !== 'void' && parts(t).some((p) => p.amount > 0 && income.has(p.bucket_id))) had.add(monthOf(t.date));
  for (let k = 1; k <= 12; k++) { const m = addMonths(month, k); if (had.has(addMonths(m, -12)) && !had.has(addMonths(m, -13))) return m; }
  return null;
}

export function francePot(L, { today, fx }) {
  const accounts = L.accounts.filter((a) => !a.archived && a.kind !== 'loan' && a.currency === 'EUR'), ids = new Set(accounts.map((a) => a.id));
  const bal = balances(accounts, L.txns, fx), holds = sum(bal.rows, (r) => r.native), month = monthOf(today);
  const mine = L.txns.filter((t) => ids.has(t.account_id) && t.status !== 'void');
  // The balance is true on the day the bank lines stop, so the bills to come
  // are last year's from the day after that.
  const reach = mine.reduce((m, t) => (t.date > m && t.date <= today ? t.date : m), '') || addDays(today, -1);
  const restart = bookingsRestart(L.txns, L.buckets, month), last = restart ? addMonths(restart, -1) : addMonths(month, 11);
  const to = `${last}-${daysInMonth(last)}`, yearBack = (d) => `${+d.slice(0, 4) - 1}${d.slice(4)}`;
  const from = yearBack(reach), until = yearBack(to), income = new Set(['g-income', ...L.buckets.filter((b) => b.kind === 'income').map((b) => b.id)]);
  const bills = {}; let must = 0, other = 0;
  for (const t of mine) {
    if (t.transfer_id || t.scope !== 'business' || t.date <= from || t.date > until) continue;
    for (const p of parts(t)) {
      if (p.project_id || income.has(p.bucket_id)) continue;
      if (MUST_PAY.has(p.bucket_id)) { must -= p.amount; bills[p.bucket_id] = (bills[p.bucket_id] || 0) - p.amount; } else other -= p.amount;
    }
  }
  const work = L.projects.filter((p) => !p.done && p.kind !== 'family' && p.currency === 'EUR').map((p) => phases(p, L.txns, fx));
  const all = work.flatMap((w) => w.phases.map((g) => ({ kind: 'work', project: w.project, name: g.name, amount: g.left, rough: g.rough })));
  // Firm prices first, then the bills, then the rough ones, then what can wait.
  const steps = cover(holds, [
    ...all.filter((s) => !s.rough),
    ...(must > 0 ? [{ kind: 'bills', amount: must }] : []),
    ...all.filter((s) => s.rough),
    ...(other > 0 ? [{ kind: 'other', amount: other }] : []),
  ]);
  return { holds, gbp: bal.totalGBP, missingRate: bal.missingRate, reach, restart, to, lastYear: { from: addDays(from, 1), to: until }, bills, steps, unpriced: work.flatMap((w) => w.unpriced) };
}

// ---------- household income ----------
const hay = (t) => `${t.payee_raw || ''} ${t.payee || ''} ${t.memo || ''}`.toLowerCase();
export function incomeLines(source, L) {
  const words = String(source.match || '').toLowerCase().split('|').map((s) => s.trim()).filter(Boolean);
  if (!words.length) return [];
  const income = new Set(L.buckets.filter((b) => b.kind === 'income').map((b) => b.id));
  // Only the part of a split line that is income counts.
  return L.txns.filter((t) => t.amount > 0 && countsInHousehold(t) && words.some((w) => hay(t).includes(w)))
    .map((t) => ({ date: t.date, currency: t.currency, amount: sum(parts(t).filter((p) => income.has(p.bucket_id)), (p) => p.amount) }))
    .filter((l) => l.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
}

// Each source with what it comes to a month and when it last came. For a yearly
// one, `arrived` is this year's payment, null while it is still to come.
export function incomeSources(L, { today, fx }) {
  const gbp = (t) => toGBP(t.amount, t.currency, { ...fx, date: t.date }) || 0;
  return (L.settings.pots?.income || []).map((s) => {
    const lines = incomeLines(s, L).filter((t) => t.date <= today), yearly = s.every === 'year';
    const near = yearly ? lines.filter((t) => Math.abs(gbp(t) - s.amount) <= s.amount * 0.25) : lines;
    const last = near.at(-1) || null, amount = !yearly && last ? gbp(last) : s.amount || 0;
    return {
      source: s, amount, perMonth: Math.round(amount * (PER_MONTH[s.every] || 1)), last: last && { date: last.date, amount: gbp(last) },
      arrived: yearly ? (last && last.date.slice(0, 4) === today.slice(0, 4) ? { date: last.date, amount: gbp(last) } : null) : undefined,
      thisMonth: sum(lines.filter((t) => monthOf(t.date) === monthOf(today)), gbp),
    };
  });
}

// What paying off our loans takes from the accounts beyond the interest, which
// the buckets already count. From the latest month with a repayment.
export function loanPrincipal(L, { today, fx }) {
  const loans = new Set(L.accounts.filter((a) => a.kind === 'loan' && !a.archived).map((a) => a.id)), by = {};
  for (const t of L.txns) {
    if (!loans.has(t.account_id) || t.status === 'void' || t.date > today) continue;
    const r = (by[`${monthOf(t.date)}|${t.account_id}`] ||= { month: monthOf(t.date), paid: 0, interest: 0 }), g = toGBP(t.amount, t.currency, { ...fx, date: t.date }) || 0;
    if (t.transfer_id) { if (g > 0) r.paid += g; } else if (g < 0) r.interest -= g;
  }
  const rows = Object.values(by).filter((r) => r.paid), last = rows.map((r) => r.month).sort().at(-1);
  return last && last >= addMonths(monthOf(today), -2) ? sum(rows.filter((r) => r.month === last), (r) => Math.max(0, r.paid - r.interest)) : 0;
}

export function householdPot(L, { today, fx }) {
  const month = monthOf(today), regular = (b) => rhythmOf(b) !== null;
  const b = budgetMonth({ txns: L.txns, buckets: L.buckets, allocations: L.allocations, month, fx, ...budgetBase(L.accounts, L.txns, fx) });
  const rows = b.rows.filter((r) => regular(r.bucket)), ids = new Set(rows.map((r) => r.bucket.id));
  // No amounts yet this month: go by the last month that had some.
  const given = (m) => sum(L.allocations.filter((a) => a.month === m && ids.has(a.bucket_id)), (a) => a.amount);
  const isSet = given(month) > 0, budgetMonthUsed = isSet ? month : L.allocations.filter((a) => a.month < month && ids.has(a.bucket_id) && a.amount).map((a) => a.month).sort().at(-1) || null;
  const budget = budgetMonthUsed ? given(budgetMonthUsed) : 0;
  const income = incomeSources(L, { today, fx }), monthsLeft = 12 - +month.slice(5);
  // Regular income that has just come pays for the months ahead, so it stays
  // here: a month's pay until the next month's amounts are set, and a yearly
  // payment a twelfth at a time.
  const ahead = sum(income, (i) => (i.source.every === 'year' ? Math.round(((i.arrived?.amount || 0) * monthsLeft) / 12) : i.thisMonth));
  const principal = loanPrincipal(L, { today, fx }), out = budget + principal;
  const monthly = sum(income, (i) => i.perMonth), waiting = income.filter((i) => i.source.every === 'year' && !i.arrived);
  // Buckets with nothing this month that did have spending in the last year.
  const used = new Set(L.allocations.filter((a) => a.month === budgetMonthUsed && a.amount).map((a) => a.bucket_id)), since = addMonths(month, -12), reno = renovationTest(L.projects), spent = {};
  for (const t of L.txns) {
    if (!countsInHousehold(t) || monthOf(t.date) < since || monthOf(t.date) >= month) continue;
    for (const p of parts(t)) if (ids.has(p.bucket_id) && !used.has(p.bucket_id) && !reno(p)) spent[p.bucket_id] = (spent[p.bucket_id] || 0) - (toGBP(p.amount, t.currency, { ...fx, date: t.date }) || 0);
  }
  const missing = rows.filter((r) => Math.round((spent[r.bucket.id] || 0) / 12) > 0).map((r) => ({ bucket: r.bucket, perMonth: Math.round(spent[r.bucket.id] / 12) })).sort((a, c) => c.perMonth - a.perMonth);
  const actual = [-2, -1].map((k) => { const m = addMonths(month, k), s = spendingSplit(L.txns, L.buckets, m, fx, L.projects); return { month: m, spent: s.jersey + s.holiday }; }).filter((x) => x.spent > 0);
  return {
    holds: (isSet ? sum(rows, (r) => r.available) : budget) + ahead, ahead, isSet, budget, budgetMonth: budgetMonthUsed, principal, out,
    income, monthly, gap: monthly - out, waiting, gapWithout: monthly - sum(waiting, (i) => i.perMonth) - out, missing, actual,
  };
}

// ---------- renovations ----------
export function renovationsPot(L, { fx, cash, household }) {
  const holds = cash - household;
  const reps = L.projects.filter((p) => !p.done && p.kind !== 'family' && (p.currency || 'GBP') === 'GBP').map((p) => projectReport(p, L.txns, fx));
  const loans = L.accounts.filter((a) => a.kind === 'loan' && !a.archived && L.settings.pots?.loans?.[a.id]).map((a) => {
    const total = L.settings.pots.loans[a.id], got = -sum(L.txns.filter((t) => t.account_id === a.id && t.status !== 'void' && t.transfer_id && t.amount < 0), (t) => t.amount);
    return { account: a, total, got, toCome: Math.max(0, total - got) };
  });
  const needs = reps.filter((r) => r.estimate && r.left > 0).map((r) => ({ project: r.project, amount: r.left })), need = sum(needs, (n) => n.amount), toCome = sum(loans, (l) => l.toCome);
  return {
    holds, loans, toCome, needs, need, now: holds - need, later: holds + toCome - need,
    unpriced: reps.flatMap((r) => (!r.estimate ? [r.project.name] : r.rows.filter((x) => !x.estimate && !x.item.done).map((x) => x.item.name))),
  };
}

export function pots(L, { today, fx }) {
  const mine = L.accounts.filter((a) => !a.archived && a.kind !== 'loan'), sterling = mine.filter((a) => a.currency !== 'EUR');
  const cash = balances(sterling, L.txns, fx).totalGBP - heldForOthers(new Set(sterling.map((a) => a.id)), L.txns, L.buckets);
  const france = francePot(L, { today, fx }), household = householdPot(L, { today, fx });
  return { france, household, renovations: renovationsPot(L, { fx, cash, household: household.holds }), total: cash + france.gbp };
}
