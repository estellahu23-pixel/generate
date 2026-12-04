import { rangeCombos } from '../engine/calc';
import { Card, freshDeck, handLabel, rankOf, RANKS, shuffle, SUIT_SYMBOLS, suitOf } from '../engine/cards';
import { evaluate } from '../engine/evaluator';
import { analyzeBoard, classify, inPosition, CLASS_NAMES, HClass, MATCHUPS, Matchup, Plan, planFor } from './board';
import type { PQuestion } from './drills';
import { BET_W } from './flop';

/*
 * The turn, after the preflop raiser c-bet the flop and got called (single-raised pots).
 *
 * Both ranges are narrowed by the flop action: the raiser's range is what he bets on that flop,
 * the caller's is what calls the bet. A turn card is good for the raiser when it raises his range's
 * equity against the caller's (overcards he holds more of), bad when it lowers it (cards that
 * complete the caller's draws or pair his low cards). Decisions combine that shift with the hand's
 * own equity. Standard heuristics, not a solver.
 */

type Rng = () => number;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const pick = <T,>(a: T[], rng: Rng): T => a[Math.floor(rng() * a.length)];
export const cardText = (c: Card) => `${RANKS[rankOf(c)] === 'T' ? '10' : RANKS[rankOf(c)]}${SUIT_SYMBOLS[suitOf(c)]}`;

interface W { a: Card; b: Card; w: number }

/** How much of the caller's range calls a flop c-bet, by class and bet size. */
const CALL_W: Record<'small' | 'big', Record<HClass, number>> = {
  small: { strong: 1, top: 1, mid: 0.85, draw: 1, weakdraw: 0.55, air: 0.2 },
  big: { strong: 1, top: 1, mid: 0.6, draw: 1, weakdraw: 0.3, air: 0.08 },
};

/** Weighted combos of a range after the flop action, minus dead cards. */
function narrowed(text: string, flop: Card[], dead: Card[], weight: (c: HClass) => number): W[] {
  const d = new Set(dead);
  return rangeCombos(text)
    .filter((c) => !d.has(c.a) && !d.has(c.b))
    .map((c) => ({ a: c.a, b: c.b, w: c.w * weight(classify([c.a, c.b], flop)) }))
    .filter((c) => c.w > 0);
}

/** Sampler over weighted combos (cumulative weights, binary search). */
function sampler(cs: W[]) {
  const cum: number[] = [];
  let t = 0;
  for (const c of cs) { t += c.w; cum.push(t); }
  return (rng: Rng): W => {
    const r = rng() * t;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
    return cs[lo];
  };
}

/** Equity of range A against range B on `board`, running the remaining cards out. */
function rangeEquity(A: W[], B: W[], board: Card[], rng: Rng, samples = 2500): number {
  const sa = sampler(A), sb = sampler(B);
  const base = freshDeck().filter((c) => !board.includes(c));
  let win = 0, n = 0;
  for (let i = 0; i < samples * 3 && n < samples; i++) {
    const a = sa(rng), b = sb(rng);
    if (a.a === b.a || a.a === b.b || a.b === b.a || a.b === b.b) continue;
    const full = [...board];
    while (full.length < 5) {
      const c = base[Math.floor(rng() * base.length)];
      if (c !== a.a && c !== a.b && c !== b.a && c !== b.b && !full.includes(c)) full.push(c);
    }
    const x = evaluate([a.a, a.b, ...full]).score, y = evaluate([b.a, b.b, ...full]).score;
    win += x > y ? 1 : x === y ? 0.5 : 0;
    n++;
  }
  return n ? win / n : 0.5;
}

const handEquity = (hero: Card[], B: W[], board: Card[], rng: Rng, samples = 2500) =>
  rangeEquity([{ a: hero[0], b: hero[1], w: 1 }], B.filter((c) => !hero.includes(c.a) && !hero.includes(c.b)), board, rng, samples);

