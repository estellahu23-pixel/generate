import { rangeCombos } from '../engine/calc';
import { EquityCalc } from '../engine/calc';
import { Card, RANKS, rankOf, suitOf } from '../engine/cards';
import { evaluate, HandCategory } from '../engine/evaluator';
import { Position, rangeText, SPOT_BY_ID, SPOTS } from '../gto/ranges';

/*
 * Board analysis: how two preflop ranges (from the charts) hit a flop or turn.
 * Range advantage = equity of one whole range against the other on this board.
 * Nut advantage   = share of strong hands (two pair or better) in each range.
 * The c-bet advice is the standard reading of those two numbers, not a solver output.
 */

export interface Side { pos: Position; range: string; role: string }
export interface Matchup { id: string; title: string; kind: 'srp' | '3bp'; pfr: Side; caller: Side }

const ORDER_POST: Position[] = ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN'];
/** True when `a` acts after `b` on the flop. */
export const inPosition = (a: Position, b: Position) => ORDER_POST.indexOf(a) > ORDER_POST.indexOf(b);

export const MATCHUPS: Matchup[] = (() => {
  const out: Matchup[] = [];
  for (const s of SPOTS) {
    if (s.kind !== 'vsOpen' || s.depth) continue;
    const rfi = SPOT_BY_ID.get(`rfi-${s.villain}`);
    if (rfi && s.call.size) {
      out.push({
        id: `srp-${s.villain}-${s.hero}`, kind: 'srp', title: `${s.villain} Open，${s.hero} 跟注`,
        pfr: { pos: s.villain!, range: rangeText(rfi.raise), role: 'Open' },
        caller: { pos: s.hero, range: rangeText(s.call), role: '跟注' },
      });
    }
    const v3 = SPOT_BY_ID.get(`3b-${s.villain}`);
    if (v3 && v3.call.size && s.raise.size) {
      out.push({
        id: `3bp-${s.hero}-${s.villain}`, kind: '3bp', title: `${s.hero} 3Bet，${s.villain} 跟注`,
        pfr: { pos: s.hero, range: rangeText(s.raise), role: '3Bet' },
        caller: { pos: s.villain!, range: rangeText(v3.call), role: '跟注 3Bet' },
      });
    }
  }
  return out;
})();
export const MATCHUP_BY_ID = new Map(MATCHUPS.map((m) => [m.id, m]));

// ---------------- Hand classes ----------------

export type HClass = 'strong' | 'top' | 'mid' | 'draw' | 'weakdraw' | 'air';
export const CLASS_NAMES: Record<HClass, string> = {
  strong: '两对以上（强牌）',
  top: '超对 / 顶对',
  mid: '中低对子',
  draw: '强听牌（同花听牌、两头顺）',
  weakdraw: '弱听牌（卡顺、后门）/ 高张',
  air: '空气',
};
export const CLASS_SHORT: Record<HClass, string> = { strong: '强牌', top: '顶对/超对', mid: '中低对子', draw: '强听牌', weakdraw: '弱听牌/高张', air: '空气' };
export const CLASSES: HClass[] = ['strong', 'top', 'mid', 'draw', 'weakdraw', 'air'];

const straightIn = (mask: number) => {
  for (let h = 12; h >= 4; h--) if (((mask >> (h - 4)) & 31) === 31) return true;
  return (mask & 0b1111) === 0b1111 && !!(mask & (1 << 12));
};

