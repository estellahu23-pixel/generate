import { Card, freshDeck, shuffle } from './cards';
import { evaluate, HandValue } from './evaluator';

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export const STREET_NAMES: Record<Street, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'post';
export const ACTION_NAMES: Record<ActionType, string> = {
  fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', post: 'Post',
};

export const POSITIONS_6MAX = ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO'];

export interface Player {
  seat: number;
  name: string;
  stack: number;
  hole: Card[];
  folded: boolean;
  allIn: boolean;
  /** Chips put in on the current street. */
  bet: number;
  /** Chips put in during the whole hand. */
  totalBet: number;
  /** Has acted since the last full raise. */
  acted: boolean;
  /** May still raise this round (false after an incomplete all-in raise they already acted before). */
  canRaise: boolean;
  stackStart: number;
}

export interface LoggedAction {
  street: Street;
  seat: number;
  type: ActionType;
  /** Chips added to the pot by this action. */
  amount: number;
  /** For bet/raise: total bet size on this street after the action. */
  to?: number;
  allIn?: boolean;
}

export interface PotResult {
  amount: number;
  winners: number[];
  eligible: number[];
}

export interface HandResult {
  pots: PotResult[];
  /** Net chips won/lost by each seat this hand. */
  net: number[];
  /** Hand values for players who reached showdown. */
  shown: Record<number, HandValue>;
  showdown: boolean;
}

export interface GameState {
  handNo: number;
  players: Player[];
  button: number;
  sb: number;
  bb: number;
  deck: Card[];
  board: Card[];
  street: Street;
  /** Seat to act, or null when the betting round / hand is over. */
  toAct: number | null;
  currentBet: number;
  /** Size of the last full raise (minimum raise increment). */
  minRaise: number;
  actions: LoggedAction[];
  result: HandResult | null;
}

export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  callAmount: number; // 0 if nothing to call
  canRaise: boolean;
  /** Raise/bet "to" bounds on this street. */
  minTo: number;
  maxTo: number;
}

export type PlayerAction =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  | { type: 'raise'; to: number }; // covers bets too

/** Seat names by table size, counted from the button. Up to 6 seats keep the 6-max names. */
const FULL_RING: Record<number, string[]> = {
  7: ['BTN', 'SB', 'BB', 'UTG', 'LJ', 'HJ', 'CO'],
  8: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'LJ', 'HJ', 'CO'],
  9: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO'],
};
export const positionName = (seat: number, button: number, n = 6) =>
  (FULL_RING[n] ?? POSITIONS_6MAX)[(seat - button + n) % n];

const nextSeat = (s: number, n: number) => (s + 1) % n;

export function potSize(g: GameState) {
  return g.players.reduce((a, p) => a + p.totalBet, 0);
}

export function startHand(
  seats: { name: string; stack: number }[],
  button: number,
  sb: number,
  bb: number,
  handNo: number,
  deck: Card[] = shuffle(freshDeck()),
): GameState {
  const n = seats.length;
  const players: Player[] = seats.map((s, i) => ({
    seat: i, name: s.name, stack: s.stack, stackStart: s.stack, hole: [],
    folded: false, allIn: false, bet: 0, totalBet: 0, acted: false, canRaise: true,
  }));
  const g: GameState = {
    handNo, players, button, sb, bb, deck: [...deck], board: [], street: 'preflop',
    toAct: null, currentBet: 0, minRaise: bb, actions: [], result: null,
  };
  // Deal two cards each, starting left of the button.
  for (let r = 0; r < 2; r++) {
    for (let k = 1; k <= n; k++) players[(button + k) % n].hole.push(g.deck.pop()!);
  }
  const sbSeat = n === 2 ? button : (button + 1) % n;
  const bbSeat = nextSeat(sbSeat, n);
  post(g, sbSeat, sb);
  post(g, bbSeat, bb);
  g.currentBet = bb;
  g.minRaise = bb;
  g.toAct = findNextToAct(g, bbSeat);
  if (g.toAct === null) advance(g);
  return g;
}

