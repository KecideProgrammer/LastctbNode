import { Card, createDeck, shuffle } from './cards';
import { evaluateBest } from './evaluator';
import { computePots, distributePots, Pot } from './sidepots';

export type Phase = 'preflop' | 'flop' | 'turn' | 'river' | 'complete';
export type ActionType = 'fold' | 'check' | 'call' | 'raise' | 'allin';
export interface Action {
  type: ActionType;
  amount?: number; // for raise: the TOTAL bet size for this round ("raise to")
}

export interface Seat {
  id: string;
  stack: number;
  bet: number; // chips in front of the player this betting round
  total: number; // chips committed this hand
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  hole: Card[];
}

export interface HandState {
  seats: Seat[]; // in seat order
  dealer: number;
  smallBlind: number;
  bigBlind: number;
  phase: Phase;
  board: Card[];
  deck: Card[];
  currentBet: number;
  minRaise: number; // minimal raise increment
  actor: number | null; // seat index
  pots: Pot[];
  result: ShowdownResult | null;
}

export interface ShowdownResult {
  payouts: Record<string, number>;
  hands: Record<string, { category: number; score: number; hole: Card[] }>;
  byFold: boolean;
}

const canAct = (s: Seat) => !s.folded && !s.allIn;
const nextIdx = (st: HandState, from: number, pred: (s: Seat) => boolean): number | null => {
  const n = st.seats.length;
  for (let i = 1; i <= n; i++) {
    const idx = (from + i) % n;
    if (pred(st.seats[idx])) return idx;
  }
  return null;
};

function post(seat: Seat, amount: number) {
  const paid = Math.min(amount, seat.stack);
  seat.stack -= paid;
  seat.bet += paid;
  seat.total += paid;
  if (seat.stack === 0) seat.allIn = true;
}

export function startHand(
  players: { id: string; stack: number }[],
  dealer: number,
  smallBlind: number,
  bigBlind: number,
  rng?: (max: number) => number,
): HandState {
  if (players.length < 2) throw new Error('Need at least 2 players');
  const deck = shuffle(createDeck(), rng);
  const seats: Seat[] = players.map((p) => ({
    id: p.id, stack: p.stack, bet: 0, total: 0, folded: false, allIn: false, acted: false, hole: [],
  }));
  for (let r = 0; r < 2; r++) for (const s of seats) s.hole.push(deck.pop()!);

  const st: HandState = {
    seats, dealer, smallBlind, bigBlind, phase: 'preflop', board: [], deck,
    currentBet: bigBlind, minRaise: bigBlind, actor: null, pots: [], result: null,
  };
  const n = seats.length;
  const headsUp = n === 2;
  const sb = headsUp ? dealer : (dealer + 1) % n;
  const bb = headsUp ? (dealer + 1) % n : (dealer + 2) % n;
  post(seats[sb], smallBlind);
  post(seats[bb], bigBlind);
  st.actor = nextIdx(st, bb, canAct);
  // if blinds put everyone all-in, no betting is possible
  if (seats.filter(canAct).length < 2 && seats.every((s) => !canAct(s) || s.bet >= st.currentBet)) settleRound(st);
  return st;
}

export interface LegalActions {
  actions: ActionType[];
  toCall: number;
  minRaiseTo: number;
  maxRaiseTo: number;
}

export function legalActions(st: HandState, playerId: string): LegalActions | null {
  if (st.actor === null || st.seats[st.actor].id !== playerId) return null;
  const s = st.seats[st.actor];
  const toCall = Math.min(st.currentBet - s.bet, s.stack);
  const actions: ActionType[] = ['fold'];
  actions.push(st.currentBet === s.bet ? 'check' : 'call');
  const maxRaiseTo = s.bet + s.stack;
  const minRaiseTo = Math.min(st.currentBet + st.minRaise, maxRaiseTo);
  if (maxRaiseTo > st.currentBet) { actions.push('raise'); actions.push('allin'); }
  return { actions, toCall, minRaiseTo, maxRaiseTo };
}