/** Classify a hand on a 3- or 4-card board. */
export function classify(hole: Card[], board: Card[]): HClass {
  const br = board.map(rankOf);
  const hr = hole.map(rankOf);
  const top = Math.max(...br);
  const cat = evaluate([...hole, ...board]).category;
  const pocket = hr[0] === hr[1];
  // Pairs made with at least one hole card.
  const holePairs = new Set<number>();
  if (pocket) holePairs.add(hr[0]);
  for (const r of hr) if (br.includes(r)) holePairs.add(r);
  const trips = (pocket && br.includes(hr[0])) || hr.some((r) => br.filter((x) => x === r).length >= 2);

  if (cat >= HandCategory.Straight || trips || (cat >= HandCategory.TwoPair && holePairs.size >= 2)) return 'strong';
  if (cat === HandCategory.FullHouse || cat === HandCategory.Quads) return 'strong';

  // Draws.
  const all = [...hole, ...board];
  const suitCount = [0, 1, 2, 3].map((s) => all.filter((c) => suitOf(c) === s).length);
  const fd = [0, 1, 2, 3].some((s) => suitCount[s] === 4 && hole.some((c) => suitOf(c) === s));
  const bdfd = board.length === 3 && [0, 1, 2, 3].some((s) => suitCount[s] === 3 && hole.some((c) => suitOf(c) === s));
  let mask = 0, bmask = 0;
  for (const c of all) mask |= 1 << rankOf(c);
  for (const c of board) bmask |= 1 << rankOf(c);
  let outs = 0;
  for (let r = 0; r < 13; r++) {
    if (mask & (1 << r)) continue;
    if (straightIn(mask | (1 << r)) && !straightIn(bmask | (1 << r))) outs++;
  }
  const oesd = outs >= 2, gut = outs === 1;

  if (holePairs.size) {
    const p = Math.max(...holePairs);
    if ((pocket && hr[0] > top) || p === top) return 'top';
    return fd || oesd ? 'draw' : 'mid';
  }
  if (fd || oesd) return 'draw';
  const overs = hr.filter((r) => r > top).length;
  if (gut || bdfd || overs === 2) return 'weakdraw';
  return 'air';
}

export type Dist = Record<HClass, number>;

/** Weighted share of each class in a range on this board (card removal applied). */
export function distribution(range: string, board: Card[]): Dist {
  const used = new Set(board);
  const d: Dist = { strong: 0, top: 0, mid: 0, draw: 0, weakdraw: 0, air: 0 };
  let total = 0;
  for (const c of rangeCombos(range)) {
    if (used.has(c.a) || used.has(c.b)) continue;
    d[classify([c.a, c.b], board)] += c.w;
    total += c.w;
  }
  for (const k of CLASSES) d[k] = total ? d[k] / total : 0;
  return d;
}

// ---------------- Texture ----------------

export interface Texture { tags: string[]; wet: boolean; paired: boolean; high: number; monotone: boolean }

export function texture(board: Card[]): Texture {
  const f = board.slice(0, 3);
  const ranks = f.map(rankOf).sort((a, b) => b - a);
  const suits = f.map(suitOf);
  const maxSuit = Math.max(...[0, 1, 2, 3].map((s) => suits.filter((x) => x === s).length));
  const paired = new Set(ranks).size < 3;
  const span = ranks[0] - ranks[2];
  const connected = !paired && (span <= 4 || (ranks[0] === 12 && ranks[1] <= 3));
  const tags: string[] = [];
  tags.push(ranks[0] >= 10 ? `${RANKS[ranks[0]]} 高牌面` : ranks[0] >= 8 ? '中等牌面' : '低牌面');
  if (paired) tags.push('对子面');
  if (maxSuit === 3) tags.push('单色（三张同花）');
  else if (maxSuit === 2) tags.push('两张同花（有同花听牌）');
  else tags.push('彩虹（三种花色）');
  if (connected) tags.push('连张（顺子可能多）');
  const wet = maxSuit >= 2 && connected || maxSuit === 3 || (connected && span <= 3);
  tags.push(wet ? '湿润' : '干燥');
  return { tags, wet, paired, high: ranks[0], monotone: maxSuit === 3 };
}

// ---------------- Advice ----------------

/** Range-equity edge (2 × equity − 1) below which neither side has a range advantage. */
export const EQ_EDGE = 0.02;

export type Plan = 'small' | 'big' | 'check';
export const PLAN_NAMES: Record<Plan, string> = {
  small: '高频小注：大部分范围下 1/3 Pot 左右',
  big: '极化大注：强牌和好听牌下 2/3 Pot 以上，其余 Check',
  check: '多 Check：只用少量强牌下注，其余过牌',
};

export interface Analysis {
  m: Matchup;
  board: Card[];
  eqPfr: number;
  pfr: Dist;
  caller: Dist;
  tex: Texture;
  pfrIP: boolean;
}

