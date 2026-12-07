import { positionQuestion } from '../position/quiz';
import { oppReadQuestion } from '../opponents/types';
import { drawQuestion, handNameQuestion } from './reading';
import { readRangeQuestion } from './readq';
import type { Step } from './readrange';
import type { TableSize } from '../position/seats';
import { Card, freshDeck, rankOf, RANKS, shuffle, suitOf } from '../engine/cards';
import { CATEGORY_NAMES, evaluate, HandCategory } from '../engine/evaluator';
import { equityQuestion, exploitQuestion } from './exploit';
import { cbetQuestion, vsCbetQuestion } from './flop';
import { barrelQuestion, turnCardQuestion, vsBarrelQuestion } from './turn';
import { RIVER_POT, riverQuestion, SIZES as RIVER_SIZES, VILLAINS } from './river';
import { adviceLines, analyzeBoard, EQ_EDGE, MATCHUPS, Plan, PLAN_NAMES, planFor } from './board';

/*
 * Postflop fundamentals: multiple-choice questions with exact answers.
 * Card questions are worked out with the hand evaluator; maths questions from the formulas.
 */

export type PType = 'showdown' | 'nuts' | 'outs' | 'rule24' | 'potodds' | 'mdf' | 'bluff' | 'callfold' | 'board' | 'riversize' | 'equity' | 'cbet' | 'vscbet' | 'exploit' | 'turncard' | 'barrel' | 'vsbarrel' | 'position' | 'handname' | 'draw' | 'oppread' | 'readrange';

export const PTYPES: { type: PType; name: string; group: string; desc: string }[] = [
  { type: 'position', name: '位置', group: '基础', desc: '谁先说话、谁有位置、下一手坐哪' },
  { type: 'handname', name: '认牌型', group: '读牌', desc: '你手里两张加公共牌，最好的五张是什么' },
  { type: 'showdown', name: '谁赢', group: '读牌', desc: '比较两手牌在 River 的大小，注意踢脚和公共牌' },
  { type: 'nuts', name: '找 Nuts', group: '读牌', desc: '这个牌面上可能的最大牌型' },
  { type: 'draw', name: '认听牌', group: '读牌', desc: '你在听同花还是顺子，有几张 Outs' },
  { type: 'outs', name: '数 Outs', group: '读牌', desc: '下一张牌有几张能让你反超' },
  { type: 'equity', name: '胜率直觉', group: '算数', desc: '常见翻前对抗的胜率，比如对子对两张高牌' },
  { type: 'rule24', name: '2/4 法则', group: '算数', desc: '用 Outs 估算胜率' },
  { type: 'potodds', name: 'Pot Odds', group: '算数', desc: '跟注需要多少胜率' },
  { type: 'mdf', name: 'MDF', group: '算数', desc: '面对下注至少要防守多少' },
  { type: 'bluff', name: '诈唬比例', group: '算数', desc: 'River 下注里诈唬能占多少' },
  { type: 'callfold', name: '跟还是弃', group: '实战', desc: '听牌面对下注，用胜率对比赔率' },
  { type: 'board', name: '牌面优势', group: '实战', desc: '谁有范围优势、坚果优势，C-bet 怎么打' },
  { type: 'cbet', name: '翻牌 C-bet', group: '实战', desc: '你是翻前加注的人：Check、下小注还是大注' },
  { type: 'vscbet', name: '面对 C-bet', group: '实战', desc: '你是跟注的人：对手下注后弃、跟还是加' },
  { type: 'turncard', name: '转牌好坏', group: '实战', desc: '哪张转牌对翻前加注的人最有利' },
  { type: 'barrel', name: '转牌第二枪', group: '实战', desc: '翻牌下注被跟后，转牌继续下注还是放弃' },
  { type: 'vsbarrel', name: '面对第二枪', group: '实战', desc: '对手转牌又下注，弃、跟还是加' },
  { type: 'riversize', name: '河牌下注尺寸', group: '实战', desc: '面对不同对手，River 该 Check 还是下多大' },
  { type: 'readrange', name: '读范围', group: '实战', desc: '对手这样一路打下来，他手里大概是什么牌' },
  { type: 'oppread', name: '认对手', group: '实战', desc: '从数据和表现判断对手是哪一类' },
  { type: 'exploit', name: '对手调整', group: '实战', desc: '跟注站、紧的人、疯狂玩家各自怎么打' },
];

