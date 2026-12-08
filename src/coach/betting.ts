import { Card, handLabel } from '../engine/cards';
import type { LoggedAction, Street } from '../engine/game';
import { CLASS_SHORT, CLASSES, Dist, HClass } from '../postflop/board';
import { actWeights, classAt, Combo, equityVsCombos, lineFromActions, readLine } from '../postflop/readrange';
import type { Decision, HandCtx, LeakTag } from './coach';
import { villainRange } from './coach';

/*
 * Bet or check, when nobody has bet yet on this street (heads-up only).
 *
 * The opponent's range is read along his line (readrange.ts: preflop chart, then rules of thumb per action).
 * Each option gets a rough expected value, counted from the pot as it stands:
 *   Check  = equity against his whole range x pot
 *   Bet b  = he folds f of the time (we take the pot); otherwise he continues with a narrower range
 *            and we get equity-vs-that-range of (pot + 2b), minus our b.
 * It ignores later streets (checking a monster to trap, a draw's implied odds, his bluffs when we check),
 * so it leans towards betting strong hands and checking medium ones. That is the standard advice; the
 * coach text says it is an estimate.
 */

export type BetKey = 'check' | 'bet33' | 'bet75';
export interface BetOption {
  key: BetKey | 'actual';
  label: string;
  /** Chips put in (0 for check). */
  bet: number;
  /** Share of his range that continues (calls or raises). 1 for check. */
  cont: number;
  /** Our equity against what continues (his whole range for check). */
  eq: number;
  /** Expected chips we end the street with out of the current pot. */
  ev: number;
}
export interface BetSpot {
  pot: number;
  bb: number;
  villain: number;
  combos: number;
  dist: Dist;
  eqAll: number;
  options: BetOption[];
}

const BOARD_AT: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };
const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmt = (chips: number, bb: number) => `${+(chips / bb).toFixed(1)}BB`;
const signed = (chips: number, bb: number) => `${chips < 0 ? '−' : ''}${fmt(Math.abs(chips), bb)}`;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Share of each class that calls or raises a bet of `frac` pot. The rules of thumb alone fold too much
 * against a big bet, which would make every bluff look free; a regular defends at least the minimum
 * defence frequency, pot / (pot + bet), so the shortfall is made up from his best classes down.
 */
function contWeights(street: Exclude<Street, 'preflop'>, frac: number, mass: Record<HClass, number>): Record<HClass, number> {
  const call = actWeights({ street, act: 'call', frac });
  const raise = actWeights({ street, act: 'raise' });
  const out = {} as Record<HClass, number>;
  for (const k of CLASSES) out[k] = 1 - (1 - call[k]) * (1 - raise[k]);
  const total = CLASSES.reduce((t, k) => t + mass[k], 0);
  if (!total) return out;
  let need = total / (1 + frac) - CLASSES.reduce((t, k) => t + mass[k] * out[k], 0);
  for (const k of CLASSES) {
    if (need <= 0) break;
    const room = mass[k] * (1 - out[k]);
    const add = Math.min(room, need);
    if (mass[k] > 0) out[k] += add / mass[k];
    need -= add;
  }
  return out;
}

function massOf(combos: Combo[], board: Card[]): Record<HClass, number> {
  const m: Record<HClass, number> = { strong: 0, top: 0, mid: 0, draw: 0, weakdraw: 0, air: 0 };
  for (const x of combos) m[classAt([x.a, x.b], board)] += x.w;
  return m;
}

/** Bet `bet` into `pot`: how much of his range continues, our equity against it, and the rough value. */
function evalBet(hole: Card[], combos: Combo[], board: Card[], street: Exclude<Street, 'preflop'>, pot: number, bet: number, r: () => number, samples: number) {
  const wt = contWeights(street, bet / pot, massOf(combos, board));
  const cont: Combo[] = combos.map((x) => ({ ...x, w: x.w * wt[classAt([x.a, x.b], board)] }));
  const total = combos.reduce((t, x) => t + x.w, 0);
  const kept = cont.reduce((t, x) => t + x.w, 0);
  const share = total ? kept / total : 0;
  const eq = kept ? equityVsCombos(hole, cont, board, r, samples) : 0;
  return { cont: share, eq, ev: (1 - share) * pot + share * (eq * (pot + 2 * bet) - bet) };
}

