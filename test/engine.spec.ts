import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards } from '../src/game/cards';
import { evaluateBest, HandCategory } from '../src/game/evaluator';
import { computePots, distributePots } from '../src/game/sidepots';
import { applyAction, legalActions, startHand, publicView } from '../src/game/hand';

const cat = (s: string) => evaluateBest(parseCards(s)).category;
const score = (s: string) => evaluateBest(parseCards(s)).score;

test('evaluator: categories', () => {
  assert.equal(cat('As Ks Qs Js Ts 2d 3c'), HandCategory.StraightFlush);
  assert.equal(cat('9h 9d 9s 9c 2d 3c 4h'), HandCategory.FourOfAKind);
  assert.equal(cat('9h 9d 9s 4c 4d 2c 7h'), HandCategory.FullHouse);
  assert.equal(cat('2h 7h 9h Jh Kh 3c 4d'), HandCategory.Flush);
  assert.equal(cat('5h 6d 7s 8c 9d Kc 2h'), HandCategory.Straight);
  assert.equal(cat('9h 9d 9s 4c 5d 2c 7h'), HandCategory.ThreeOfAKind);
  assert.equal(cat('9h 9d 4s 4c 5d 2c 7h'), HandCategory.TwoPair);
  assert.equal(cat('9h 9d 3s 4c 8d 2c Kh'), HandCategory.Pair);
  assert.equal(cat('Ah 9d 3s 4c 8d 2c Kh'), HandCategory.HighCard);
});

test('evaluator: wheel is the lowest straight, ace-high straight beats it', () => {
  assert.equal(cat('Ah 2d 3s 4c 5d Kc 9h'), HandCategory.Straight);
  assert.ok(score('Ah 2d 3s 4c 5d Kc 9h') < score('6h 2d 3s 4c 5d Kc 9h'));
  assert.ok(score('Ah Kd Qs Jc Td 2c 3h') > score('9h Kd Qs Jc Td 2c 3h'));
});

test('evaluator: kickers and ties', () => {
  assert.ok(score('As Ad Kh 7c 4d 3c 2h') > score('Ac Ah Qh 7d 4s 3d 2c'));
  assert.equal(score('As Ad Kh Qc Jd 3c 2h'), score('Ac Ah Kd Qd Js 3d 2c'));
  assert.ok(score('9h 9d 9s 4c 4d 2c 7h') > score('8h 8d 8s Ac Ad 2c 7h'));
  assert.ok(score('2h 7h 9h Jh Kh 3c 4d') < score('3h 7h 9h Jh Kh 3c 4d'));
});

test('side pots: classic three-way all-in', () => {
  const pots = computePots([
    { id: 'A', total: 100, folded: false },
    { id: 'B', total: 300, folded: false },
    { id: 'C', total: 300, folded: false },
  ]);
  assert.deepEqual(pots, [
    { amount: 300, eligible: ['A', 'B', 'C'] },
    { amount: 400, eligible: ['B', 'C'] },
  ]);
});

test('side pots: folded chips stay in the pot but folded player cannot win', () => {
  const pots = computePots([
    { id: 'A', total: 50, folded: true },
    { id: 'B', total: 200, folded: false },
    { id: 'C', total: 200, folded: false },
  ]);
  assert.equal(pots.reduce((s, p) => s + p.amount, 0), 450);
  assert.ok(pots.every((p) => !p.eligible.includes('A')));
});

test('side pots: short stack wins main pot only, odd chip goes to first seat after button', () => {
  const pots = computePots([
    { id: 'A', total: 100, folded: false },
    { id: 'B', total: 300, folded: false },
    { id: 'C', total: 300, folded: false },
  ]);
  const payouts = distributePots(pots, new Map([['A', 9], ['B', 5], ['C', 5]]), ['B', 'C', 'A']);
  assert.equal(payouts.get('A'), 300);
  assert.equal(payouts.get('B'), 200);
  assert.equal(payouts.get('C'), 200);

  const odd = distributePots([{ amount: 101, eligible: ['B', 'C'] }], new Map([['B', 5], ['C', 5]]), ['C', 'B']);
  assert.equal(odd.get('C'), 51);
  assert.equal(odd.get('B'), 50);
});