export interface Outcard { card: Card; makes: string }
export interface Shown { who: string; hole: Card[]; best: Card[]; name: string }

export interface PQuestion {
  type: PType;
  /** A table diagram to show (position questions). */
  seats?: { n: TableSize; names: boolean; you?: string; active?: string[] };
  prompt: string;
  hero?: Card[];
  villain?: Card[];
  board?: Card[];
  /** Pot and bet in BB, when the question has them. */
  pot?: number;
  bet?: number;
  options: string[];
  answer: number;
  /** Other options that are nearly as good and count as correct. */
  accept?: number[];
  explain: string;
  formula?: string;
  outs?: Outcard[];
  ties?: Card[];
  shown?: Shown[];
  /** How the opponent's range narrowed, one entry per action (读范围). */
  steps?: Step[];
}

type Rng = () => number;
const pick = <T,>(a: T[], rng: Rng): T => a[Math.floor(rng() * a.length)];
const pct = (x: number) => `${Math.round(x * 100)}%`;
const bb = (x: number) => `${+x.toFixed(1)}BB`;

export const CAT_CN: Record<number, string> = {
  [HandCategory.HighCard]: 'High Card（高牌）',
  [HandCategory.OnePair]: 'One Pair（一对）',
  [HandCategory.TwoPair]: 'Two Pair（两对）',
  [HandCategory.Trips]: 'Three of a Kind（三条）',
  [HandCategory.Straight]: 'Straight（顺子）',
  [HandCategory.Flush]: 'Flush（同花）',
  [HandCategory.FullHouse]: 'Full House（葫芦）',
  [HandCategory.Quads]: 'Four of a Kind（四条）',
  [HandCategory.StraightFlush]: 'Straight Flush（同花顺）',
};

/** Shuffle options and return them with the new index of the correct one. */
function choices(correct: string, wrong: string[], rng: Rng): { options: string[]; answer: number } {
  const all = [correct, ...wrong.filter((w, i, a) => w !== correct && a.indexOf(w) === i)].slice(0, 4);
  const options = shuffle(all, rng);
  return { options, answer: options.indexOf(correct) };
}

/** Percentage options: the right one plus distractors at least 3 points away from it and each other, sorted. */
function pctChoices(correct: number, cands: number[], rng: Rng): { options: string[]; answer: number } {
  const c = Math.round(correct * 100);
  const picked: number[] = [c];
  for (const x of cands.map((v) => Math.round(v * 100))) {
    if (picked.length >= 4) break;
    if (x > 0 && x < 100 && picked.every((p) => Math.abs(p - x) >= 3)) picked.push(x);
  }
  let k = 1;
  while (picked.length < 4) {
    const x = c + (rng() < 0.5 ? -1 : 1) * (5 + 4 * k++);
    if (x > 0 && x < 100 && picked.every((p) => Math.abs(p - x) >= 3)) picked.push(x);
  }
  picked.sort((a, b) => a - b);
  return { options: picked.map((x) => `${x}%`), answer: picked.indexOf(c) };
}

// ---------------- Card questions ----------------

