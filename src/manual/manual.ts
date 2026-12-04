import { Card } from '../engine/cards';
import { evaluate, HandValue } from '../engine/evaluator';
import { applyAction, buildPots, GameState, PlayerAction, PotResult, startHand } from '../engine/game';
import type { HandRecord } from '../storage';

/*
 * Manual hand entry. The hand is never stored as a GameState: it is rebuilt from
 * the setup plus the list of actions every time, through the same engine the
 * simulator uses. That keeps whose-turn, min-raise, all-in and side-pot logic
 * identical, makes undo trivial, and lets the user fix cards or stacks after
 * entering actions.
 *
 * Seat 0 is always the button. Amounts in the setup are in the user's own units
 * (e.g. blinds 1/2); internally 1 unit = 100 chips so the engine stays integer.
 */

export const POSITION_NAMES: Record<number, string[]> = {
  2: ['BTN', 'BB'],
  3: ['BTN', 'SB', 'BB'],
  4: ['BTN', 'SB', 'BB', 'CO'],
  5: ['BTN', 'SB', 'BB', 'HJ', 'CO'],
  6: ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO'],
  7: ['BTN', 'SB', 'BB', 'UTG', 'LJ', 'HJ', 'CO'],
  8: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'LJ', 'HJ', 'CO'],
  9: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO'],
};

/** Seats in preflop acting order: UTG first, blinds last. */
export function seatOrder(n: number): number[] {
  if (n === 2) return [0, 1];
  return [...Array.from({ length: n - 3 }, (_, i) => i + 3), 0, 1, 2];
}

export const toChips = (u: number) => Math.round(u * 100);
export const fromChips = (c: number) => c / 100;

export interface ManualSeat { name: string; stack: number; cards: (Card | null)[] }
export interface ManualSetup {
  n: number;
  sb: number;
  bb: number;
  heroSeat: number;
  seats: ManualSeat[];
  board: (Card | null)[];
  time: number;
  note: string;
}
/** Showdown winner chosen by the user when someone's cards are unknown. 'split' = chop between all live players. */
export type WinnerChoice = number | 'split' | null;

export interface ManualDraft { setup: ManualSetup; actions: PlayerAction[]; winner: WinnerChoice }

export type Need =
  | { kind: 'board'; street: 'flop' | 'turn' | 'river'; slots: number[] }
  | { kind: 'winner'; live: number[] }
  | null;

export interface Built {
  game: GameState;
  /** Actions that could be applied (the rest were invalid after a setup change). */
  applied: number;
  need: Need;
  /** Final result with user choices applied, once the hand is complete. */
  result: { net: number[]; pots: PotResult[]; shown: Record<number, HandValue>; showdown: boolean } | null;
}

export function defaultSetup(n = 6, heroSeat = 3): ManualSetup {
  return {
    n, sb: 1, bb: 2, heroSeat: Math.min(heroSeat, n - 1),
    seats: Array.from({ length: n }, () => ({ name: '', stack: 200, cards: [null, null] })),
    board: [null, null, null, null, null],
    time: Date.now(),
    note: '',
  };
}

/** Resize the table, keeping what was already typed for seats that still exist. */
export function resize(s: ManualSetup, n: number): ManualSetup {
  const seats = Array.from({ length: n }, (_, i) => s.seats[i] ?? { name: '', stack: s.seats[0]?.stack ?? 100 * s.bb, cards: [null, null] });
  return { ...s, n, seats, heroSeat: Math.min(s.heroSeat, n - 1) };
}

const known = (cs: (Card | null)[]): cs is Card[] => cs.length === 2 && cs.every((c) => c !== null);

// Deterministic filler cards so a rebuild never changes under the user.
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildDeck(s: ManualSetup): Card[] {
  const used = new Set<Card>();
  for (const seat of s.seats) for (const c of seat.cards) if (c !== null) used.add(c);
  for (const c of s.board) if (c !== null) used.add(c);
  const free: Card[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) free.push(c);
  const r = rng(12345);
  for (let i = free.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [free[i], free[j]] = [free[j], free[i]];
  }
  let f = 0;
  const fill = (c: Card | null) => (c !== null ? c : free[f++]);
  // Draw order must mirror startHand/advance: two rounds of hole cards left of the button, then burn+flop, burn+turn, burn+river.
  const order: Card[] = [];
  for (let r2 = 0; r2 < 2; r2++) for (let k = 1; k <= s.n; k++) order.push(fill(s.seats[k % s.n].cards[r2] ?? null));
  order.push(free[f++], fill(s.board[0]), fill(s.board[1]), fill(s.board[2]));
  order.push(free[f++], fill(s.board[3]));
  order.push(free[f++], fill(s.board[4]));
  return order.reverse(); // the engine pops from the end
}

