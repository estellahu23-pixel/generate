import type { BotStyle } from './ai/bot';
import { Card } from './engine/cards';
import { GameState, LoggedAction, PotResult, positionName, Street } from './engine/game';

export interface HandRecord {
  id: string;
  time: number;
  source: 'sim' | 'manual';
  heroSeat: number;
  sb: number;
  bb: number;
  button: number;
  players: { seat: number; name: string; style: BotStyle | 'hero' | 'player'; position: string; stackStart: number; hole: Card[] }[];
  board: Card[];
  actions: LoggedAction[];
  net: number[];
  showdown: boolean;
  shown: Record<number, { name: string; best: Card[] }>;
  pots: PotResult[];
  note?: string;
}

const KEY = 'poker.hands.v1';

export function loadHands(): HandRecord[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}

function saveAll(hands: HandRecord[]) {
  localStorage.setItem(KEY, JSON.stringify(hands));
}

export function addHand(h: HandRecord) {
  const all = loadHands();
  all.push(h);
  saveAll(all);
}

export function deleteHand(id: string) {
  saveAll(loadHands().filter((h) => h.id !== id));
}

export function clearHands() {
  saveAll([]);
}

export function updateNote(id: string, note: string) {
  saveAll(loadHands().map((h) => (h.id === id ? { ...h, note } : h)));
}

const EXPORT_KEY = 'poker.lastExport.v1';

export function lastExport(): { time: number; count: number } | null {
  try {
    return JSON.parse(localStorage.getItem(EXPORT_KEY) || 'null');
  } catch {
    return null;
  }
}

/** Remind after this many hands have been added since the last export. */
export const BACKUP_EVERY = 50;

export function exportHands(): string {
  localStorage.setItem(EXPORT_KEY, JSON.stringify({ time: Date.now(), count: loadHands().length }));
  return JSON.stringify({ app: 'poker-trainer', version: 1, hands: loadHands() }, null, 1);
}

/** Merge hands from an exported file. Returns the number of new hands added. */
export function importHands(json: string): number {
  const data = JSON.parse(json);
  const incoming: HandRecord[] = Array.isArray(data) ? data : data.hands;
  if (!Array.isArray(incoming)) throw new Error('文件格式不对');
  const all = loadHands();
  const ids = new Set(all.map((h) => h.id));
  let added = 0;
  for (const h of incoming) {
    if (h && h.id && !ids.has(h.id) && Array.isArray(h.actions)) {
      all.push(h);
      ids.add(h.id);
      added++;
    }
  }
  all.sort((a, b) => a.time - b.time);
  saveAll(all);
  return added;
}

export function recordFromGame(g: GameState, styles: (BotStyle | 'hero')[], heroSeat = 0): HandRecord {
  const r = g.result!;
  const shown: HandRecord['shown'] = {};
  for (const [seat, v] of Object.entries(r.shown)) shown[+seat] = { name: v.name, best: v.best };
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    time: Date.now(),
    source: 'sim',
    heroSeat,
    sb: g.sb,
    bb: g.bb,
    button: g.button,
    players: g.players.map((p) => ({
      seat: p.seat, name: p.name, style: styles[p.seat], position: positionName(p.seat, g.button, g.players.length),
      stackStart: p.stackStart, hole: p.hole,
    })),
    board: g.board,
    actions: g.actions,
    net: r.net,
    showdown: r.showdown,
    shown,
    pots: r.pots,
  };
}

// ---------- Stats ----------

export interface HeroStats {
  hands: number;
  netBB: number;
  bbPer100: number;
  vpip: number;
  pfr: number;
  threeBet: number;
  wtsd: number;
  wsd: number;
  byPosition: Record<string, { hands: number; netBB: number }>;
}

export function heroStats(hands: HandRecord[]): HeroStats {
  let netBB = 0, vpip = 0, pfr = 0, tbOpp = 0, tb = 0, saw = 0, sd = 0, sdWon = 0;
  const byPosition: HeroStats['byPosition'] = {};
  for (const h of hands) {
    const hero = h.heroSeat;
    const bbNet = h.net[hero] / h.bb;
    netBB += bbNet;
    const pos = h.players[hero].position;
    byPosition[pos] ??= { hands: 0, netBB: 0 };
    byPosition[pos].hands++;
    byPosition[pos].netBB += bbNet;

    const pre = h.actions.filter((a) => a.street === 'preflop' && a.type !== 'post');
    const mine = pre.filter((a) => a.seat === hero);
    if (mine.some((a) => a.type === 'call' || a.type === 'raise' || a.type === 'bet')) vpip++;
    if (mine.some((a) => a.type === 'raise' || a.type === 'bet')) pfr++;
    // 3-bet opportunity: hero acts facing exactly one raise.
    let raises = 0;
    for (const a of pre) {
      if (a.seat === hero && raises === 1) {
        tbOpp++;
        if (a.type === 'raise') tb++;
        break;
      }
      if (a.type === 'raise') raises++;
    }
    const foldStreet = h.actions.find((a) => a.seat === hero && a.type === 'fold')?.street;
    if (h.board.length >= 3 && foldStreet !== 'preflop') saw++;
    if (h.showdown && !foldStreet) {
      sd++;
      if (h.net[hero] > 0) sdWon++;
    }
  }
  const n = hands.length || 1;
  return {
    hands: hands.length,
    netBB,
    bbPer100: hands.length ? (netBB / hands.length) * 100 : 0,
    vpip: vpip / n,
    pfr: pfr / n,
    threeBet: tbOpp ? tb / tbOpp : 0,
    wtsd: saw ? sd / saw : 0,
    wsd: sd ? sdWon / sd : 0,
    byPosition,
  };
}

// ---------- Replay ----------

export interface ReplayStep {
  street: Street | 'result';
  boardCount: number;
  stacks: number[];
  bets: number[];
  pot: number; // chips already collected from previous streets
  folded: boolean[];
  action?: LoggedAction;
}

export function buildReplay(h: HandRecord): ReplayStep[] {
  const n = h.players.length;
  const stacks = h.players.map((p) => p.stackStart);
  let bets = Array(n).fill(0);
  const folded = Array(n).fill(false);
  let pot = 0;
  let street: Street = 'preflop';
  const boardFor = (s: Street) => ({ preflop: 0, flop: 3, turn: 4, river: 5 })[s];
  const steps: ReplayStep[] = [];
  const snap = (action?: LoggedAction, st: ReplayStep['street'] = street) =>
    steps.push({ street: st, boardCount: st === 'result' ? h.board.length : boardFor(street), stacks: [...stacks], bets: [...bets], pot, folded: [...folded], action });

  for (const a of h.actions) {
    if (a.street !== street) {
      pot += bets.reduce((x, y) => x + y, 0);
      bets = Array(n).fill(0);
      street = a.street;
      snap();
    }
    stacks[a.seat] -= a.amount;
    bets[a.seat] += a.amount;
    if (a.type === 'fold') folded[a.seat] = true;
    if (a.type !== 'post' || a.seat === (h.button + 2) % n) snap(a);
  }
  pot += bets.reduce((x, y) => x + y, 0);
  bets = Array(n).fill(0);
  // Board may have been run out after an all-in.
  for (let i = 0; i < n; i++) stacks[i] = h.players[i].stackStart + h.net[i];
  steps.push({ street: 'result', boardCount: h.board.length, stacks: [...stacks], bets, pot: 0, folded: [...folded] });
  return steps;
}