function showdown(rng: Rng): PQuestion {
  // Prefer close spots: same category, or both using the board. Those are the ones people misread.
  let best: { h: Card[]; v: Card[]; b: Card[] } | null = null;
  for (let t = 0; t < 200; t++) {
    const d = shuffle(freshDeck(), rng);
    const h = d.slice(0, 2), v = d.slice(2, 4), b = d.slice(4, 9);
    const eh = evaluate([...h, ...b]), ev = evaluate([...v, ...b]);
    best = { h, v, b };
    if (eh.category === ev.category && eh.category >= HandCategory.OnePair && rng() < 0.9) break;
    if (eh.score === ev.score && rng() < 0.5) break;
  }
  const { h, v, b } = best!;
  const eh = evaluate([...h, ...b]), ev = evaluate([...v, ...b]);
  const res = eh.score > ev.score ? '你赢' : eh.score < ev.score ? '对手赢' : '平分';
  let why: string;
  if (eh.score === ev.score) why = `两人最好的五张牌一样大（${eh.name}），平分底池。手里多出来的牌不算。`;
  else if (eh.category !== ev.category) {
    const [w, l] = eh.score > ev.score ? [eh, ev] : [ev, eh];
    why = `${CAT_CN[w.category]} 大于 ${CAT_CN[l.category]}。`;
  } else {
    // The score packs the five deciding ranks (most important first) in its last five hex digits.
    const rk = (sc: number) => [4, 3, 2, 1, 0].map((i) => Math.floor(sc / 16 ** i) % 16);
    const a = rk(eh.score), b2 = rk(ev.score);
    const k = a.findIndex((x, i) => x !== b2[i]);
    const r = (x: number) => (RANKS[x] === 'T' ? '10' : RANKS[x]);
    const lead = k === 0 ? '先比牌型的主体（对子、三条的大小，或顺子、同花的最大张）' : `前 ${k} 项一样（按「对子/三条 → 第二对 → 踢脚」的顺序比），比到第 ${k + 1} 项`;
    why = `都是 ${CAT_CN[eh.category]}。${lead}：你是 ${r(a[k])}，对手是 ${r(b2[k])}，${a[k] > b2[k] ? '你' : '对手'}赢。只比最好的五张，第六、七张不算。`;
  }
  return {
    type: 'showdown',
    prompt: 'River 摊牌，谁赢？',
    hero: h, villain: v, board: b,
    ...fixOrder(res),
    explain: why,
    shown: [
      { who: '你', hole: h, best: eh.best, name: eh.name },
      { who: '对手', hole: v, best: ev.best, name: ev.name },
    ],
  };
}
function fixOrder(res: string) {
  const options = ['你赢', '对手赢', '平分'];
  return { options, answer: options.indexOf(res) };
}

/** Best possible hand on a board, and the hole-card ranks that make it. */
export function nutsOf(board: Card[]): { category: HandCategory; score: number; examples: [Card, Card][] } {
  const used = new Set(board);
  const free: Card[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) free.push(c);
  let top = -1, cat = HandCategory.HighCard;
  let ex: [Card, Card][] = [];
  for (let i = 0; i < free.length; i++) {
    for (let j = i + 1; j < free.length; j++) {
      const e = evaluate([free[i], free[j], ...board]);
      if (e.score > top) { top = e.score; cat = e.category; ex = [[free[i], free[j]]]; }
      else if (e.score === top) ex.push([free[i], free[j]]);
    }
  }
  return { category: cat, score: top, examples: ex };
}

function nuts(rng: Rng): PQuestion {
  const n = pick([3, 4, 5, 5], rng);
  const board = shuffle(freshDeck(), rng).slice(0, n);
  const nu = nutsOf(board);
  const near = [nu.category + 1, nu.category - 1, nu.category - 2, nu.category + 2, nu.category - 3]
    .filter((c) => c >= HandCategory.Trips && c <= HandCategory.StraightFlush && c !== nu.category);
  const street = n === 3 ? 'Flop' : n === 4 ? 'Turn' : 'River';
  const ex = nu.examples.slice(0, 3);
  return {
    type: 'nuts',
    prompt: `${street} 牌面如下。现在可能的最大牌（Nuts）是什么牌型？`,
    board,
    ...choices(CAT_CN[nu.category], near.map((c) => CAT_CN[c]), rng),
    explain: `最大牌是 ${CAT_CN[nu.category]}，比如手里拿 ${ex.map(([a, b]) => cardsText([a, b])).join('、')}${nu.examples.length > 3 ? ` 等（共 ${nu.examples.length} 种组合）` : ''}。`
      + nutsTip(board, nu.category),
  };
}
function nutsTip(board: Card[], cat: HandCategory): string {
  const ranks = board.map(rankOf);
  const paired = new Set(ranks).size < ranks.length;
  const suits = [0, 1, 2, 3].map((s) => board.filter((c) => suitOf(c) === s).length);
  const tips: string[] = [];
  if (paired) tips.push('牌面有对子，就可能有 Full House 或四条');
  if (Math.max(...suits) >= 3) tips.push('同一花色有 3 张以上，就可能有同花');
  if (!paired && Math.max(...suits) < 3 && cat <= HandCategory.Straight) tips.push('没有对子、也没有 3 张同花时，最大的一般是顺子或三条');
  return tips.length ? `看牌面的顺序：${tips.join('；')}。` : '';
}

