import { Card, makeCard, RANKS } from '../engine/cards';
import { ALL_HANDS, combosOf, DEPTH_KINDS, Freq, freqOf, gridLabel, POSITIONS, SPOT_BY_ID, Spot, SpotKind, SPOTS } from './ranges';

export type Answer = 'raise' | 'call' | 'fold';
export type Pool = 'edge' | 'all' | 'mistakes';
export type Verdict = 'correct' | 'mixed' | 'wrong';

/** depth: 40 / 100 / 200BB for the 6-max Open, facing Open and facing 3Bet charts (default 100). */
export interface DrillOptions { kinds: SpotKind[]; pool: Pool; spotId?: string; depth?: 40 | 100 | 200 }
export interface Question { spotId: string; hand: string; cards: [Card, Card] }

type Rng = () => number;

const dominant = (f: Freq): Answer => (f.raise >= f.call && f.raise >= f.fold ? 'raise' : f.call >= f.fold ? 'call' : 'fold');

/**
 * Hands worth drilling: mixed hands, plus pure hands that sit next to a cell
 * with a different main action (the edges of the range). Pure folds deep in
 * the bottom-right corner and AA-type no-brainers are left out.
 */
export function edgeHands(spot: Spot): string[] {
  const out: string[] = [];
  for (let r = 0; r < 13; r++) {
    for (let c = 0; c < 13; c++) {
      const h = gridLabel(r, c);
      const f = freqOf(spot, h);
      const d = dominant(f);
      const mixed = Math.max(f.raise, f.call, f.fold) < 0.999;
      const nb = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]
        .filter(([y, x]) => y >= 0 && y < 13 && x >= 0 && x < 13)
        .some(([y, x]) => dominant(freqOf(spot, gridLabel(y, x))) !== d);
      if (mixed || nb) out.push(h);
    }
  }
  return out;
}

function weighted<T>(items: T[], weight: (t: T) => number, rng: Rng): T {
  const total = items.reduce((a, t) => a + weight(t), 0);
  let x = rng() * total;
  for (const t of items) {
    x -= weight(t);
    if (x < 0) return t;
  }
  return items[items.length - 1];
}

/** Concrete hole cards for a hand label like "AKs", "T9o", "77". */
export function cardsFor(hand: string, rng: Rng = Math.random): [Card, Card] {
  const hi = RANKS.indexOf(hand[0]), lo = RANKS.indexOf(hand[1]);
  const s1 = Math.floor(rng() * 4);
  if (hand[2] === 's') return [makeCard(hi, s1), makeCard(lo, s1)];
  let s2 = Math.floor(rng() * 3);
  if (s2 >= s1) s2++;
  return [makeCard(hi, s1), makeCard(lo, s2)];
}

export function spotsFor(opts: DrillOptions): Spot[] {
  if (opts.spotId && SPOT_BY_ID.has(opts.spotId)) return [SPOT_BY_ID.get(opts.spotId)!];
  const d = opts.depth ?? 100;
  const list = SPOTS.filter((s) => opts.kinds.includes(s.kind) && (!DEPTH_KINDS.includes(s.kind) || (s.depth ?? 100) === d));
  return list.length ? list : SPOTS;
}

export function nextQuestion(opts: DrillOptions, stats: DrillStats, prev?: Question | null, rng: Rng = Math.random): Question {
  const spots = spotsFor(opts);
  const ids = new Set(spots.map((s) => s.id));
  for (let attempt = 0; attempt < 20; attempt++) {
    let spot: Spot, hand: string;
    const misses = stats.mistakes.filter((m) => ids.has(m.spotId));
    if (opts.pool === 'mistakes' && misses.length) {
      const m = misses[Math.floor(rng() * misses.length)];
      spot = SPOT_BY_ID.get(m.spotId)!;
      hand = m.hand;
    } else {
      // Pick the kind first so a kind with many charts (short stacks) doesn't crowd out the others.
      const kinds = [...new Set(spots.map((s) => s.kind))];
      const kind = kinds[Math.floor(rng() * kinds.length)];
      const of = spots.filter((s) => s.kind === kind);
      spot = of[Math.floor(rng() * of.length)];
      const pool = opts.pool === 'all' ? ALL_HANDS : edgeHands(spot);
      hand = weighted(pool.length ? pool : ALL_HANDS, combosOf, rng);
    }
    const same = prev && prev.spotId === spot.id && prev.hand === hand;
    if (!same || attempt === 19) return { spotId: spot.id, hand, cards: cardsFor(hand, rng) };
  }
  throw new Error('unreachable');
}

/**
 * correct: the main action, or any action played at least half the time.
 * mixed:   a real but minority frequency (>= 20%): fine in practice, not counted as a miss.
 * wrong:   the chart never (or almost never) takes this action.
 */