/** Plain-language tags for what a turn card does to the board. */
export function turnTags(flop: Card[], turn: Card): string[] {
  const tags: string[] = [];
  const fr = flop.map(rankOf), tr = rankOf(turn);
  if (fr.includes(tr)) tags.push('公共牌成对');
  else if (tr > Math.max(...fr)) tags.push(tr >= 10 ? '高张，加注的人这类牌更多' : '比 Flop 都大的牌');
  else if (tr < Math.min(...fr)) tags.push('小牌');
  const suit = flop.filter((c) => suitOf(c) === suitOf(turn)).length;
  if (suit === 2) tags.push('同花听牌成了');
  else if (suit === 1 && new Set(flop.map(suitOf)).size < 3) tags.push('带来新的同花听牌');
  let mask = 0;
  for (const c of [...flop, turn]) mask |= 1 << rankOf(c);
  const ext = (mask << 1) | ((mask >> 12) & 1);
  let fourIn5 = false;
  for (let lo = 0; lo <= 9; lo++) {
    let n = 0;
    for (let i = 0; i < 5; i++) if ((ext >> (lo + i)) & 1) n++;
    if (n >= 4) fourIn5 = true;
  }
  if (fourIn5) tags.push('顺子听牌连上了');
  if (!tags.length) tags.push('空白牌，没什么变化');
  return tags;
}

interface Spot {
  m: Matchup; flop: Card[]; plan: Plan; size: 'small' | 'big'; bet1: number; pot: number;
  pfrW: (c: HClass) => number; callW: (c: HClass) => number;
}

/** A single-raised pot where the raiser c-bets the flop and gets called. */
function flopSpot(rng: Rng): Spot {
  const pool = MATCHUPS.filter((m) => m.kind === 'srp');
  for (;;) {
    const m = pick(pool, rng);
    const flop = shuffle(freshDeck(), rng).slice(0, 3);
    const plan = planFor(analyzeBoard(m, flop, 2000));
    if (plan === 'check') continue; // the raiser mostly checks these flops
    const size = plan === 'small' ? 'small' : 'big';
    const bet1 = +(5.5 * (size === 'small' ? 1 / 3 : 0.75)).toFixed(1);
    return {
      m, flop, plan, size, bet1, pot: +(5.5 + 2 * bet1).toFixed(1),
      pfrW: (c) => BET_W[plan][c], callW: (c) => CALL_W[size][c],
    };
  }
}

const lineText = (s: Spot) => `${s.m.title}。Flop ${s.m.pfr.pos} C-bet ${s.bet1}BB（${s.size === 'small' ? '1/3' : '3/4'} 池），${s.m.caller.pos} 跟注。`;

// ---------------- Which turn card is best for the raiser ----------------

export function turnCardQuestion(rng: Rng): PQuestion {
  for (;;) {
    const s = flopSpot(rng);
    const P = narrowed(s.m.pfr.range, s.flop, s.flop, s.pfrW);
    const C = narrowed(s.m.caller.range, s.flop, s.flop, s.callW);
    const ranks = new Set<number>();
    const cards: Card[] = [];
    for (const c of shuffle(freshDeck().filter((x) => !s.flop.includes(x)), rng)) {
      if (ranks.has(rankOf(c))) continue;
      ranks.add(rankOf(c));
      cards.push(c);
      if (cards.length === 4) break;
    }
    const eqs = cards.map((t) => rangeEquity(P, C, [...s.flop, t], rng, 1800));
    const order = eqs.map((_, i) => i).sort((a, b) => eqs[b] - eqs[a]);
    if (eqs[order[0]] - eqs[order[1]] < 0.03) continue;
    const opts = cards.map(cardText);
    const lines = order.map((i) => `${opts[i]} ${pct(eqs[i])}（${turnTags(s.flop, cards[i]).join('、')}）`);
    return {
      type: 'turncard',
      prompt: `${lineText(s)}下面哪张转牌对 ${s.m.pfr.pos}（翻前加注的人）最有利、最适合继续下注？`,
      board: s.flop,
      pot: s.pot,
      options: opts,
      answer: order[0],
      formula: `转牌后 ${s.m.pfr.pos} 的范围胜率：${lines.join('；')}`,
      explain: `${s.m.caller.pos} 跟注 C-bet 后，他手里多是对子和听牌，翻前加注的人则有更多高张和大对子。` +
        `高张通常帮加注的人；完成同花、顺子，或者是和跟注方小牌相连的牌，通常帮跟注的人。最好的第二枪牌是 ${opts[order[0]]}。`,
    };
  }
}