const cardText = (c: Card) => `${RANKS[rankOf(c)]}${['♠', '♥', '♦', '♣'][suitOf(c)]}`;
export const cardsText = (cs: Card[]) => cs.map(cardText).join('');

/** Next-card outs for the hero against a known villain hand. */
export function countOuts(hero: Card[], villain: Card[], board: Card[]): { outs: Outcard[]; ties: Card[] } {
  const used = new Set([...hero, ...villain, ...board]);
  const outs: Outcard[] = [], ties: Card[] = [];
  for (let c = 0; c < 52; c++) {
    if (used.has(c)) continue;
    const eh = evaluate([...hero, ...board, c]), ev = evaluate([...villain, ...board, c]);
    if (eh.score > ev.score) outs.push({ card: c, makes: CATEGORY_NAMES[eh.category] });
    else if (eh.score === ev.score) ties.push(c);
  }
  return { outs, ties };
}

function outsQ(rng: Rng): PQuestion {
  for (let t = 0; ; t++) {
    const d = shuffle(freshDeck(), rng);
    const n = rng() < 0.6 ? 3 : 4;
    const h = d.slice(0, 2), v = d.slice(2, 4), b = d.slice(4, 4 + n);
    const eh = evaluate([...h, ...b]), ev = evaluate([...v, ...b]);
    if (eh.score >= ev.score) continue;
    const { outs, ties } = countOuts(h, v, b);
    // Interesting range: real draws, not a single runner-runner card or a lost cause.
    if (outs.length < 4 || outs.length > 18) { if (t < 500) continue; }
    const N = outs.length;
    const wrong = [N - 2, N + 2, N - 3, N + 3, N - 1, N + 1, N + 4].filter((x) => x >= 0);
    const groups = new Map<string, number>();
    for (const o of outs) groups.set(o.makes, (groups.get(o.makes) ?? 0) + 1);
    const opts = [N, ...shuffle(wrong, rng).slice(0, 3)].sort((a, b) => a - b);
    return {
      type: 'outs',
      prompt: `对手亮出了牌，你现在落后。下一张牌（${n === 3 ? 'Turn' : 'River'}）有几张能让你反超？`,
      hero: h, villain: v, board: b,
      options: opts.map(String), answer: opts.indexOf(N),
      explain: `${N} 张：${[...groups.entries()].map(([k, x]) => `${x} 张成 ${k}`).join('，')}。`
        + (ties.length ? `另外 ${ties.length} 张会平分，不算 Outs。` : '')
        + '数 Outs 时要去掉「对你有帮助但同时让对手更大」的牌，比如对手同花更大时你的顺子牌。',
      outs, ties,
    };
  }
}

// ---------------- Maths questions ----------------

const DRAWS: { name: string; outs: number }[] = [
  { name: '同花听牌', outs: 9 },
  { name: '两头顺子听牌（OESD）', outs: 8 },
  { name: '卡顺听牌（Gutshot）', outs: 4 },
  { name: '同花 + 两头顺听牌', outs: 15 },
  { name: '同花 + 卡顺听牌', outs: 12 },
  { name: '两张高牌（想中一对）', outs: 6 },
  { name: 'Set（暗三条），想成 Full House 或四条', outs: 7 },
  { name: '两对，想成 Full House', outs: 4 },
  { name: '一对，想成两对或三条', outs: 5 },
  { name: '同花听牌 + 两张高牌', outs: 15 },
];