export function grade(spot: Spot, hand: string, answer: Answer): Verdict {
  const f = freqOf(spot, hand);
  const v = f[answer];
  if (v >= 0.5 || v >= Math.max(f.raise, f.call, f.fold) - 1e-9) return 'correct';
  if (v >= 0.2) return 'mixed';
  return 'wrong';
}

// ---------------- Persistence ----------------

export interface DrillStats {
  total: number;
  correct: number;
  bestStreak: number;
  bySpot: Record<string, { n: number; ok: number }>;
  /** Recent misses, newest first. A correct answer later removes the entry. */
  mistakes: { spotId: string; hand: string; time: number }[];
}

const KEY = 'poker.drill.v1';
const MAX_MISTAKES = 60;

export const emptyStats = (): DrillStats => ({ total: 0, correct: 0, bestStreak: 0, bySpot: {}, mistakes: [] });

export function loadDrillStats(): DrillStats {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return s && typeof s.total === 'number' && Array.isArray(s.mistakes) ? s : emptyStats();
  } catch {
    return emptyStats();
  }
}

export function saveDrillStats(s: DrillStats) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Pure update: returns the new stats. 'mixed' counts as correct. */
export function recordAnswer(s: DrillStats, q: Question, verdict: Verdict, streak: number, now = Date.now()): DrillStats {
  const ok = verdict !== 'wrong';
  const prev = s.bySpot[q.spotId] ?? { n: 0, ok: 0 };
  const rest = s.mistakes.filter((m) => !(m.spotId === q.spotId && m.hand === q.hand));
  return {
    total: s.total + 1,
    correct: s.correct + (ok ? 1 : 0),
    bestStreak: Math.max(s.bestStreak, streak),
    bySpot: { ...s.bySpot, [q.spotId]: { n: prev.n + 1, ok: prev.ok + (ok ? 1 : 0) } },
    mistakes: ok ? rest : [{ spotId: q.spotId, hand: q.hand, time: now }, ...rest].slice(0, MAX_MISTAKES),
  };
}

/** Spots with the lowest accuracy (at least `minN` answers). */
export function weakSpots(s: DrillStats, minN = 5, limit = 3) {
  return Object.entries(s.bySpot)
    .filter(([id, v]) => v.n >= minN && SPOT_BY_ID.has(id))
    .map(([id, v]) => ({ spot: SPOT_BY_ID.get(id)!, n: v.n, rate: v.ok / v.n }))
    .filter((x) => x.rate < 0.9)
    .sort((a, b) => a.rate - b.rate)
    .slice(0, limit);
}

/** One-line description of the situation, as it would happen at the table. */
export function situation(spot: Spot): string {
  if (spot.depth) return `有效筹码 ${spot.depth}BB。${situation({ ...spot, depth: undefined })}`;
  if (spot.kind === 'rfi') return `前面所有人都 Fold，轮到你在 ${spot.hero} 行动。`;
  if (spot.kind === 'rfi9') return `9 人桌，前面所有人都 Fold，轮到你在 ${spot.hero} 行动。`;
  if (spot.kind === 'push') {
    return `有效筹码 ${spot.stack}BB${spot.ante ? '，有 BB 前注（1BB）' : ''}。前面所有人都 Fold，轮到你在 ${spot.hero}：全下还是弃牌？`;
  }
  if (spot.kind === 'callpush') {
    return `有效筹码 ${spot.stack}BB${spot.ante ? '，有 BB 前注（1BB）' : ''}。${spot.villain} 全下，中间的人都 Fold，轮到你在 ${spot.hero}：跟还是弃？`;
  }
  if (spot.kind === 'bvb') {
    return spot.hero === 'BB'
      ? '前面所有人都 Fold，SB 补了 0.5BB（Limp），轮到你在 BB（可以免费 Check）。'
      : '前面所有人都 Fold，轮到你在 SB，只剩 BB 一个对手（可以 Limp：补 0.5BB）。';
  }
  if (spot.kind === 'iso') {
    if (spot.hero === 'BB') return '前面有 1 人 Limp（跟 1BB），其他人都 Fold，轮到你在 BB（可以免费 Check）。';
    if (spot.hero === 'SB') return '前面有 1 人 Limp（跟 1BB），其他人都 Fold，轮到你在 SB（补 0.5BB 就能看 Flop）。';
    return `前面有 1 人 Limp（跟 1BB），其他人都 Fold，轮到你在 ${spot.hero} 行动。`;
  }
  if (spot.kind === 'vsOpen') {
    const size = spot.villain === 'SB' ? '3BB' : '2.5BB';
    const gap = POSITIONS.indexOf(spot.hero) - POSITIONS.indexOf(spot.villain!) > 1;
    return `${spot.villain} Open 到 ${size}，${gap ? '中间的人都 Fold，' : ''}轮到你在 ${spot.hero} 行动。`;
  }
  return `你在 ${spot.hero} Open 到 ${spot.hero === 'SB' ? '3BB' : '2.5BB'}，后面有人 3Bet，其他人都 Fold，轮到你。`;
}
