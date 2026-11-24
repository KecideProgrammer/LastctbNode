import { Card } from './cards';

export enum HandCategory {
  HighCard = 0,
  Pair,
  TwoPair,
  ThreeOfAKind,
  Straight,
  Flush,
  FullHouse,
  FourOfAKind,
  StraightFlush,
}

export interface HandScore {
  score: number; // higher is better, directly comparable
  category: HandCategory;
}

/** Top card of a straight in `ranksDesc` (unique, sorted desc) or 0. Handles the wheel (A-2-3-4-5). */
function straightHigh(ranksDesc: number[]): number {
  const set = new Set(ranksDesc);
  if (set.has(14)) set.add(1);
  for (let high = 14; high >= 5; high--) {
    let ok = true;
    for (let k = 0; k < 5; k++) if (!set.has(high - k)) { ok = false; break; }
    if (ok) return high;
  }
  return 0;
}

export function evaluate5(cards: Card[]): HandScore {
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const unique = [...new Set(ranks)];
  const sHigh = unique.length === 5 ? straightHigh(unique) : 0;

  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  // groups sorted by (count desc, rank desc)
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const ordered = groups.map(([r]) => r);
  const shape = groups.map(([, n]) => n).join('');

  let category: HandCategory;
  let tiebreak: number[] = ordered;

  if (sHigh && flush) { category = HandCategory.StraightFlush; tiebreak = [sHigh]; }
  else if (shape === '41') category = HandCategory.FourOfAKind;
  else if (shape === '32') category = HandCategory.FullHouse;
  else if (flush) category = HandCategory.Flush;
  else if (sHigh) { category = HandCategory.Straight; tiebreak = [sHigh]; }
  else if (shape === '311') category = HandCategory.ThreeOfAKind;
  else if (shape === '221') category = HandCategory.TwoPair;
  else if (shape === '2111') category = HandCategory.Pair;
  else category = HandCategory.HighCard;

  // category + up to 5 tiebreak ranks, base 15 -> one comparable number
  const score = [category, ...tiebreak, 0, 0, 0, 0, 0].slice(0, 6).reduce((acc, r) => acc * 15 + r, 0);
  return { score, category };
}

/** Best 5-card hand out of 5..7 cards. */
export function evaluateBest(cards: Card[]): HandScore {
  if (cards.length < 5) throw new Error('Need at least 5 cards');
  let best: HandScore | null = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++)
    for (let b = a + 1; b < n - 3; b++)
      for (let c = b + 1; c < n - 2; c++)
        for (let d = c + 1; d < n - 1; d++)
          for (let e = d + 1; e < n; e++) {
            const s = evaluate5([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (!best || s.score > best.score) best = s;
          }
  return best!;
}