export const exactEquity = (outs: number, cardsToCome: 1 | 2) =>
  cardsToCome === 1 ? outs / 46 : 1 - ((47 - outs) * (46 - outs)) / (47 * 46);

function rule24(rng: Rng): PQuestion {
  const d = pick(DRAWS, rng);
  const flop = rng() < 0.55;
  const rule = Math.min(d.outs * (flop ? 4 : 2), 100) / 100;
  const exact = exactEquity(d.outs, flop ? 2 : 1);
  const o = pctChoices(rule, [d.outs * (flop ? 2 : 4) / 100, d.outs * 3 / 100, d.outs / 100, rule + 0.1], rng);
  return {
    type: 'rule24',
    prompt: flop
      ? `Flop 上你有${d.name}（${d.outs} 个 Outs），对手已经 All-in，你看完 Turn 和 River 两张牌。按 2/4 法则，你的胜率大约是？`
      : `Turn 上你有${d.name}（${d.outs} 个 Outs），只剩 River 一张牌。按 2/4 法则，你的胜率大约是？`,
    ...o,
    formula: flop ? `Outs × 4 = ${d.outs} × 4` : `Outs × 2 = ${d.outs} × 2`,
    explain: `${flop ? '还有两张牌要发，用 Outs × 4' : '只剩一张牌，用 Outs × 2'}，约 ${pct(rule)}。准确值是 ${(exact * 100).toFixed(1)}%。`
      + (flop && d.outs > 8 ? ' Outs 超过 8 个时 ×4 会高估，可以用 Outs × 4 − (Outs − 8) 修正。' : '')
      + (flop ? ' 注意：×4 只适用于确定能看到两张牌（比如已经 All-in）；对手 Turn 还会下注时，只能先按一张牌（×2）算。' : ''),
  };
}

const SIZES: [number, string][] = [[0.25, '1/4 Pot'], [0.33, '1/3 Pot'], [0.5, '1/2 Pot'], [0.66, '2/3 Pot'], [0.75, '3/4 Pot'], [1, 'Pot'], [1.5, '1.5 倍 Pot'], [2, '2 倍 Pot']];

function potAndBet(rng: Rng) {
  const pot = pick([6, 8, 10, 12, 15, 18, 20, 24, 30, 40], rng);
  const [f, label] = pick(SIZES, rng);
  const bet = Math.round(pot * f * 2) / 2;
  return { pot, bet, label };
}

function potodds(rng: Rng): PQuestion {
  const { pot, bet, label } = potAndBet(rng);
  const need = bet / (pot + 2 * bet);
  return {
    type: 'potodds',
    prompt: `底池 ${bb(pot)}，对手下注 ${bb(bet)}（${label}）。你跟注至少需要多少胜率才不亏？`,
    pot, bet,
    ...pctChoices(need, [bet / (pot + bet), bet / pot, pot / (pot + 2 * bet), need + 0.1], rng),
    formula: `跟注额 ÷（底池 + 对手下注 + 跟注额）= ${bet} ÷ (${pot} + ${bet} + ${bet})`,
    explain: `你要跟 ${bb(bet)}，赢的话拿到 ${bb(pot + 2 * bet)}（原底池、对手的下注和你自己的跟注），所以需要 ${pct(need)} 的胜率。常用的几个：1/3 Pot → 20%，1/2 Pot → 25%，2/3 Pot → 29%，Pot → 33%。`,
  };
}