/**
 * The bet-or-check question for the hero, with `prev` the actions so far. Null when it does not apply:
 * not heads-up, someone has already bet this street, no chips behind, or no read on the opponent.
 */
export function betSpot(c: HandCtx, prev: LoggedAction[], street: Street, samples = 1500): BetSpot | null {
  if (street === 'preflop' || c.hole.length !== 2) return null;
  const board = c.board.slice(0, BOARD_AT[street]);
  if (board.length !== BOARD_AT[street]) return null;
  const folded = new Set(prev.filter((x) => x.type === 'fold').map((x) => x.seat));
  const live = Array.from({ length: c.n }, (_, i) => i).filter((i) => i !== c.heroSeat && !folded.has(i) && prev.some((x) => x.seat === i));
  if (live.length !== 1) return null;
  const v = live[0];
  if (prev.some((x) => x.street === street && x.amount > 0)) return null;
  const pot = prev.reduce((s, x) => s + x.amount, 0);
  const left = (seat: number) => c.stackStart[seat] - prev.filter((x) => x.seat === seat).reduce((s, x) => s + x.amount, 0);
  const eff = Math.min(left(c.heroSeat), left(v));
  if (eff <= 0 || pot <= 0) return null;

  const read = readLine(villainRange(c, v), board, lineFromActions(prev, v), c.hole, '');
  const combos = read.combos;
  if (!combos.length) return null;
  const last = read.steps[read.steps.length - 1];
  const r = rng(pot * 31 + board.length * 7 + c.hole.length);
  const eqAll = equityVsCombos(c.hole, combos, board, r, samples);
  const s = street as Exclude<Street, 'preflop'>;

  const option = (key: BetOption['key'], frac: number, label: string): BetOption => {
    const bet = Math.min(Math.round(pot * frac), eff);
    return { key, label, bet, ...evalBet(c.hole, combos, board, s, pot, bet, r, samples) };
  };
  return {
    pot, bb: c.bb, villain: v, combos: last.combos, dist: last.dist, eqAll,
    options: [
      { key: 'check', label: 'Check', bet: 0, cont: 1, eq: eqAll, ev: eqAll * pot },
      option('bet33', 0.33, '下 1/3 池'),
      option('bet75', 0.75, '下 3/4 池'),
    ],
  };
}

/** Plain summary of his range: the three biggest classes. */
export function distText(d: Dist): string {
  return CLASSES.filter((k) => d[k] >= 0.01).sort((a, b) => d[b] - d[a]).slice(0, 3)
    .map((k) => `${CLASS_SHORT[k]} ${pct(d[k])}`).join('、');
}

