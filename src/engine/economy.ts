import type { Economy, LedgerEntry } from './types.js';

let seq = 0;
const entry = (day: number, label: string, amount: number, category: string): LedgerEntry =>
  ({ id: `led-${day}-${seq++}`, day, label, amount: Math.round(amount), category });

/**
 * Deterministic household economy (₹). Salaries/rent/bills are monthly figures
 * applied daily pro-rata; groceries vary with a seeded pseudo-random factor so
 * replays are reproducible. Money genuinely constrains choices: when the
 * balance drops, the simulation surfaces it in thoughts and dialogue.
 */
export function economyTick(econ: Economy, day: number, rng: () => number): LedgerEntry[] {
  const m = econ.monthly;
  const entries: LedgerEntry[] = [
    entry(day, 'Viv salary (school)', m.vivSalary / 30, 'income'),
    entry(day, 'Bob salary (software)', m.bobSalary / 30, 'income'),
    entry(day, 'Rent', -m.rent / 30, 'housing'),
    entry(day, 'Utilities & bills', -m.bills / 30, 'bills'),
    entry(day, 'Groceries & market', -(m.groceries / 30) * (0.7 + rng() * 0.6), 'food'),
  ];
  if (day % 30 === 0) entries.push(entry(day, 'Mike school fees', -m.schoolFees, 'education'));
  // Sweep 40% of the day's net surplus into the house fund.
  const net = entries.reduce((s, e) => s + e.amount, 0);
  if (net > 0) entries.push(entry(day, 'House fund sweep', -net * 0.4, 'savings'));
  for (const e of entries) {
    econ.balance += e.amount;
    if (e.category === 'savings') econ.savedForHouse += -e.amount;
    econ.ledger.push(e);
  }
  if (econ.ledger.length > 2000) econ.ledger = econ.ledger.slice(-2000);
  return entries;
}

export const houseGoalProgress = (econ: Economy): number =>
  Math.min(100, Math.round((econ.savedForHouse / econ.savingsGoal) * 100));

export const formatINR = (n: number): string =>
  '₹' + Math.round(n).toLocaleString('en-IN');