function post(g: GameState, seat: number, amount: number) {
  const p = g.players[seat];
  const a = Math.min(amount, p.stack);
  p.stack -= a;
  p.bet += a;
  p.totalBet += a;
  if (p.stack === 0) p.allIn = true;
  g.actions.push({ street: g.street, seat, type: 'post', amount: a, allIn: p.allIn || undefined });
}

const canAct = (p: Player) => !p.folded && !p.allIn;

/** Next seat after `from` that still needs to act this round, or null. */
function findNextToAct(g: GameState, from: number): number | null {
  const n = g.players.length;
  const live = g.players.filter((p) => !p.folded);
  if (live.length <= 1) return null;
  const actors = g.players.filter(canAct);
  // Only one player can still act and nobody to call against -> no more betting.
  if (actors.length === 1 && actors[0].bet >= g.currentBet) return null;
  if (actors.length === 0) return null;
  let s = from;
  for (let i = 0; i < n; i++) {
    s = nextSeat(s, n);
    const p = g.players[s];
    if (canAct(p) && (!p.acted || p.bet < g.currentBet)) return s;
  }
  return null;
}

export function legalActions(g: GameState): LegalActions | null {
  if (g.toAct === null) return null;
  const p = g.players[g.toAct];
  const toCall = Math.min(g.currentBet - p.bet, p.stack);
  const maxTo = p.bet + p.stack;
  const othersCanAct = g.players.some((o) => o.seat !== p.seat && canAct(o));
  const canRaise = p.canRaise && maxTo > g.currentBet && othersCanAct;
  return {
    canFold: toCall > 0,
    canCheck: toCall === 0,
    callAmount: toCall,
    canRaise,
    minTo: Math.min(g.currentBet + g.minRaise, maxTo),
    maxTo,
  };
}

/** Apply an action for the player to act. Mutates and returns the state. */
export function applyAction(g: GameState, action: PlayerAction): GameState {
  const seat = g.toAct;
  if (seat === null) throw new Error('Nobody to act');
  const p = g.players[seat];
  const legal = legalActions(g)!;

  switch (action.type) {
    case 'fold':
      if (!legal.canFold) return applyAction(g, { type: 'check' });
      p.folded = true;
      g.actions.push({ street: g.street, seat, type: 'fold', amount: 0 });
      break;
    case 'check':
      if (!legal.canCheck) throw new Error('Cannot check');
      g.actions.push({ street: g.street, seat, type: 'check', amount: 0 });
      break;
    case 'call': {
      if (legal.callAmount === 0) return applyAction(g, { type: 'check' });
      const a = legal.callAmount;
      p.stack -= a; p.bet += a; p.totalBet += a;
      if (p.stack === 0) p.allIn = true;
      g.actions.push({ street: g.street, seat, type: 'call', amount: a, allIn: p.allIn || undefined });
      break;
    }
    case 'raise': {
      if (!legal.canRaise) return applyAction(g, { type: 'call' });
      const to = Math.max(legal.minTo, Math.min(Math.floor(action.to), legal.maxTo));
      const added = to - p.bet;
      const raiseSize = to - g.currentBet;
      const wasBet = g.currentBet === 0;
      p.stack -= added; p.bet = to; p.totalBet += added;
      if (p.stack === 0) p.allIn = true;
      const fullRaise = raiseSize >= g.minRaise;
      for (const o of g.players) {
        if (o.seat === seat || !canAct(o)) continue;
        // An incomplete all-in raise does not reopen betting for players who already acted.
        if (!fullRaise && o.acted) o.canRaise = false;
        o.acted = false;
        if (fullRaise) o.canRaise = true;
      }
      if (fullRaise) g.minRaise = raiseSize;
      g.currentBet = to;
      g.actions.push({
        street: g.street, seat, type: wasBet ? 'bet' : 'raise', amount: added, to, allIn: p.allIn || undefined,
      });
      break;
    }
  }
  p.acted = true;
  g.toAct = findNextToAct(g, seat);
  if (g.toAct === null) advance(g);
  return g;
}