// ---------------- Barrel or not (as the raiser) ----------------

const BARREL_OPTS = ['Check', '下注 1/2 池', '下注 3/4 池'];

export function barrelQuestion(rng: Rng): PQuestion {
  const s = flopSpot(rng);
  const P = narrowed(s.m.pfr.range, s.flop, s.flop, s.pfrW);
  const heroC = sampler(P)(rng);
  const hero = [heroC.a, heroC.b];
  const turn = shuffle(freshDeck().filter((c) => !s.flop.includes(c) && !hero.includes(c)), rng)[0];
  const board = [...s.flop, turn];
  const C = narrowed(s.m.caller.range, s.flop, [...board, ...hero], s.callW);
  const eqFlop = rangeEquity(P, narrowed(s.m.caller.range, s.flop, s.flop, s.callW), s.flop, rng, 1500);
  const eqTurn = rangeEquity(P, narrowed(s.m.caller.range, s.flop, board, s.callW), board, rng, 1500);
  const shift = eqTurn - eqFlop;
  const good = shift >= 0.02, bad = shift <= -0.02;
  const eq = handEquity(hero, C, board, rng);
  const cls = classify(hero, board);
  let answer: number, accept: number[], why: string;
  if ((cls === 'strong' || cls === 'top') && eq >= 0.7) {
    answer = 2; accept = eq >= 0.85 ? [1, 2] : [2];
    why = `你对他的跟注范围有 ${pct(eq)} 胜率，继续下大注拿价值，同时让听牌付出代价。`;
  } else if (cls === 'top' || ((cls === 'strong' || cls === 'mid') && eq >= 0.55)) {
    answer = 1; accept = [0, 1];
    why = `${pct(eq)} 胜率，领先但不算大：下中等注拿薄价值和保护可以，Check 控制底池也可以。`;
  } else if (cls === 'draw') {
    answer = bad ? 0 : 1; accept = bad ? [0, 1] : [1, 2];
    why = bad ? '这张牌对他更有利，听牌可以 Check 免费看河牌。' : '强听牌继续下注是很好的半诈唬：他弃牌你直接赢，被跟注还有 Outs。';
  } else if (cls === 'mid') {
    answer = 0; accept = [0];
    why = '中等牌有摊牌价值但经不起加注：Check 控制底池，让他的空气去诈唬。';
  } else if (good) {
    answer = 1; accept = [1, 2];
    why = '你的牌摊牌赢不了，但这张转牌对你的范围有利，他很多中等牌会害怕：继续下注诈唬。';
  } else {
    answer = 0; accept = [0];
    why = `${CLASS_NAMES[cls]}、转牌也没帮你：他跟了 Flop，范围里多是对子和听牌，不会轻易弃，放弃这手。`;
  }
  const tags = turnTags(s.flop, turn);
  return {
    type: 'barrel',
    prompt: `${lineText(s)}转牌 ${cardText(turn)}（${tags.join('、')}）。${inPosition(s.m.pfr.pos, s.m.caller.pos) ? `${s.m.caller.pos} Check 给你` : '你先行动（没有位置）'}。你拿 ${handLabel(hero[0], hero[1])}，${CLASS_NAMES[cls]}。怎么打？`,
    hero,
    board,
    pot: s.pot,
    options: BARREL_OPTS,
    answer,
    accept,
    formula: `你的范围胜率：Flop ${pct(eqFlop)} → 转牌 ${pct(eqTurn)}（${good ? '这张牌帮你' : bad ? '这张牌帮他' : '变化不大'}）· 你这手对他跟注范围的胜率 ${pct(eq)}`,
    explain: why,
  };
}

// ---------------- Facing the barrel (as the caller) ----------------

