import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { Table } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Action, applyAction, HandState, legalActions, publicView, startHand } from './hand';

const TURN_MS = 20_000;
const NEXT_HAND_MS = 5_000;

interface Player {
  userId: string;
  username: string;
  stack: number;
  isBot: boolean;
  leaving: boolean;
}

interface Runtime {
  cfg: Table;
  players: Player[]; // seat order
  hand: HandState | null;
  handPlayers: Player[];
  dealer: number;
  startStacks: Record<string, number>;
  log: { player: string; phase: string; action: Action }[];
  deadline: number | null;
  turnTimer?: NodeJS.Timeout;
  nextHandTimer?: NodeJS.Timeout;
}

export type Emitter = (userId: string, event: string, payload: unknown) => void;

@Injectable()
export class TableManager {
  private log = new Logger('TableManager');
  private tables = new Map<string, Runtime>();
  private seatOf = new Map<string, string>(); // userId -> tableId
  private joining = new Set<string>();
  private emitter: Emitter = () => undefined;
  private botSeq = 0;

  constructor(private prisma: PrismaService) {}

  setEmitter(e: Emitter) { this.emitter = e; }
  tableOf(userId: string) { return this.seatOf.get(userId); }

  // ---------------------------------------------------------------- seating

  private async runtime(tableId: string): Promise<Runtime> {
    let rt = this.tables.get(tableId);
    if (!rt) {
      const cfg = await this.prisma.table.findUnique({ where: { id: tableId } });
      if (!cfg) throw new BadRequestException('Table not found');
      rt = this.tables.get(tableId) ?? { cfg, players: [], hand: null, handPlayers: [], dealer: -1, startStacks: {}, log: [], deadline: null };
      this.tables.set(tableId, rt);
    }
    return rt;
  }

  async join(userId: string, username: string, tableId: string, buyIn: number) {
    if (this.seatOf.has(userId) || this.joining.has(userId)) throw new BadRequestException('Already seated');
    this.joining.add(userId);
    try {
      const rt = await this.runtime(tableId);
      if (!Number.isInteger(buyIn) || buyIn < rt.cfg.minBuyIn || buyIn > rt.cfg.maxBuyIn)
        throw new BadRequestException(`Buy-in must be ${rt.cfg.minBuyIn}-${rt.cfg.maxBuyIn}`);
      if (rt.players.length >= rt.cfg.maxSeats) throw new BadRequestException('Table is full');

      // atomic debit: succeeds only if the balance is sufficient
      await this.prisma.$transaction(async (tx) => {
        const r = await tx.user.updateMany({ where: { id: userId, balance: { gte: buyIn } }, data: { balance: { decrement: buyIn } } });
        if (r.count === 0) throw new BadRequestException('Not enough chips');
        await tx.transaction.create({ data: { userId, type: 'BUY_IN', amount: -buyIn } });
      });

      if (rt.players.length >= rt.cfg.maxSeats) { // lost the race for the last seat -> refund
        await this.credit(userId, buyIn);
        throw new BadRequestException('Table is full');
      }
      rt.players.push({ userId, username, stack: buyIn, isBot: false, leaving: false });
      this.seatOf.set(userId, tableId);
      this.broadcast(rt);
      this.maybeStartHand(rt);
    } finally {
      this.joining.delete(userId);
    }
  }

  async addBot(tableId: string) {
    const rt = await this.runtime(tableId);
    if (rt.players.length >= rt.cfg.maxSeats) throw new BadRequestException('Table is full');
    const id = `bot:${++this.botSeq}`;
    rt.players.push({ userId: id, username: `Bot ${this.botSeq}`, stack: rt.cfg.minBuyIn, isBot: true, leaving: false });
    this.broadcast(rt);
    this.maybeStartHand(rt);
  }

  async leave(userId: string) {
    const rt = this.tables.get(this.seatOf.get(userId) ?? '');
    const p = rt?.players.find((x) => x.userId === userId);
    if (!rt || !p) throw new BadRequestException('Not seated');
    p.leaving = true;
    if (rt.hand && rt.hand.phase !== 'complete' && rt.handPlayers.includes(p)) {
      // folds on their turn (immediately if it is their turn right now)
      if (rt.hand.seats[rt.hand.actor ?? -1]?.id === userId) this.autoAct(rt);
    } else {
      await this.removePlayer(rt, p);
    }
    this.broadcast(rt);
  }

  private async removePlayer(rt: Runtime, p: Player) {
    rt.players = rt.players.filter((x) => x !== p);
    if (p.isBot) return;
    this.seatOf.delete(p.userId);
    this.emitter(p.userId, 'table:left', { tableId: rt.cfg.id });
    if (p.stack > 0) await this.credit(p.userId, p.stack, 'CASH_OUT');
  }