function mdf(rng: Rng): PQuestion {
  const { pot, bet, label } = potAndBet(rng);
  const m = pot / (pot + bet);
  return {
    type: 'mdf',
    prompt: `底池 ${bb(pot)}，对手下注 ${bb(bet)}（${label}）。按 MDF，你的范围至少要继续（跟注或加注）多少，对手才不能用任何两张牌诈唬稳赚？`,
    pot, bet,
    ...pctChoices(m, [bet / (pot + 2 * bet), 1 - bet / (pot + 2 * bet), bet / (pot + bet), m - 0.1], rng),
    formula: `底池 ÷（底池 + 下注）= ${pot} ÷ (${pot} + ${bet})`,
    explain: `对手的诈唬冒 ${bb(bet)} 去赢 ${bb(pot)}，你弃牌超过 ${pct(1 - m)} 他的任何诈唬都赚钱。所以至少要防守 ${pct(m)}。下注越大，需要防守的越少。MDF 是理论下限，实战中面对很少诈唬的对手可以弃得更多。`,
  };
}

function bluff(rng: Rng): PQuestion {
  const { pot, bet, label } = potAndBet(rng);
  const r = bet / (pot + 2 * bet);
  const valuePerBluff = (pot + bet) / bet;
  return {
    type: 'bluff',
    prompt: `River 底池 ${bb(pot)}，你打算下注 ${bb(bet)}（${label}）。要让对手跟注和弃牌都一样，你的下注范围里诈唬最多占多少？`,
    pot, bet,
    ...pctChoices(r, [bet / (pot + bet), pot / (pot + bet), bet / pot, r + 0.12], rng),
    formula: `下注 ÷（底池 + 2 × 下注）= ${bet} ÷ (${pot} + 2 × ${bet})`,
    explain: `对手跟注需要 ${pct(r)} 的胜率，所以你的下注里诈唬占 ${pct(r)} 时他跟不跟都一样。也就是大约每 ${valuePerBluff.toFixed(1)} 手价值下注配 1 手诈唬。下注越大，可以带的诈唬越多。`,
  };
}

function callfold(rng: Rng): PQuestion {
  for (;;) {
    const d = pick(DRAWS.filter((x) => x.outs >= 4 && x.outs <= 15 && !x.name.includes('Set')), rng);
    const { pot, bet, label } = potAndBet(rng);
    const eq = exactEquity(d.outs, 1);
    const need = bet / (pot + 2 * bet);
    if (Math.abs(eq - need) < 0.04) continue;
    const call = eq > need;
    return {
      type: 'callfold',
      prompt: `Turn 上你有${d.name}（${d.outs} 个 Outs，假设都是干净的）。底池 ${bb(pot)}，对手下注 ${bb(bet)}（${label}），后面没有隐含赔率。跟还是弃？`,
      pot, bet,
      options: ['Call', 'Fold'], answer: call ? 0 : 1,
      formula: `胜率 ≈ ${d.outs} × 2 = ${d.outs * 2}%（准确 ${(eq * 100).toFixed(1)}%）；需要 ${bet} ÷ ${pot + 2 * bet} = ${pct(need)}`,
      explain: call
        ? `胜率约 ${pct(eq)}，高于需要的 ${pct(need)}，跟注长期赚钱。`
        : `胜率约 ${pct(eq)}，低于需要的 ${pct(need)}，只跟一张牌不划算。实战中如果中了能多赢不少（隐含赔率），差距小的时候可以考虑跟。`,
    };
  }
}

