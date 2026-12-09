// Home projects (Kitchen, Laundry, Dining room): what each is expected to cost
// against what has actually been paid.
//
// A project holds its plan as items, each with an estimate in pounds:
//   { id, name, note, started, done, items: [{ id, name, estimate, note }],
//     payments: [{ id, date, amount, currency, note, item_id }] }
// "payments" are costs paid outside the accounts brought in here (cash, a
// credit card, a builder paid from elsewhere). Everything else that counts as
// paid comes from bank lines, or parts of split lines, tagged with the project;
// a line can also name the item it paid for (item_id).
//
// A project has a currency (project.currency, 'GBP' unless set; the gîtes'
// work is 'EUR'). Its estimates are minor units in that currency, and its
// estimate / paid / left are worked out in it: a payment in the project's own
// currency counts as it is, with no rate; one in another currency is converted
// at the rate on the day. Each line and the report also carry pounds (gbp,
// estimateGBP, paidGBP) for the totals across projects and the overview: paid
// at the rate on the day (what it cost then), a euro estimate at today's rate.
// Amounts are positive minor units for money paid out; a refund is negative.
import { toGBP, convert } from './fx.js';

export const projectCurrency = (p) => p?.currency || 'GBP';
import { parts } from './buckets.js';

export function projectLines(project, txns, fx = {}) {
  const cur = projectCurrency(project);
  const inP = (amount, currency, date) => convert(amount, currency || 'GBP', cur, { ...fx, mode: 'day', date });
  const out = [];
  for (const t of txns) {
    if (t.status === 'void' || t.transfer_id) continue;
    const ps = parts(t);
    ps.forEach((p, i) => {
      if (p.project_id !== project.id) return;
      const item = ps.length > 1 ? (t.splits?.[i]?.item_id ?? null) : (t.item_id ?? null);
      const gbp = toGBP(-p.amount, t.currency, { ...fx, mode: 'day', date: t.date });
      out.push({ source: 'bank', txn_id: t.id, part: ps.length > 1 ? i : null, date: t.date, payee: t.payee, note: t.splits?.[i]?.note || t.note || '',
        amount: -p.amount, currency: t.currency, gbp, value: inP(-p.amount, t.currency, t.date), item_id: item });
    });
  }
  for (const m of project.payments || []) {
    const gbp = toGBP(m.amount, m.currency || 'GBP', { ...fx, mode: 'day', date: m.date });
    out.push({ source: 'manual', id: m.id, date: m.date, payee: m.note || 'Paid elsewhere', note: m.note || '', amount: m.amount, currency: m.currency || 'GBP', gbp, value: inP(m.amount, m.currency, m.date), item_id: m.item_id || null });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export function projectReport(project, txns, fx = {}) {
  const items = project.items || [];
  const lines = projectLines(project, txns, fx);
  const known = new Set(items.map((i) => i.id));
  const cur = projectCurrency(project);
  const paidFor = (id) => lines.filter((l) => l.item_id === id).reduce((s, l) => s + (l.value || 0), 0);
  const rows = items.map((it) => {
    const paid = paidFor(it.id), est = it.estimate || 0;
    return { item: it, estimate: est, paid, left: est - paid, over: est > 0 && paid > est };
  });
  const unplanned = lines.filter((l) => !l.item_id || !known.has(l.item_id)).reduce((s, l) => s + (l.value || 0), 0);
  const fromItems = rows.reduce((s, r) => s + r.estimate, 0);
  // With no items yet, a single overall figure (the old "budget") stands in.
  const estimate = fromItems || project.budget || 0;
  const paid = lines.reduce((s, l) => s + (l.value || 0), 0);
  const paidGBP = lines.reduce((s, l) => s + (l.gbp || 0), 0);
  const estimateGBP = cur === 'GBP' ? estimate : (toGBP(estimate, cur, { ...fx, mode: 'today' }) ?? 0);
  return {
    project, currency: cur, rows, lines, estimate, paid, unplanned, estimateGBP, paidGBP,
    left: estimate - paid,
    share: estimate > 0 ? paid / estimate : null,
    state: !estimate ? 'none' : paid > estimate ? 'over' : 'ok',
    missingRate: lines.some((l) => l.gbp == null || l.value == null) || (cur !== 'GBP' && estimate > 0 && toGBP(estimate, cur, fx) == null),
  };
}

// Adding, changing and removing one item by hand (7 Dec 2026, Stewart: "I
// should be able to manually add an item"). upsertItem adds a new item or
// replaces the one with the same id. removeItem takes the item out and
// unlinks anything that named it (bank lines, split parts, payments), so
// those payments show as "Not linked to an item" rather than vanishing.
// It returns the transactions it changed, for saving.
export function upsertItem(project, item) {
  const items = (project.items ||= []);
  const i = items.findIndex((x) => x.id === item.id);
  if (i >= 0) items[i] = { ...items[i], ...item }; else items.push(item);
  return project;
}
export function removeItem(project, itemId, txns = []) {
  project.items = (project.items || []).filter((x) => x.id !== itemId);
  for (const m of project.payments || []) if (m.item_id === itemId) m.item_id = null;
  const changed = [];
  for (const t of txns) {
    let hit = false;
    if (t.project_id === project.id && t.item_id === itemId) { t.item_id = null; hit = true; }
    for (const sp of t.splits || []) if (sp.project_id === project.id && sp.item_id === itemId) { sp.item_id = null; hit = true; }
    if (hit) changed.push(t);
  }
  return changed;
}

// Moving payments under an item in one go (9 Dec 2026, Stewart: payments with
// no item should go under a heading he can make himself). refs name the lines
// as projectLines gives them: a bank line (txn_id, part) or a payment made
// elsewhere (id). itemId null takes them out of any item. A person's choice, so
// a bank line's item_id is locked against later rule runs. Returns the bank
// lines it changed, to be saved; the project itself is changed in place.
export function moveLines(project, txns, refs, itemId) {
  const to = itemId || null, changed = new Set();
  for (const r of refs) {
    if (r.source === 'manual') {
      const m = (project.payments || []).find((x) => x.id === r.id);
      if (m) m.item_id = to;
      continue;
    }
    const t = txns.find((x) => x.id === r.txn_id);
    if (!t) continue;
    if (r.part != null && t.splits?.[r.part]) {
      if (t.splits[r.part].project_id !== project.id) continue;
      t.splits[r.part].item_id = to;
    } else {
      if (t.project_id !== project.id) continue;
      t.item_id = to;
    }
    t.locked = [...new Set([...(t.locked || []), 'item_id'])];
    changed.add(t);
  }
  return [...changed];
}