export function planFor(a: Pick<Analysis, 'eqPfr' | 'pfr' | 'caller'>): Plan {
  const eqAdv = 2 * a.eqPfr - 1;
  const nutAdv = a.pfr.strong - a.caller.strong;
  if (eqAdv < EQ_EDGE || nutAdv < -0.03) return 'check';
  if (nutAdv >= 0.04) return 'big';
  return 'small';
}

export function adviceLines(a: Analysis): string[] {
  const eqAdv = 2 * a.eqPfr - 1;
  const nutAdv = a.pfr.strong - a.caller.strong;
  const P = `${a.m.pfr.pos}（${a.m.pfr.role}）`, C = `${a.m.caller.pos}（${a.m.caller.role}）`;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const lines: string[] = [];
  lines.push(Math.abs(eqAdv) < EQ_EDGE
    ? `范围优势：差不多（${pct(a.eqPfr)} 对 ${pct(1 - a.eqPfr)}）。`
    : `范围优势在 ${eqAdv > 0 ? P : C}：整体胜率 ${pct(Math.max(a.eqPfr, 1 - a.eqPfr))} 对 ${pct(Math.min(a.eqPfr, 1 - a.eqPfr))}。`);
  lines.push(Math.abs(nutAdv) < 0.03
    ? `坚果优势：差不多（两对以上 ${pct(a.pfr.strong)} 对 ${pct(a.caller.strong)}）。`
    : `坚果优势在 ${nutAdv > 0 ? P : C}：两对以上的强牌占 ${pct(nutAdv > 0 ? a.pfr.strong : a.caller.strong)}，对方只有 ${pct(nutAdv > 0 ? a.caller.strong : a.pfr.strong)}。`);
  const plan = planFor(a);
  if (plan === 'small') lines.push('有范围优势、但强牌不比对方多太多：用小注高频下注，让对方大量弱牌和高张为难，自己的中等牌也能便宜拿到价值和保护。');
  if (plan === 'big') lines.push('强牌明显比对方多：可以下大注，让对方中等牌付出高价；大注范围要两极化（强牌 + 有潜力的听牌），中等牌 Check。');
  if (plan === 'check') lines.push(eqAdv <= -EQ_EDGE
    ? '跟注方的范围更好：这个牌面更多击中他，频繁下注会被跟注和加注。多 Check，用强牌和好听牌下注。'
    : eqAdv < EQ_EDGE
      ? '双方范围差不多：没有优势时频繁下注不划算，对方很多牌都能继续。多 Check，用强牌和好听牌下注。'
      : '对方强牌更多：下注容易被加注，应以 Check 为主，只用少量强牌下注。');
  if (!a.pfrIP) lines.push(`${a.m.pfr.pos} 翻牌后没有位置，下注频率一般比有位置时再低一些。`);
  if (a.m.kind === '3bp') lines.push('3Bet 底池的筹码底池比（SPR）小，顶对已经是不错的牌，下注更倾向于直接拿价值。');
  return lines;
}

export function analyzeBoard(m: Matchup, board: Card[], samples = 20000): Analysis {
  const calc = new EquityCalc([{ kind: 'range', text: m.pfr.range }, { kind: 'range', text: m.caller.range }], board, samples);
  const eqPfr = calc.runAll().equity[0];
  return { m, board, eqPfr, pfr: distribution(m.pfr.range, board), caller: distribution(m.caller.range, board), tex: texture(board), pfrIP: inPosition(m.pfr.pos, m.caller.pos) };
}

/** Same as analyzeBoard but with a live EquityCalc so the UI can refine the equity over several frames. */
export function startBoard(m: Matchup, board: Card[]) {
  return {
    calc: new EquityCalc([{ kind: 'range', text: m.pfr.range }, { kind: 'range', text: m.caller.range }], board, 60000),
    pfr: distribution(m.pfr.range, board),
    caller: distribution(m.caller.range, board),
    tex: texture(board),
    pfrIP: inPosition(m.pfr.pos, m.caller.pos),
  };
}