function boardQ(rng: Rng): PQuestion {
  const srp = MATCHUPS.filter((m) => m.kind === 'srp'), bp = MATCHUPS.filter((m) => m.kind === '3bp');
  const sub = pick(['range', 'nut', 'plan', 'plan'] as const, rng);
  for (let t = 0; ; t++) {
    const m = pick(rng() < 0.7 ? srp : bp, rng);
    const board = shuffle(freshDeck(), rng).slice(0, 3);
    const a = analyzeBoard(m, board, 10000);
    const eqAdv = 2 * a.eqPfr - 1, nutAdv = a.pfr.strong - a.caller.strong;
    // Skip spots too close to a threshold to grade fairly (the equity is a simulation).
    const nearEq = Math.abs(Math.abs(eqAdv) - EQ_EDGE) < 0.012;
    const nearNut = Math.abs(Math.abs(nutAdv) - 0.03) < 0.01;
    const nearPlan = nearEq || Math.abs(nutAdv + 0.03) < 0.01 || Math.abs(nutAdv - 0.04) < 0.01;
    if (t < 60 && ((sub === 'range' && nearEq) || (sub === 'nut' && nearNut) || (sub === 'plan' && nearPlan))) continue;
    const P = `${m.pfr.pos}（${m.pfr.role}）`, C = `${m.caller.pos}（${m.caller.role}）`;
    const pot = m.kind === 'srp' ? '单一加注底池' : '3Bet 底池';
    const lines = adviceLines(a);
    const nums = `胜率 ${pct(a.eqPfr)} : ${pct(1 - a.eqPfr)} · 两对以上 ${pct(a.pfr.strong)} : ${pct(a.caller.strong)} · 超对/顶对 ${pct(a.pfr.top)} : ${pct(a.caller.top)}（${m.pfr.pos} : ${m.caller.pos}）`;
    const base = { type: 'board' as const, board, formula: nums, explain: `牌面：${a.tex.tags.join('、')}。${lines.join('')}` };
    if (sub === 'range') {
      const ans = Math.abs(eqAdv) < EQ_EDGE ? 2 : eqAdv > 0 ? 0 : 1;
      return { ...base, prompt: `${m.title}（${pot}）。这个 Flop 上谁有范围优势（整体胜率高 2% 以上）？`, options: [P, C, '差不多'], answer: ans };
    }
    if (sub === 'nut') {
      const ans = Math.abs(nutAdv) < 0.03 ? 2 : nutAdv > 0 ? 0 : 1;
      return { ...base, prompt: `${m.title}（${pot}）。这个 Flop 上谁有坚果优势（两对以上的强牌多 3% 以上）？`, options: [P, C, '差不多'], answer: ans };
    }
    const plans: Plan[] = ['small', 'big', 'check'];
    return { ...base, prompt: `${m.title}（${pot}）。${m.pfr.pos} 是翻前加注者，Flop 上他的 C-bet 大体思路是？`, options: plans.map((x) => PLAN_NAMES[x]), answer: plans.indexOf(planFor(a)) };
  }
}

/** Which pair, in words, for a one-pair hand (or the category otherwise). */
function madeHand(hero: Card[], board: Card[]): string {
  const v = evaluate([...hero, ...board]);
  if (v.category !== HandCategory.OnePair) return CAT_CN[v.category];
  const br = [...new Set(board.map(rankOf))].sort((a, b) => b - a);
  const pr = rankOf(v.best[0]);
  const pocket = rankOf(hero[0]) === rankOf(hero[1]);
  if (!hero.some((c) => rankOf(c) === pr)) return '公共牌上的一对（你只有高牌）';
  if (pocket && pr > br[0]) return `超对（${RANKS[pr]}${RANKS[pr]}）`;
  if (pocket) return pr > br[br.length - 1] ? `口袋对 ${RANKS[pr]}${RANKS[pr]}（中间）` : `口袋对 ${RANKS[pr]}${RANKS[pr]}（比公共牌都小）`;
  const i = br.indexOf(pr);
  return ['顶对', '第二对', '第三对', '第四对', '最小的对'][i] ?? '一对';
}

