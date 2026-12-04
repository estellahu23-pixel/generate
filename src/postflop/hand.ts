import { Card, RANKS, rankOf, suitOf } from '../engine/cards';
import { evaluate, HandCategory } from '../engine/evaluator';

/*
 * Reading your own hand on a board: what you have made, and what you are drawing to.
 * Shared by the 认牌型 / 认听牌 questions and the live hints at the table.
 */

const R = (r: number) => (RANKS[r] === 'T' ? '10' : RANKS[r]);

export const CAT_SHORT: Record<number, string> = {
  [HandCategory.HighCard]: '高牌',
  [HandCategory.OnePair]: '一对',
  [HandCategory.TwoPair]: '两对',
  [HandCategory.Trips]: '三条',
  [HandCategory.Straight]: '顺子',
  [HandCategory.Flush]: '同花',
  [HandCategory.FullHouse]: 'Full House',
  [HandCategory.Quads]: '四条',
  [HandCategory.StraightFlush]: '同花顺',
};

export interface Made {
  category: HandCategory;
  /** Short plain description, e.g. 「顶对，踢脚 K」. */
  text: string;
  /** True when the best five cards are all on the board (you play the board). */
  board: boolean;
}

/** What the hero has made with two hole cards on a 3-5 card board. */
export function madeHand(hole: Card[], board: Card[]): Made {
  const e = evaluate([...hole, ...board]);
  const cat = e.category;
  const br = board.map(rankOf).sort((a, b) => b - a);
  const hr = hole.map(rankOf).sort((a, b) => b - a);
  const playsBoard = board.length === 5 && evaluate(board).score === e.score;
  if (playsBoard) return { category: cat, text: `${CAT_SHORT[cat]}，全在公共牌上（你手里的牌没用上）`, board: true };

  if (cat === HandCategory.OnePair) {
    const boardPaired = new Set(br).size < br.length;
    if (hr[0] === hr[1]) {
      if (hr[0] > br[0]) return { category: cat, text: `超对（${R(hr[0])}${R(hr[0])} 比公共牌都大）`, board: false };
      const above = br.filter((r) => r > hr[0]).length;
      return { category: cat, text: `口袋对子 ${R(hr[0])}${R(hr[0])}，公共牌上有 ${above} 张比它大`, board: false };
    }
    if (boardPaired && !hr.some((r) => br.includes(r))) {
      return { category: cat, text: `一对在公共牌上，你只有高牌 ${R(hr[0])}`, board: false };
    }
    const p = hr.find((r) => br.includes(r))!;
    const kick = hr.find((r) => r !== p) ?? p;
    const uniq = [...new Set(br)];
    const idx = uniq.indexOf(p);
    const which = idx === 0 ? '顶对' : idx === uniq.length - 1 ? '底对' : idx === 1 ? '第二对' : '中间对';
    return { category: cat, text: `${which}（${R(p)}），踢脚 ${R(kick)}`, board: false };
  }
  if (cat === HandCategory.TwoPair) {
    const used = hr.filter((r) => br.includes(r));
    const boardPaired = new Set(br).size < br.length;
    if (used.length === 2 && hr[0] !== hr[1]) return { category: cat, text: `两对，两张手牌都配上了（${R(hr[0])} 和 ${R(hr[1])}）`, board: false };
    if (boardPaired) return { category: cat, text: '两对，但其中一对在公共牌上', board: false };
    return { category: cat, text: '两对', board: false };
  }
  if (cat === HandCategory.Trips) {
    if (hr[0] === hr[1]) return { category: cat, text: `Set（口袋 ${R(hr[0])}${R(hr[0])} 配上公共牌一张，很隐蔽）`, board: false };
    const t = hr.find((r) => br.filter((x) => x === r).length === 2);
    if (t !== undefined) return { category: cat, text: `Trips（公共牌一对 ${R(t)} 配上你一张）`, board: false };
    return { category: cat, text: '三条在公共牌上', board: false };
  }
  if (cat === HandCategory.HighCard) {
    const over = hr.filter((r) => r > br[0]).length;
    return { category: cat, text: over === 2 ? `没中，两张高牌（${R(hr[0])}、${R(hr[1])} 都比公共牌大）` : `没中，高牌 ${R(hr[0])}`, board: false };
  }
  return { category: cat, text: CAT_SHORT[cat], board: false };
}

export type DrawKind = 'flush' | 'oesd' | 'gutshot' | 'flush+oesd' | 'flush+gutshot' | 'none';