  private async credit(userId: string, amount: number, type: 'BUY_IN' | 'CASH_OUT' = 'BUY_IN') {
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { balance: { increment: amount } } }),
      this.prisma.transaction.create({ data: { userId, type, amount } }),
    ]);
  }

  // ---------------------------------------------------------------- game loop

  private maybeStartHand(rt: Runtime) {
    if (rt.hand && rt.hand.phase !== 'complete') return;
    if (rt.nextHandTimer) return;
    if (rt.players.filter((p) => p.stack > 0 && !p.leaving).length < 2) return;
    rt.nextHandTimer = setTimeout(() => { rt.nextHandTimer = undefined; this.beginHand(rt); }, 2000);
  }

  private beginHand(rt: Runtime) {
    const seated = rt.players.filter((p) => p.stack > 0 && !p.leaving);
    if (seated.length < 2) return this.broadcast(rt);
    rt.handPlayers = seated;
    rt.dealer = (rt.dealer + 1) % seated.length;
    rt.startStacks = Object.fromEntries(seated.map((p) => [p.userId, p.stack]));
    rt.log = [];
    rt.hand = startHand(seated.map((p) => ({ id: p.userId, stack: p.stack })), rt.dealer, rt.cfg.smallBlind, rt.cfg.bigBlind);
    this.afterChange(rt);
  }

  act(userId: string, action: Action) {
    const rt = this.tables.get(this.seatOf.get(userId) ?? '');
    if (!rt?.hand) throw new BadRequestException('No hand in progress');
    try {
      this.apply(rt, userId, action);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    this.afterChange(rt);
  }

  private apply(rt: Runtime, userId: string, action: Action) {
    rt.log.push({ player: userId, phase: rt.hand!.phase, action });
    applyAction(rt.hand!, userId, action);
  }

  private afterChange(rt: Runtime) {
    clearTimeout(rt.turnTimer);
    rt.deadline = null;
    const hand = rt.hand!;
    if (hand.phase === 'complete') { this.broadcast(rt); void this.finishHand(rt); return; }

    const actor = rt.handPlayers.find((p) => p.userId === hand.seats[hand.actor!].id)!;
    if (actor.leaving) { this.autoAct(rt); return; }
    if (actor.isBot) {
      rt.turnTimer = setTimeout(() => this.botAct(rt, actor), 900 + Math.random() * 900);
    } else {
      rt.deadline = Date.now() + TURN_MS;
      rt.turnTimer = setTimeout(() => this.autoAct(rt), TURN_MS);
    }
    this.broadcast(rt);
  }

  /** Timeout / leaving player: check if free, otherwise fold. */
  private autoAct(rt: Runtime) {
    const hand = rt.hand;
    if (!hand || hand.actor === null) return;
    const id = hand.seats[hand.actor].id;
    const legal = legalActions(hand, id)!;
    this.apply(rt, id, { type: legal.actions.includes('check') ? 'check' : 'fold' });
    this.afterChange(rt);
  }

  private botAct(rt: Runtime, bot: Player) {
    const hand = rt.hand;
    if (!hand || hand.actor === null || hand.seats[hand.actor].id !== bot.userId) return;
    const legal = legalActions(hand, bot.userId)!;
    const seat = hand.seats[hand.actor];
    let action: Action;
    if (legal.actions.includes('raise') && Math.random() < 0.12) action = { type: 'raise', amount: legal.minRaiseTo };
    else if (legal.actions.includes('check')) action = { type: 'check' };
    else if (legal.toCall <= seat.stack * 0.25 || Math.random() < 0.2) action = { type: 'call' };
    else action = { type: 'fold' };
    this.apply(rt, bot.userId, action);
    this.afterChange(rt);
  }

  private async finishHand(rt: Runtime) {
    const hand = rt.hand!;
    for (const s of hand.seats) {
      const p = rt.handPlayers.find((x) => x.userId === s.id);
      if (p) p.stack = s.stack;
    }
    try {
      await this.prisma.handHistory.create({
        data: {
          tableId: rt.cfg.id,
          players: hand.seats.map((s) => ({ id: s.id, startStack: rt.startStacks[s.id], hole: s.hole })) as any,
          board: hand.board as any,
          actions: rt.log as any,
          payouts: hand.result!.payouts as any,
        },
      });
      for (const s of hand.seats.filter((x) => !x.id.startsWith('bot:'))) {
        const won = (hand.result!.payouts[s.id] ?? 0) > 0;
        await this.prisma.user.update({
          where: { id: s.id },
          data: { handsPlayed: { increment: 1 }, ...(won ? { handsWon: { increment: 1 } } : {}) },
        });
      }
    } catch (e) {
      this.log.error('Failed to persist hand', e as Error);
    }
    setTimeout(async () => {
      for (const p of [...rt.players]) if (p.leaving || p.stack === 0) await this.removePlayer(rt, p);
      rt.hand = null;
      this.broadcast(rt);
      this.maybeStartHand(rt);
    }, NEXT_HAND_MS);
  }

  // ---------------------------------------------------------------- state

  chat(userId: string, text: string) {
    const rt = this.tables.get(this.seatOf.get(userId) ?? '');
    const p = rt?.players.find((x) => x.userId === userId);
    if (!rt || !p) throw new BadRequestException('Not seated');
    for (const q of rt.players) this.emitter(q.userId, 'table:chat', { from: p.username, text: text.slice(0, 200) });
  }

  stateFor(userId: string) {
    const rt = this.tables.get(this.seatOf.get(userId) ?? '');
    if (!rt) return null;
    const names = Object.fromEntries(rt.players.map((p) => [p.userId, p.username]));
    return {
      table: { id: rt.cfg.id, name: rt.cfg.name, smallBlind: rt.cfg.smallBlind, bigBlind: rt.cfg.bigBlind },
      players: rt.players.map((p) => ({ userId: p.userId, username: p.username, stack: p.stack, isBot: p.isBot })),
      hand: rt.hand ? { ...publicView(rt.hand, userId), names, legal: legalActions(rt.hand, userId), deadline: rt.deadline } : null,
    };
  }

  private broadcast(rt: Runtime) {
    for (const p of rt.players) if (!p.isBot) this.emitter(p.userId, 'table:state', this.stateFor(p.userId));
  }
}