function riverSize(rng: Rng): PQuestion {
  const r = riverQuestion(rng);
  const v = VILLAINS[r.villain];
  const res = r.results;
  const best = res[r.best], chk = res[0];
  const sign = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(1)}`;
  const options = res.map((x) => (x.f === 0 ? 'Check' : `${x.name}（${bb(x.bet)}）`));
  const lines: string[] = [];
  if (best.f === 0) {
    const small = res[1];
    lines.push(`下注的话，他跟注时你只能赢 ${pct(small.winWhenCalled)}（下 ${small.name}），会跟你的大多是比你好的牌，所以 Check 摊牌最好：你能赢他约 ${pct(r.beats)} 的范围。`);
    if (r.villain === 'station') lines.push('跟注站几乎不弃牌，诈唬对他没用；拿中等牌就安心摊牌。');
    if (r.villain === 'nit') lines.push('很紧的玩家只用比你好的牌跟注，下注只会被更好的牌跟。');
  } else {
    lines.push(`下 ${best.name} 时，他大约会用 ${pct(best.callShare)} 的范围跟注，被跟时你能赢 ${pct(best.winWhenCalled)}，比 Check 多赚 ${(best.ev - chk.ev).toFixed(1)}BB。`);
    if (r.beats < 0.35) lines.push(`你的牌摊牌只能赢 ${pct(r.beats)}，但${v.name}面对这么大的下注会弃掉很多牌，诈唬反而赚。`);
    else if (r.villain === 'station' && best.f >= 1) lines.push('跟注站下多大都跟，好牌就要下大：下小注等于白送他便宜摊牌。');
    else if (r.villain === 'regular' && best.f < 1) lines.push('普通玩家面对大注会把更差的牌弃掉，下小一点能让更多更差的牌跟注。');
    else if (best.f > 1) lines.push('你的牌很强，对手跟注的牌里你几乎都赢，下得越大赚得越多。');
    if (r.beats >= 0.35 && r.beats < 0.85) lines.push(`这是「薄价值下注」（Thin Value）：你不是最大的牌，但他会跟注的牌里比你差的更多。打得紧的人在这里常常 Check，每次少赚约 ${(best.ev - chk.ev).toFixed(1)}BB。`);
  }
  return {
    type: 'riversize',
    prompt: `你在 BTN Open，BB 跟注；Flop 和 Turn 你都下注，BB 都跟了。River BB Check。对手是「${v.name}」：${v.desc}。你的牌是${madeHand(r.hero, r.board)}，怎么打？`,
    hero: r.hero,
    board: r.board,
    pot: RIVER_POT,
    options,
    answer: r.best,
    accept: r.ok,
    formula: `期望收益（BB，按他的跟注习惯算）：${res.map((x, i) => `${RIVER_SIZES[i].name} ${sign(x.ev)}`).join(' · ')}`,
    explain: lines.join(''),
  };
}

const GEN: Record<PType, (rng: Rng) => PQuestion> = { showdown, nuts, outs: outsQ, rule24, potodds, mdf, bluff, callfold, board: boardQ, riversize: riverSize, equity: equityQuestion, cbet: cbetQuestion, vscbet: vsCbetQuestion, exploit: exploitQuestion, turncard: turnCardQuestion, barrel: barrelQuestion, vsbarrel: vsBarrelQuestion, position: positionQuestion, handname: handNameQuestion, draw: drawQuestion, oppread: oppReadQuestion, readrange: readRangeQuestion };

export function nextPQuestion(types: PType[], rng: Rng = Math.random): PQuestion {
  return GEN[pick(types.length ? types : PTYPES.map((t) => t.type), rng)](rng);
}

// ---------------- Stats ----------------

export interface PStats { total: number; correct: number; bestStreak: number; byType: Partial<Record<PType, { n: number; ok: number }>> }
const KEY = 'poker.postDrill.v1';
export const emptyPStats = (): PStats => ({ total: 0, correct: 0, bestStreak: 0, byType: {} });
export function loadPStats(): PStats {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s.total === 'number') return { ...emptyPStats(), ...s };
  } catch { /* ignore */ }
  return emptyPStats();
}
export const savePStats = (s: PStats) => localStorage.setItem(KEY, JSON.stringify(s));
export function recordP(s: PStats, type: PType, ok: boolean, streak: number): PStats {
  const t = s.byType[type] ?? { n: 0, ok: 0 };
  return {
    total: s.total + 1, correct: s.correct + (ok ? 1 : 0), bestStreak: Math.max(s.bestStreak, streak),
    byType: { ...s.byType, [type]: { n: t.n + 1, ok: t.ok + (ok ? 1 : 0) } },
  };
}