/** Grade a postflop check or first bet, heads-up. */
export function gradeBetCheck(c: HandCtx, index: number, samples = 1500): Decision | null {
  const a = c.actions[index];
  if (a.type !== 'check' && a.type !== 'bet') return null;
  const prev = c.actions.slice(0, index);
  const sp = betSpot(c, prev, a.street, samples);
  if (!sp) return null;
  const { pot, bb } = sp;
  const street = a.street;
  const opts = [...sp.options];
  let mine: BetOption;
  if (a.type === 'check') mine = opts[0];
  else {
    // Value the bet he actually made at its own size.
    const frac = a.amount / pot;
    const near = frac <= 0.55 ? opts[1] : opts[2];
    if (Math.abs(near.bet - a.amount) <= pot * 0.08) mine = near;
    else {
      const board = c.board.slice(0, BOARD_AT[street]);
      const read = readLine(villainRange(c, sp.villain), board, lineFromActions(prev, sp.villain), c.hole, '');
      const e = evalBet(c.hole, read.combos, board, street as Exclude<Street, 'preflop'>, pot, a.amount, rng(a.amount + pot), samples);
      mine = { key: 'actual', label: `下 ${Math.round(frac * 100)}% 池`, bet: a.amount, ...e };
      opts.push(mine);
    }
  }
  const best = opts.reduce((x, y) => (y.ev > x.ev ? y : x));
  const loss = (best.ev - mine.ev) / pot;
  const river = street === 'river';
  let verdict: Decision['verdict'] = loss <= 0.05 ? 'good' : loss <= (river ? 0.12 : 0.15) ? 'ok' : 'mistake';
  // Before the river the model cannot see what a size sets up for later streets (a small bet keeps his
  // weak hands in for the next barrel), so a bet of the "wrong" size there is at worst 'ok'.
  if (!river && mine.key !== 'check' && best.key !== 'check' && verdict === 'mistake') verdict = 'ok';

  const preRaiser = [...c.actions.slice(0, index)].filter((x) => x.street === 'preflop' && x.type === 'raise').pop()?.seat;
  const cbet = street === 'flop' && a.type === 'bet' && preRaiser === c.heroSeat;
  const sname = street === 'flop' ? 'Flop' : street === 'turn' ? 'Turn' : 'River';
  const act = a.type === 'check' ? 'Check' : `${cbet ? 'C-bet' : 'Bet'} ${fmt(a.amount, bb)}`;
  const hand = handLabel(c.hole[0], c.hole[1]);

  let leak: LeakTag | undefined;
  let why: string;
  if (mine.key === 'check') {
    if (best.eq >= 0.5) { leak = 'post-missed-value'; why = `${best.label}时他继续的牌里你仍有 ${pct(best.eq)} 胜率，这手该下注拿价值，Check 让比你差的牌免费看牌或少付钱。`; }
    else { leak = 'post-missed-bluff'; why = `他的范围里很多牌扛不住下注：${best.label}约 ${pct(1 - best.cont)} 会弃牌，用这手诈唬比 Check 放弃更赚。`; }
  } else if (best.key === 'check') {
    if (sp.eqAll >= 0.5) { leak = 'post-thin-value'; why = `你对他整个范围有 ${pct(sp.eqAll)}，但下注后只有更强的牌会跟（你对跟注的牌只有 ${pct(mine.eq)}），比你差的都弃了。这种中等牌 Check 更好。`; }
    else {
      leak = 'post-bad-bluff';
      why = `下注后他只弃约 ${pct(1 - mine.cont)}，继续的牌你只有 ${pct(mine.eq)} 胜率。`
        + (sp.eqAll >= 0.15 ? `Check 的话你还能靠摊牌赢约 ${pct(sp.eqAll)}，下注只会吓跑比你差的牌。` : '这个诈唬不划算，Check 放弃更好。');
    }
  } else {
    leak = 'post-sizing';
    why = best.bet > mine.bet
      ? `下注是对的，但可以下得更大：${best.label}时他仍有 ${pct(best.cont)} 会继续，你对这些牌有 ${pct(best.eq)}。`
      : `下注是对的，但下小一点更好：${best.label}时他继续 ${pct(best.cont)}，大注只会让中等牌弃掉、留下更强的牌。`;
  }
  if (verdict !== 'mistake') leak = undefined;

  const evs = opts.map((o) => `${o.label} ${signed(o.ev, bb)}`).join('，');
  const lines = [
    `他现在的范围（约 ${sp.combos} 个组合）：${distText(sp.dist)}。你对他整个范围胜率约 ${pct(sp.eqAll)}。`,
    ...opts.filter((o) => o.key !== 'check').map((o) => `${o.label}（${fmt(o.bet, bb)}）：他约 ${pct(o.cont)} 继续，你对继续的牌胜率 ${pct(o.eq)}。`),
    `粗算每种打法平均能从这个底池（${fmt(pot, bb)}）拿回：${evs}。`,
    verdict === 'good'
      ? (mine.key === 'check' ? 'Check 合理。' : '下注合理。')
      : verdict === 'ok' ? `差别不大。${why}` : why,
  ];
  const chose: BetKey = mine.key === 'check' ? 'check' : a.amount / pot <= 0.55 ? 'bet33' : 'bet75';
  return {
    index, street, verdict, title: `${sname} ${act}（${hand}）`, detail: lines.join(''), leak,
    equity: sp.eqAll,
    bets: { chose, options: sp.options.map((o) => ({ key: o.key as BetKey, label: o.label, bet: o.bet, ev: o.ev })), pot },
  };
}
