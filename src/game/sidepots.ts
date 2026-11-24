export interface Contribution {
  id: string;
  total: number; // chips put into the pot during the whole hand
  folded: boolean;
}
export interface Pot {
  amount: number;
  eligible: string[]; // player ids who can win this pot
}

/** Split contributions into a main pot and side pots. */
export function computePots(contribs: Contribution[]): Pot[] {
  const levels = [...new Set(contribs.filter((c) => c.total > 0).map((c) => c.total))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const c of contribs) amount += Math.max(0, Math.min(c.total, level) - Math.min(c.total, prev));
    const eligible = contribs.filter((c) => !c.folded && c.total >= level).map((c) => c.id);
    prev = level;
    if (amount === 0) continue;
    if (eligible.length === 0 && pots.length) pots[pots.length - 1].amount += amount; // dead money
    else pots.push({ amount, eligible });
  }
  // merge neighbours with identical eligibility (e.g. a folded player's partial bet)
  const merged: Pot[] = [];
  for (const p of pots) {
    const last = merged[merged.length - 1];
    if (last && last.eligible.join() === p.eligible.join()) last.amount += p.amount;
    else merged.push({ ...p });
  }
  return merged;
}

/**
 * Pay out pots. `scores` = hand score per non-folded player, `order` = seat order starting
 * left of the dealer (odd chips go to the first winners in this order).
 */
export function distributePots(pots: Pot[], scores: Map<string, number>, order: string[]): Map<string, number> {
  const payouts = new Map<string, number>();
  for (const pot of pots) {
    const best = Math.max(...pot.eligible.map((id) => scores.get(id) ?? -1));
    const winners = order.filter((id) => pot.eligible.includes(id) && scores.get(id) === best);
    const share = Math.floor(pot.amount / winners.length);
    let rest = pot.amount - share * winners.length;
    for (const id of winners) {
      const extra = rest > 0 ? 1 : 0;
      rest -= extra;
      payouts.set(id, (payouts.get(id) ?? 0) + share + extra);
    }
  }
  return payouts;
}