export function applyAction(st: HandState, playerId: string, action: Action): HandState {
  if (st.phase === 'complete') throw new Error('Hand is over');
  if (st.actor === null || st.seats[st.actor].id !== playerId) throw new Error('Not your turn');
  const legal = legalActions(st, playerId)!;
  const s = st.seats[st.actor];

  switch (action.type) {
    case 'fold':
      s.folded = true;
      break;
    case 'check':
      if (!legal.actions.includes('check')) throw new Error('Cannot check');
      break;
    case 'call':
      if (!legal.actions.includes('call')) throw new Error('Nothing to call');
      post(s, legal.toCall);
      break;
    case 'raise':
    case 'allin': {
      if (!legal.actions.includes('raise')) throw new Error('Cannot raise');
      const raiseTo = action.type === 'allin' ? legal.maxRaiseTo : action.amount;
      if (raiseTo === undefined || !Number.isInteger(raiseTo)) throw new Error('Invalid amount');
      if (raiseTo > legal.maxRaiseTo) throw new Error('Not enough chips');
      if (raiseTo < legal.minRaiseTo && raiseTo !== legal.maxRaiseTo) throw new Error(`Min raise is ${legal.minRaiseTo}`);
      const increment = raiseTo - st.currentBet;
      post(s, raiseTo - s.bet);
      if (increment >= st.minRaise) {
        st.minRaise = increment;
        st.seats.forEach((o) => { if (o !== s) o.acted = false; }); // full raise re-opens betting
      }
      st.currentBet = raiseTo;
      break;
    }
    default:
      throw new Error('Unknown action');
  }
  s.acted = true;

  // everyone else folded?
  const alive = st.seats.filter((x) => !x.folded);
  if (alive.length === 1) { finishByFold(st, alive[0]); return st; }

  const roundDone = st.seats.filter(canAct).every((x) => x.acted && x.bet === st.currentBet);
  if (roundDone) settleRound(st);
  else st.actor = nextIdx(st, st.actor, (x) => canAct(x) && !(x.acted && x.bet === st.currentBet));
  return st;
}

/** Ends the betting round and moves on, running out the board if nobody can bet any more. */
function settleRound(st: HandState) {
  for (;;) {
    st.seats.forEach((x) => { x.bet = 0; x.acted = false; });
    st.currentBet = 0;
    st.minRaise = st.bigBlind;
    if (st.phase === 'river') return showdown(st);
    if (st.phase === 'preflop') { st.phase = 'flop'; st.board.push(st.deck.pop()!, st.deck.pop()!, st.deck.pop()!); }
    else if (st.phase === 'flop') { st.phase = 'turn'; st.board.push(st.deck.pop()!); }
    else { st.phase = 'river'; st.board.push(st.deck.pop()!); }
    if (st.seats.filter(canAct).length >= 2) {
      st.actor = nextIdx(st, st.dealer, canAct);
      return;
    }
    st.actor = null; // nobody can act -> loop deals the next street
  }
}

function finishByFold(st: HandState, winner: Seat) {
  const pot = st.seats.reduce((sum, x) => sum + x.total, 0);
  winner.stack += pot;
  st.pots = [{ amount: pot, eligible: [winner.id] }];
  st.result = { payouts: { [winner.id]: pot }, hands: {}, byFold: true };
  st.phase = 'complete';
  st.actor = null;
}

function showdown(st: HandState) {
  const scores = new Map<string, number>();
  const hands: ShowdownResult['hands'] = {};
  for (const s of st.seats) {
    if (s.folded) continue;
    const h = evaluateBest([...s.hole, ...st.board]);
    scores.set(s.id, h.score);
    hands[s.id] = { category: h.category, score: h.score, hole: s.hole };
  }
  st.pots = computePots(st.seats.map((s) => ({ id: s.id, total: s.total, folded: s.folded })));
  const n = st.seats.length;
  const order = Array.from({ length: n }, (_, i) => st.seats[(st.dealer + 1 + i) % n].id);
  const payouts = distributePots(st.pots, scores, order);
  for (const s of st.seats) s.stack += payouts.get(s.id) ?? 0;
  st.result = { payouts: Object.fromEntries(payouts), hands, byFold: false };
  st.phase = 'complete';
  st.actor = null;
}

/** What a given viewer is allowed to see (hole cards of others are hidden until showdown). */
export function publicView(st: HandState, viewerId?: string) {
  const reveal = st.phase === 'complete' && st.result && !st.result.byFold;
  return {
    phase: st.phase,
    board: st.board,
    pot: st.seats.reduce((sum, s) => sum + s.total, 0),
    currentBet: st.currentBet,
    actor: st.actor !== null ? st.seats[st.actor].id : null,
    dealer: st.seats[st.dealer].id,
    seats: st.seats.map((s) => ({
      id: s.id, stack: s.stack, bet: s.bet, folded: s.folded, allIn: s.allIn,
      hole: s.id === viewerId || (reveal && !s.folded) ? s.hole : s.hole.map(() => null),
    })),
    result: st.result,
  };
}