test('hand: heads-up blinds, dealer acts first preflop, fold ends the hand', () => {
  const st = startHand([{ id: 'A', stack: 1000 }, { id: 'B', stack: 1000 }], 0, 5, 10);
  assert.equal(st.seats[0].bet, 5);
  assert.equal(st.seats[1].bet, 10);
  assert.equal(st.seats[st.actor!].id, 'A');
  assert.throws(() => applyAction(st, 'B', { type: 'check' }), /Not your turn/);
  applyAction(st, 'A', { type: 'fold' });
  assert.equal(st.phase, 'complete');
  assert.equal(st.seats[1].stack, 1005);
  assert.equal(st.result!.byFold, true);
});

test('hand: big blind gets the option, then flop is dealt', () => {
  const st = startHand([{ id: 'A', stack: 1000 }, { id: 'B', stack: 1000 }, { id: 'C', stack: 1000 }], 0, 5, 10);
  assert.equal(st.seats[st.actor!].id, 'A');
  applyAction(st, 'A', { type: 'call' });
  applyAction(st, 'B', { type: 'call' });
  assert.equal(st.phase, 'preflop');
  assert.equal(legalActions(st, 'C')!.actions.includes('check'), true);
  applyAction(st, 'C', { type: 'check' });
  assert.equal(st.phase, 'flop');
  assert.equal(st.board.length, 3);
  assert.equal(st.seats[st.actor!].id, 'B');
});

test('hand: raise validation', () => {
  const st = startHand([{ id: 'A', stack: 1000 }, { id: 'B', stack: 1000 }], 0, 5, 10);
  assert.throws(() => applyAction(st, 'A', { type: 'raise', amount: 15 }), /Min raise/);
  assert.throws(() => applyAction(st, 'A', { type: 'raise', amount: 5000 }), /Not enough/);
  applyAction(st, 'A', { type: 'raise', amount: 30 });
  assert.equal(st.currentBet, 30);
  assert.equal(legalActions(st, 'B')!.minRaiseTo, 50);
});

test('hand: hidden cards are not leaked in the public view', () => {
  const st = startHand([{ id: 'A', stack: 1000 }, { id: 'B', stack: 1000 }], 0, 5, 10);
  const v = publicView(st, 'A');
  assert.ok(v.seats[0].hole.every((c) => c !== null));
  assert.ok(v.seats[1].hole.every((c) => c === null));
});

test('hand: all-in runout reaches showdown and pays out', () => {
  const st = startHand([{ id: 'A', stack: 100 }, { id: 'B', stack: 300 }, { id: 'C', stack: 300 }], 0, 5, 10);
  applyAction(st, 'A', { type: 'allin' });
  applyAction(st, 'B', { type: 'allin' });
  applyAction(st, 'C', { type: 'call' });
  assert.equal(st.phase, 'complete');
  assert.equal(st.board.length, 5);
  assert.equal(Object.values(st.result!.payouts).reduce((a, b) => a + b, 0), 700);
});

test('property: chips are conserved over hundreds of random games', () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const rng = (max: number) => Math.floor(rnd() * max);

  for (let game = 0; game < 400; game++) {
    const n = 2 + rng(5);
    const players = Array.from({ length: n }, (_, i) => ({ id: `P${i}`, stack: 20 + rng(500) }));
    const totalChips = players.reduce((s, p) => s + p.stack, 0);
    const st = startHand(players, rng(n), 5, 10, rng);
    let guard = 0;
    while (st.phase !== 'complete') {
      assert.ok(guard++ < 200, 'hand did not terminate');
      const id = st.seats[st.actor!].id;
      const legal = legalActions(st, id)!;
      const roll = rnd();
      let action;
      if (roll < 0.15) action = { type: 'fold' as const };
      else if (roll < 0.3 && legal.actions.includes('raise')) action = { type: 'raise' as const, amount: legal.minRaiseTo + rng(legal.maxRaiseTo - legal.minRaiseTo + 1) };
      else if (roll < 0.35 && legal.actions.includes('allin')) action = { type: 'allin' as const };
      else action = { type: legal.actions.includes('check') ? ('check' as const) : ('call' as const) };
      applyAction(st, id, action);
    }
    const after = st.seats.reduce((s, x) => s + x.stack, 0);
    assert.equal(after, totalChips, `chips changed in game ${game}`);
  }
});