/** Move to the next street (or showdown) after a betting round finishes. */
function advance(g: GameState) {
  const live = g.players.filter((p) => !p.folded);
  if (live.length === 1) return finish(g);

  while (true) {
    for (const p of g.players) { p.bet = 0; p.acted = false; p.canRaise = true; }
    g.currentBet = 0;
    g.minRaise = g.bb;
    if (g.street === 'river') return finish(g);
    if (g.street === 'preflop') { g.street = 'flop'; g.deck.pop(); g.board.push(g.deck.pop()!, g.deck.pop()!, g.deck.pop()!); }
    else if (g.street === 'flop') { g.street = 'turn'; g.deck.pop(); g.board.push(g.deck.pop()!); }
    else { g.street = 'river'; g.deck.pop(); g.board.push(g.deck.pop()!); }
    g.toAct = findNextToAct(g, g.button);
    if (g.toAct !== null) return;
    // Everyone is all-in (or only one can act): keep dealing.
  }
}

/** Split contributions into main and side pots. Uncalled chips are returned first. */
export function buildPots(players: Player[]): { pots: { amount: number; eligible: number[] }[]; refund: number[] } {
  const contrib = players.map((p) => p.totalBet);
  const refund = players.map(() => 0);
  const sorted = [...contrib].sort((a, b) => b - a);
  if (sorted[0] > (sorted[1] ?? 0)) {
    const top = contrib.indexOf(sorted[0]);
    refund[top] = sorted[0] - (sorted[1] ?? 0);
    contrib[top] -= refund[top];
  }
  const levels = [...new Set(players.filter((p) => !p.folded).map((p) => contrib[p.seat]))]
    .filter((l) => l > 0)
    .sort((a, b) => a - b);
  const maxContrib = Math.max(...contrib);
  if (levels.length === 0 || levels[levels.length - 1] < maxContrib) levels.push(maxContrib);
  const pots: { amount: number; eligible: number[] }[] = [];
  let prev = 0;
  for (const L of levels) {
    let amount = 0;
    for (const c of contrib) amount += Math.max(0, Math.min(c, L) - prev);
    let eligible = players.filter((p) => !p.folded && contrib[p.seat] >= L).map((p) => p.seat);
    if (eligible.length === 0 && pots.length) eligible = pots[pots.length - 1].eligible;
    if (amount > 0) pots.push({ amount, eligible });
    prev = L;
  }
  return { pots, refund };
}

function finish(g: GameState) {
  g.toAct = null;
  const n = g.players.length;
  const live = g.players.filter((p) => !p.folded);
  const showdown = live.length > 1;
  const shown: Record<number, HandValue> = {};
  if (showdown) {
    // Deal out any remaining board cards (all-in before the river).
    while (g.board.length < 5) g.board.push(g.deck.pop()!);
    for (const p of live) shown[p.seat] = evaluate([...p.hole, ...g.board]);
  }
  const { pots, refund } = buildPots(g.players);
  const won = g.players.map((_, i) => refund[i]);
  const potResults: PotResult[] = [];
  for (const pot of pots) {
    let winners: number[];
    if (!showdown) winners = [live[0].seat];
    else {
      const best = Math.max(...pot.eligible.map((s) => shown[s].score));
      winners = pot.eligible.filter((s) => shown[s].score === best);
    }
    // Odd chips go to the winner closest to the left of the button.
    winners.sort((a, b) => ((a - g.button - 1 + n) % n) - ((b - g.button - 1 + n) % n));
    const share = Math.floor(pot.amount / winners.length);
    let rem = pot.amount - share * winners.length;
    for (const w of winners) { won[w] += share + (rem > 0 ? 1 : 0); rem--; }
    potResults.push({ amount: pot.amount, winners, eligible: pot.eligible });
  }
  for (const p of g.players) p.stack += won[p.seat];
  g.result = {
    pots: potResults,
    net: g.players.map((p) => p.stack - p.stackStart),
    shown,
    showdown,
  };
}