const BOARD_NEED: Record<string, { count: number; slots: number[] }> = {
  flop: { count: 3, slots: [0, 1, 2] },
  turn: { count: 4, slots: [3] },
  river: { count: 5, slots: [4] },
};

export function build(d: ManualDraft): Built {
  const s = d.setup;
  const g = startHand(
    s.seats.map((seat, i) => ({ name: seat.name || POSITION_NAMES[s.n][i], stack: toChips(seat.stack) })),
    0, toChips(s.sb), toChips(s.bb), 1, buildDeck(s),
  );
  let applied = 0;
  const boardMissing = (count: number) => s.board.slice(0, count).some((c) => c === null);
  const missingStreet = (): Need => {
    for (const st of ['flop', 'turn', 'river'] as const) {
      const { count, slots } = BOARD_NEED[st];
      if (g.board.length >= count && boardMissing(count)) {
        return { kind: 'board', street: st, slots: slots.filter((i) => s.board[i] === null).length ? slots.filter((i) => s.board[i] === null) : slots };
      }
    }
    return null;
  };
  for (const a of d.actions) {
    if (g.toAct === null || missingStreet()) break;
    try {
      applyAction(g, a);
    } catch {
      break;
    }
    applied++;
  }
  const needBoard = missingStreet();
  if (needBoard && needBoard.kind === 'board') {
    // Board slots not filled in yet: the engine dealt placeholders, so hide them.
    const count = BOARD_NEED[needBoard.street].count;
    return { game: { ...g, board: g.board.slice(0, count - (count === 3 ? 3 : 1)) }, applied, need: needBoard, result: null };
  }
  if (!g.result) return { game: g, applied, need: null, result: null };

  const r = g.result;
  if (!r.showdown) return { game: g, applied, need: null, result: { net: r.net, pots: r.pots, shown: r.shown, showdown: false } };

  // Showdown: evaluate known hands; ask who won if anyone still in has unknown cards.
  const live = g.players.filter((p) => !p.folded).map((p) => p.seat);
  const unknown = live.filter((i) => !known(s.seats[i].cards));
  const shown: Record<number, HandValue> = {};
  for (const i of live) if (known(s.seats[i].cards)) shown[i] = evaluate([...(s.seats[i].cards as Card[]), ...g.board]);
  if (!unknown.length) return { game: g, applied, need: null, result: { net: r.net, pots: r.pots, shown, showdown: true } };
  if (d.winner === null || (typeof d.winner === 'number' && !live.includes(d.winner))) {
    return { game: g, applied, need: { kind: 'winner', live }, result: null };
  }

  const { pots, refund } = buildPots(g.players);
  const won = g.players.map((_, i) => refund[i]);
  const potResults: PotResult[] = pots.map((pot) => {
    let winners = d.winner === 'split' ? pot.eligible : pot.eligible.includes(d.winner as number) ? [d.winner as number] : pot.eligible;
    winners = [...winners].sort((a, b) => a - b);
    const share = Math.floor(pot.amount / winners.length);
    let rem = pot.amount - share * winners.length;
    for (const w of winners) { won[w] += share + (rem > 0 ? 1 : 0); rem--; }
    return { amount: pot.amount, winners, eligible: pot.eligible };
  });
  const net = g.players.map((p) => won[p.seat] - p.totalBet);
  return { game: g, applied, need: null, result: { net, pots: potResults, shown, showdown: true } };
}

export function toRecord(d: ManualDraft, b: Built): HandRecord {
  const s = d.setup;
  if (!b.result) throw new Error('这手牌还没打完');
  if (!known(s.seats[s.heroSeat].cards)) throw new Error('请先填你的两张手牌');
  const names = POSITION_NAMES[s.n];
  const shown: HandRecord['shown'] = {};
  for (const [seat, v] of Object.entries(b.result.shown)) shown[+seat] = { name: v.name, best: v.best };
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    time: s.time,
    source: 'manual',
    heroSeat: s.heroSeat,
    sb: toChips(s.sb),
    bb: toChips(s.bb),
    button: 0,
    players: s.seats.map((seat, i) => ({
      seat: i,
      name: i === s.heroSeat ? '你' : seat.name.trim(),
      style: i === s.heroSeat ? 'hero' : 'player',
      position: names[i],
      stackStart: toChips(seat.stack),
      hole: known(seat.cards) ? (seat.cards as Card[]) : [],
    })),
    board: b.game.board,
    actions: b.game.actions,
    net: b.result.net,
    showdown: b.result.showdown,
    shown,
    pots: b.result.pots,
    note: s.note.trim() || undefined,
  };
}
