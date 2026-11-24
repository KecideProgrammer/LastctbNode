import { randomInt } from 'crypto';

export type Suit = 'c' | 'd' | 'h' | 's';
export interface Card {
  rank: number; // 2..14 (14 = Ace)
  suit: Suit;
}

const SUITS: Suit[] = ['c', 'd', 'h', 's'];

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit });
  return deck;
}

/** Fisher-Yates with a cryptographically secure RNG. */
export function shuffle<T>(items: T[], rng: (max: number) => number = (m) => randomInt(m)): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const RANK_CHARS = '23456789TJQKA';
export const cardToString = (c: Card) => RANK_CHARS[c.rank - 2] + c.suit;
export const parseCard = (s: string): Card => ({ rank: RANK_CHARS.indexOf(s[0]) + 2, suit: s[1] as Suit });
export const parseCards = (s: string): Card[] => s.trim().split(/\s+/).map(parseCard);
