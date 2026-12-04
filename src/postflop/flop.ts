import { rangeCombos } from '../engine/calc';
import { Card, freshDeck, handLabel, shuffle } from '../engine/cards';
import { evaluate } from '../engine/evaluator';
import { analyzeBoard, Analysis, classify, CLASS_NAMES, HClass, MATCHUPS, Matchup, Plan, PLAN_NAMES, planFor } from './board';
import type { PQuestion } from './drills';

/*
 * Flop decisions in single-raised (and some 3-bet) pots.
 *
 * C-bet (as the preflop raiser): the board plan comes from the board analyzer (range and nut advantage),
 * then the hand's class decides inside that plan. This is the standard heuristic, not a solver output.
 *
 * Facing a c-bet (as the caller): the villain's betting range follows the same plan, the hero's equity
 * against it is simulated, discounted for playing the rest of the hand, and compared with the pot odds.
 */

type Rng = () => number;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const pick = <T,>(a: T[], rng: Rng): T => a[Math.floor(rng() * a.length)];

interface Deal { m: Matchup; hero: Card[]; board: Card[]; a: Analysis; plan: Plan; cls: HClass; pot: number }

function weightedCombo(text: string, rng: Rng) {
  const cs = rangeCombos(text);
  const tot = cs.reduce((s, c) => s + c.w, 0);
  let r = rng() * tot;
  for (const c of cs) { r -= c.w; if (r <= 0) return c; }
  return cs[cs.length - 1];
}

function deal(rng: Rng, asPfr: boolean, srpOnly: boolean): Deal {
  const pool = MATCHUPS.filter((m) => (srpOnly ? m.kind === 'srp' : rng() < 0.8 ? m.kind === 'srp' : m.kind === '3bp'));
  const m = pick(pool, rng);
  const c = weightedCombo(asPfr ? m.pfr.range : m.caller.range, rng);
  const hero = [c.a, c.b];
  const board = shuffle(freshDeck().filter((x) => x !== c.a && x !== c.b), rng).slice(0, 3);
  const a = analyzeBoard(m, board, 3000);
  return { m, hero, board, a, plan: planFor(a), cls: classify(hero, board), pot: m.kind === 'srp' ? 5.5 : 20.5 };
}

const planLine = (d: Deal) => {
  const p = d.a.pfr.strong, q = d.a.caller.strong;
  return `范围胜率 ${pct(d.a.eqPfr)}（${d.m.pfr.pos}）对 ${pct(1 - d.a.eqPfr)}（${d.m.caller.pos}）· 两对以上 ${pct(p)} 对 ${pct(q)} → ${PLAN_NAMES[d.plan]}`;
};

const PLAN_WHY: Record<Plan, string> = {
  small: '这个牌面你（加注的人）范围更好、但强牌不比对方多太多：适合用小注高频下注，大部分牌都可以下。',
  big: '这个牌面你的强牌明显比对方多：下注要两极化，强牌和好听牌下大注，中等牌 Check。',
  check: '这个牌面更多击中跟注的人，或者双方差不多：多 Check，只用强牌下注。',
};

// ---------------- C-bet ----------------

const CBET_OPTS = ['Check', '小注（1/3 池）', '大注（3/4 池）'];

/** Answer index and acceptable alternatives for a hand class within a plan. */
function cbetAnswer(plan: Plan, cls: HClass, ip: boolean): { answer: number; accept: number[]; why: string } {
  if (plan === 'small') {
    if (cls === 'strong') return { answer: 1, accept: [1, 2], why: '强牌在小注计划里也下注（下大一点也可以）：对方的弱牌会跟，慢慢拿价值。' };
    if (cls === 'mid' && !ip) return { answer: 0, accept: [0, 1], why: '没位置的中等对子可以 Check：下注后被加注很难办，Check 也能摊牌。' };
    if (cls === 'air' && !ip) return { answer: 0, accept: [0, 1], why: '没位置、完全没中又没听牌：可以放弃这手，Check。' };
    return { answer: 1, accept: [1], why: `${CLASS_NAMES[cls]}：按计划用小注下注，便宜地拿价值、保护或者让对方弃掉更好的高张。` };
  }
  if (plan === 'big') {
    if (cls === 'strong' || cls === 'top') return { answer: 2, accept: [2], why: `${CLASS_NAMES[cls]}：强的价值牌，下大注让对方的中等牌付出高价。` };
    if (cls === 'draw') return { answer: 2, accept: [2], why: '强听牌是大注里的半诈唬：对方弃牌你直接赢，被跟注还有很多 Outs。' };
    if (cls === 'weakdraw') return { answer: 0, accept: [0, 2], why: '弱听牌、高张：可以偶尔下大注诈唬，但主要是 Check。' };
    return { answer: 0, accept: [0], why: `${CLASS_NAMES[cls]}：不够强也没有潜力，放进 Check 的范围。` };
  }
  if (cls === 'strong') return { answer: 2, accept: [2], why: '强牌在 Check 为主的牌面上仍然要下注，而且下大一点拿价值。' };
  if (cls === 'draw') return { answer: 0, accept: [0, 2], why: '强听牌可以下注半诈唬，也可以 Check 免费看下一张。' };
  return { answer: 0, accept: [0], why: `${CLASS_NAMES[cls]}：这个牌面对方击中更多，下注容易被跟注或加注，Check。` };
}