export const DRAW_NAMES: Record<DrawKind, string> = {
  flush: '同花听牌',
  oesd: '两头顺（或双卡顺）',
  gutshot: '卡顺听牌',
  'flush+oesd': '同花 + 两头顺',
  'flush+gutshot': '同花 + 卡顺',
  none: '没有听牌',
};
/** Standard out counts for each draw. */
export const DRAW_OUTS: Record<DrawKind, number> = { flush: 9, oesd: 8, gutshot: 4, 'flush+oesd': 15, 'flush+gutshot': 12, none: 0 };

export interface Draws {
  kind: DrawKind;
  /** Cards that complete a straight or flush that uses a hole card. */
  outs: Card[];
  flushOuts: Card[];
  straightOuts: Card[];
  /** Ranks that complete the straight. Two ranks is an open-ended or a double gutshot. */
  straightRanks: number[];
  /** Two-way open-ended (as opposed to a double gutshot) when straightRanks has two entries. */
  openEnded: boolean;
}

/**
 * Straight and flush draws on the flop or turn. Only draws that use a hole card count, and
 * nothing counts once the hero already has a straight or better.
 */
export function drawsOf(hole: Card[], board: Card[]): Draws {
  const none: Draws = { kind: 'none', outs: [], flushOuts: [], straightOuts: [], straightRanks: [], openEnded: false };
  if (board.length < 3 || board.length > 4) return none;
  const all = [...hole, ...board];
  const now = evaluate(all);
  if (now.category >= HandCategory.Straight) return none;
  const used = new Set(all);
  const flushOuts: Card[] = [], straightOuts: Card[] = [];
  for (let c = 0; c < 52; c++) {
    if (used.has(c)) continue;
    const e = evaluate([...all, c]);
    // The board plus this card alone must not make the same hand (that would be everyone's straight).
    const boardOnly = board.length + 1 >= 5 ? evaluate([...board, c]).score : -1;
    if (boardOnly === e.score) continue;
    if (e.category === HandCategory.Flush || e.category === HandCategory.StraightFlush) {
      // A flush that uses a hole card of that suit.
      if (hole.some((h) => suitOf(h) === suitOf(c))) flushOuts.push(c);
      if (e.category === HandCategory.StraightFlush) straightOuts.push(c);
    } else if (e.category === HandCategory.Straight) straightOuts.push(c);
  }
  // A straight out of the flush suit is in both lists; outs are the union.
  const outs = [...new Set([...flushOuts, ...straightOuts])].sort((a, b) => a - b);
  const straightRanks = [...new Set(straightOuts.map(rankOf))].sort((a, b) => a - b);
  const flush = flushOuts.length >= 8;
  const st = straightRanks.length >= 2 ? 'oesd' : straightRanks.length === 1 ? 'gutshot' : null;
  const kind: DrawKind = flush ? (st ? `flush+${st}` as DrawKind : 'flush') : st ?? 'none';
  // Open-ended: the two completing ranks sit at both ends of four in a row.
  const openEnded = straightRanks.length === 2 && isOpenEnded(all, straightRanks);
  return { kind, outs, flushOuts, straightOuts, straightRanks, openEnded };
}

function isOpenEnded(cards: Card[], ranks: number[]): boolean {
  const have = new Set(cards.map(rankOf));
  if (have.has(12)) have.add(-1); // the ace also plays low
  const [a, b] = ranks;
  for (let lo = a + 1, k = 0; k < 4; k++) if (!have.has(lo + k)) return false;
  return b === a + 5;
}

/** Plain-language description of the draw, e.g. 「两头顺听牌：8 张 Outs（任意 9 或 4）」. */
export function drawText(d: Draws): string {
  if (d.kind === 'none') return '没有顺子或同花听牌';
  const parts: string[] = [];
  if (d.flushOuts.length) parts.push(`同花还差一张（${d.flushOuts.length} 张）`);
  if (d.straightRanks.length) {
    const ranks = d.straightRanks.map((r) => R(r)).join(' 或 ');
    const name = d.straightRanks.length >= 2 ? (d.openEnded ? '两头顺' : '双卡顺') : '卡顺';
    parts.push(`${name}，等任意一张 ${ranks}`);
  }
  return `${parts.join('；')}。一共 ${d.outs.length} 张 Outs`;
}

/** 2/4 rule estimate in percent for a draw with this many outs. */
export const rule24 = (outs: number, cardsToCome: 1 | 2) => Math.min(100, outs * (cardsToCome === 2 ? 4 : 2));