const VS_OPTS = ['Fold', 'Call', 'Raise'];
const REALIZE_RIVER: Record<HClass, number> = { strong: 1, top: 0.96, mid: 0.9, draw: 1, weakdraw: 0.85, air: 0.75 };

export function vsBarrelQuestion(rng: Rng): PQuestion {
  const s = flopSpot(rng);
  const C = narrowed(s.m.caller.range, s.flop, s.flop, s.callW);
  const heroC = sampler(C)(rng);
  const hero = [heroC.a, heroC.b];
  const turn = shuffle(freshDeck().filter((c) => !s.flop.includes(c) && !hero.includes(c)), rng)[0];
  const board = [...s.flop, turn];
  const P0 = narrowed(s.m.pfr.range, s.flop, s.flop, s.pfrW);
  const eqFlop = rangeEquity(P0, C, s.flop, rng, 1500);
  const eqTurn = rangeEquity(narrowed(s.m.pfr.range, s.flop, board, s.pfrW), narrowed(s.m.caller.range, s.flop, board, s.callW), board, rng, 1500);
  const good = eqTurn - eqFlop >= 0.02;
  // Who keeps betting the turn, by class on the turn.
  const barrel: Record<HClass, number> = { strong: 1, top: 0.85, mid: 0.25, draw: 0.8, weakdraw: good ? 0.45 : 0.25, air: good ? 0.35 : 0.15 };
  const dead = new Set([...board, ...hero]);
  const B = P0
    .filter((c) => !dead.has(c.a) && !dead.has(c.b))
    .map((c) => ({ ...c, w: c.w * barrel[classify([c.a, c.b], board)] }))
    .filter((c) => c.w > 0);
  const frac = rng() < 0.5 ? 0.5 : 0.75;
  const bet = +(s.pot * frac).toFixed(1);
  const need = bet / (s.pot + 2 * bet);
  const eq = handEquity(hero, B, board, rng);
  const cls = classify(hero, board);
  const heroIP = !inPosition(s.m.pfr.pos, s.m.caller.pos);
  const eff = eq * REALIZE_RIVER[cls] * (heroIP || cls === 'strong' ? 1 : 0.95);
  let answer: number, accept: number[], why: string;
  if (cls === 'strong' && eq >= 0.65) {
    answer = 2; accept = [1, 2];
    why = '你的牌很强，加注拿价值；跟注让他河牌继续诈唬也可以。';
  } else if (Math.abs(eff - need) < 0.03) {
    answer = eff >= need ? 1 : 0; accept = [0, 1];
    why = '胜率刚好在赔率附近，跟和弃差不多。';
  } else if (eff >= need) {
    answer = 1; accept = [1];
    why = cls === 'draw' ? '听牌的胜率够赔率，跟注看河牌。' : `胜率够，跟注。他第二枪的范围里还有不少诈唬和听牌（${good ? '这张牌对他有利，诈唬会多一些' : '这张牌对他不太有利，诈唬会少一些'}）。`;
  } else {
    answer = 0; accept = [0];
    why = '他连续两条街下注，范围变强了；你的胜率不够赔率，弃牌。';
  }
  return {
    type: 'vsbarrel',
    prompt: `${lineText(s)}转牌 ${cardText(turn)}（${turnTags(s.flop, turn).join('、')}）。${heroIP ? '' : '你 Check，'}${s.m.pfr.pos} 再下注 ${bet}BB（${frac === 0.5 ? '1/2' : '3/4'} 池）。你拿 ${handLabel(hero[0], hero[1])}，${CLASS_NAMES[cls]}。怎么办？`,
    hero,
    board,
    pot: s.pot,
    bet,
    options: VS_OPTS,
    answer,
    accept,
    formula: `跟注需要胜率 = ${bet} ÷ (${s.pot} + ${bet} × 2) = ${pct(need)}；你对他第二枪范围的胜率 ${pct(eq)}${eff < eq - 0.005 ? `，按河牌还要打一条街折算约 ${pct(eff)}` : ''}`,
    explain: why,
  };
}