export function cbetQuestion(rng: Rng): PQuestion {
  const d = deal(rng, true, false);
  const ip = d.a.pfrIP;
  const { answer, accept, why } = cbetAnswer(d.plan, d.cls, ip);
  const hl = handLabel(d.hero[0], d.hero[1]);
  return {
    type: 'cbet',
    prompt: `${d.m.title}，你是 ${d.m.pfr.pos}（翻前加注的人），底池 ${d.pot}BB。${ip ? `${d.m.caller.pos} Check 给你` : `你先行动（没有位置）`}。你拿 ${hl}，${CLASS_NAMES[d.cls]}。怎么打？`,
    hero: d.hero,
    board: d.board,
    pot: d.pot,
    options: CBET_OPTS,
    answer,
    accept,
    formula: planLine(d),
    explain: `${PLAN_WHY[d.plan]}${why}${d.m.kind === '3bp' ? '3Bet 底池筹码相对底池更少，顶对已经很值钱。' : ''}`,
  };
}

// ---------------- Facing a c-bet ----------------

const VS_OPTS = ['Fold', 'Call', 'Raise'];

/** How much of the villain's range bets, by class and plan. */
export const BET_W: Record<Plan, Record<HClass, number>> = {
  small: { strong: 1, top: 1, mid: 0.9, draw: 1, weakdraw: 0.85, air: 0.75 },
  big: { strong: 1, top: 1, mid: 0.2, draw: 1, weakdraw: 0.4, air: 0.25 },
  check: { strong: 1, top: 0.3, mid: 0.1, draw: 0.7, weakdraw: 0.15, air: 0.1 },
};

/** Share of its raw equity a hand class tends to win over the rest of the hand. */
const REALIZE: Record<HClass, number> = { strong: 1, top: 0.92, mid: 0.8, draw: 0.95, weakdraw: 0.7, air: 0.55 };

/** Hero's equity against the villain's betting range, by simulation. */
export function equityVsBets(hero: Card[], board: Card[], range: string, plan: Plan, rng: Rng, samples = 2500): number {
  const dead = new Set([...hero, ...board]);
  const combos = rangeCombos(range)
    .filter((c) => !dead.has(c.a) && !dead.has(c.b))
    .map((c) => ({ ...c, w: c.w * BET_W[plan][classify([c.a, c.b], board)] }))
    .filter((c) => c.w > 0);
  const tot = combos.reduce((s, c) => s + c.w, 0);
  const deck = freshDeck().filter((x) => !dead.has(x));
  let win = 0;
  for (let i = 0; i < samples; i++) {
    let r = rng() * tot, v = combos[combos.length - 1];
    for (const c of combos) { r -= c.w; if (r <= 0) { v = c; break; } }
    const rest = deck.filter((x) => x !== v.a && x !== v.b);
    const t = rest[Math.floor(rng() * rest.length)];
    let rv = rest[Math.floor(rng() * rest.length)];
    while (rv === t) rv = rest[Math.floor(rng() * rest.length)];
    const full = [...board, t, rv];
    const h = evaluate([...hero, ...full]).score, o = evaluate([v.a, v.b, ...full]).score;
    win += h > o ? 1 : h === o ? 0.5 : 0;
  }
  return win / samples;
}

export function vsCbetQuestion(rng: Rng): PQuestion {
  const d = deal(rng, false, true);
  const big = d.plan !== 'small';
  const bet = +(d.pot * (big ? 0.75 : 1 / 3)).toFixed(1);
  const need = bet / (d.pot + 2 * bet);
  const eq = equityVsBets(d.hero, d.board, d.m.pfr.range, d.plan, rng);
  const heroIP = !d.a.pfrIP;
  const R = REALIZE[d.cls] * (heroIP || d.cls === 'strong' ? 1 : 0.92);
  const eff = eq * R;
  let answer: number, accept: number[], why: string;
  if (d.cls === 'strong' && eq >= 0.6) {
    answer = 2; accept = [1, 2];
    why = '你的牌很强，加注拿价值（跟注慢打也可以）。';
  } else if (d.cls === 'draw' && eff >= need) {
    answer = 1; accept = [1, 2];
    why = '强听牌跟注就有足够的赔率，也可以加注半诈唬。';
  } else if (Math.abs(eff - need) < 0.03) {
    answer = eff >= need ? 1 : 0; accept = [0, 1];
    why = '胜率刚好在赔率附近，跟和弃差不多。';
  } else if (eff >= need) {
    answer = 1; accept = [1];
    why = big ? '胜率够，跟注。' : '对手只下 1/3 池，你需要的胜率很低，这手牌够跟。很多人面对小注弃得太多，这正是对手想要的。';
  } else {
    answer = 0; accept = [0];
    why = '胜率不够赔率要求，弃牌。';
  }
  const hl = handLabel(d.hero[0], d.hero[1]);
  return {
    type: 'vscbet',
    prompt: `${d.m.title}，你是 ${d.m.caller.pos}（跟注的人）。${heroIP ? '' : '你先 Check，'}${d.m.pfr.pos} 下注 ${bet}BB（${big ? '3/4' : '1/3'} 池）。你拿 ${hl}，${CLASS_NAMES[d.cls]}。怎么办？`,
    hero: d.hero,
    board: d.board,
    pot: d.pot,
    bet,
    options: VS_OPTS,
    answer,
    accept,
    formula: `跟注需要胜率 = ${bet} ÷ (${d.pot} + ${bet} × 2) = ${pct(need)}；你对他的下注范围胜率 ${pct(eq)}${R < 1 ? `，按后面还要打两条街${heroIP ? '' : '、没有位置'}折算约 ${pct(eff)}` : ''}`,
    explain: `${planLine(d)}。${why}`,
  };
}
