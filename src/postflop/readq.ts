import { Card, freshDeck, handLabel, RANKS, rankOf, shuffle, SUIT_SYMBOLS, suitOf } from '../engine/cards';
import { freqOf, SPOT_BY_ID } from '../gto/ranges';
import { CLASS_NAMES, CLASSES, HClass, inPosition, Matchup, MATCHUPS } from './board';
import type { PQuestion } from './drills';
import { actText, actWeights, BOARD_N, classAt, Combo, equityVsCombos, LineAct, readLine, Step } from './readrange';

const cardsText = (cs: Card[]) => cs.map((c) => `${RANKS[rankOf(c)] === 'T' ? '10' : RANKS[rankOf(c)]}${SUIT_SYMBOLS[suitOf(c)]}`).join(' ');

/*
 * 读范围: an opponent's line, and three ways to ask what it means.
 *   most      which hand class makes up most of his range now
 *   unlikely  which of four exact hands he almost never has
 *   equity    how your hand does against what he has now (versus against his preflop range)
 */

type Rng = () => number;
const pick = <T,>(a: T[], rng: Rng): T => a[Math.floor(rng() * a.length)];
const pct = (x: number) => `${Math.round(x * 100)}%`;

interface Scene {
  m: Matchup;
  /** Whose range we read. */
  role: 'pfr' | 'caller';
  vPos: string; hPos: string;
  vRange: string; hRange: string;
  board: Card[];
  line: LineAct[];
  story: string;
}

/** Lines for the preflop raiser (he bets, you call) and for the caller (you bet, he calls or raises). */
const PFR_LINES: LineAct[][] = [
  [{ street: 'flop', act: 'bet', frac: 0.33 }],
  [{ street: 'flop', act: 'bet', frac: 0.75 }],
  [{ street: 'flop', act: 'bet', frac: 0.33 }, { street: 'turn', act: 'bet', frac: 0.75 }],
  [{ street: 'flop', act: 'bet', frac: 0.75 }, { street: 'turn', act: 'bet', frac: 0.75 }, { street: 'river', act: 'bet', frac: 0.8 }],
  [{ street: 'flop', act: 'bet', frac: 0.33 }, { street: 'turn', act: 'check' }],
  [{ street: 'flop', act: 'check' }, { street: 'turn', act: 'bet', frac: 0.66 }],
];
const CALLER_LINES: LineAct[][] = [
  [{ street: 'flop', act: 'call', frac: 0.33 }],
  [{ street: 'flop', act: 'call', frac: 0.75 }, { street: 'turn', act: 'call', frac: 0.75 }],
  [{ street: 'flop', act: 'raise' }],
  [{ street: 'flop', act: 'call', frac: 0.33 }, { street: 'turn', act: 'call', frac: 0.66 }, { street: 'river', act: 'call', frac: 0.75 }],
  [{ street: 'flop', act: 'call', frac: 0.33 }, { street: 'turn', act: 'raise' }],
];

const SN: Record<string, string> = { flop: 'Flop', turn: 'Turn', river: 'River' };

function narrate(m: Matchup, role: 'pfr' | 'caller', line: LineAct[], board: Card[]): string {
  const v = role === 'pfr' ? m.pfr.pos : m.caller.pos;
  const h = role === 'pfr' ? m.caller.pos : m.pfr.pos;
  const parts: string[] = [`${m.title}（你是 ${h}，对手是 ${v}）。`];
  let pot = m.kind === 'srp' ? 5.5 : 20;
  for (const a of line) {
    const cards = a.street === 'flop' ? board.slice(0, 3) : [board[BOARD_N[a.street] - 1]];
    const head = `${SN[a.street]} ${cardsText(cards)}：`;
    const bet = +(pot * (a.frac ?? 0.5)).toFixed(1);
    if (role === 'pfr') {
      if (a.act === 'bet') { parts.push(`${head}他下注 ${bet}BB，你跟注。`); pot = +(pot + 2 * bet).toFixed(1); }
      else parts.push(`${head}他 Check，你也 Check。`);
    } else if (a.act === 'call') { parts.push(`${head}你下注 ${bet}BB，他跟注。`); pot = +(pot + 2 * bet).toFixed(1); }
    else parts.push(`${head}你下注，他${inPosition(m.caller.pos as never, m.pfr.pos as never) ? '' : '（先 Check 再）'}加注。`);
  }
  return parts.join('');
}

function scene(rng: Rng): Scene {
  const pool = MATCHUPS.filter((m) => m.kind === 'srp' || rng() < 0.25);
  const m = pick(pool, rng);
  const role = rng() < 0.5 ? 'pfr' : 'caller';
  // A 3-bet pot has about 80BB behind on the flop: two streets of betting at most.
  const line = pick((role === 'pfr' ? PFR_LINES : CALLER_LINES).filter((l) => m.kind === 'srp' || l.length <= 2), rng);
  const board = shuffle(freshDeck(), rng).slice(0, BOARD_N[line[line.length - 1].street]);
  const v = role === 'pfr' ? m.pfr : m.caller, h = role === 'pfr' ? m.caller : m.pfr;
  return { m, role, vPos: v.pos, hPos: h.pos, vRange: v.range, hRange: h.range, board, line, story: narrate(m, role, line, board) };
}

/** Why a hand is not in the villain's preflop range at all. */
function preflopReason(s: Scene, hand: string): string {
  if (s.m.kind === 'srp' && s.role === 'caller') {
    const vs = SPOT_BY_ID.get(`vs-${s.vPos}-${s.hPos}`);
    if (vs && freqOf(vs, hand).raise > 0.5) return `${hand} 翻前他会 3Bet，不会只跟注`;
  }
  return `${hand} 翻前他会弃牌，不在他的${s.role === 'pfr' ? ' Open ' : '跟注'}范围里`;
}

/** Summary of what each action did to the range. */
function storyLines(steps: Step[], river: boolean): string[] {
  const out: string[] = [];
  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1].dist, b = steps[i].dist;
    const ks = CLASSES.filter((k) => !(river && i === steps.length - 1 && (k === 'draw' || k === 'weakdraw')));
    const up = ks.reduce((x, k) => (b[k] - a[k] > b[x] - a[x] ? k : x), ks[0]);
    const down = ks.reduce((x, k) => (b[k] - a[k] < b[x] - a[x] ? k : x), ks[0]);
    out.push(`${steps[i].label}：组合从 ${steps[i - 1].combos} 剩 ${steps[i].combos}，${short(up)} ${pct(a[up])} → ${pct(b[up])}，${short(down)} ${pct(a[down])} → ${pct(b[down])}。`);
  }
  return out;
}
const SHORT: Record<HClass, string> = { strong: '强牌', top: '顶对/超对', mid: '中低对子', draw: '强听牌', weakdraw: '弱听牌/高张', air: '空气' };
const short = (k: HClass) => SHORT[k];

export function readRangeQuestion(rng: Rng): PQuestion {
  for (;;) {
    const s = scene(rng);
    const river = s.board.length === 5;
    const kinds = ['most', 'most', 'unlikely', 'equity'] as const;
    const kind = pick([...kinds], rng);
    if (kind === 'equity') {
      // Your hand from your own range, something with a decision to make.
      const mine = readLine(s.hRange, s.board, [], [], '').combos.filter((c) => {
        const k = classAt([c.a, c.b], s.board);
        return k === 'top' || k === 'mid' || k === 'draw' || (k === 'strong' && rng() < 0.3);
      });
      if (!mine.length) continue;
      const hc = pick(mine, rng);
      const hero = [hc.a, hc.b];
      const r = readLine(s.vRange, s.board, s.line, hero);
      if (r.combos.length < 3) continue;
      const pre = r.combos.length ? readLine(s.vRange, s.board, [], hero).combos : [];
      const eq = equityVsCombos(hero, r.combos, s.board, rng);
      const eqPre = equityVsCombos(hero, pre, s.board, rng, 1500);
      const opts = ['30% 以下', '30–50%', '50–70%', '70% 以上'];
      const bounds = [0.3, 0.5, 0.7];
      const ans = bounds.filter((b) => eq >= b).length;
      const accept = [ans];
      bounds.forEach((b, i) => { if (Math.abs(eq - b) < 0.03) accept.push(eq >= b ? i : i + 1); });
      return {
        type: 'readrange',
        prompt: `${s.story}你拿 ${cardsText(hero)}（${CLASS_NAMES[classAt(hero, s.board)]}）。你对他现在的范围胜率大约多少？`,
        hero, board: s.board,
        options: opts, answer: ans, accept: [...new Set(accept)],
        formula: `对他翻前的整个范围：${pct(eqPre)} → 对他这样打之后的范围：${pct(eq)}`,
        explain: `${eq < eqPre - 0.05 ? '他的动作把范围收窄到更强的牌，你的胜率掉了不少。' : eq > eqPre + 0.05 ? '他的动作说明他多半不强（放弃了下注或只是被动跟注），你的胜率反而升高了。' : '他的动作没有让范围明显变强或变弱。'}`
          + storyLines(r.steps, river).join(''),
        steps: r.steps,
      };
    }

    const r = readLine(s.vRange, s.board, s.line);
    if (r.combos.length < 3) continue;
    const final = r.steps[r.steps.length - 1].dist;

    if (kind === 'most') {
      const ks = CLASSES.filter((k) => !(river && (k === 'draw' || k === 'weakdraw')));
      const sorted = [...ks].sort((a, b) => final[b] - final[a]);
      const top = sorted[0];
      const others = shuffle(sorted.slice(1), rng).slice(0, 3);
      const picks = [top, ...others].sort((a, b) => CLASSES.indexOf(a) - CLASSES.indexOf(b));
      const accept = picks.map((k, i) => (final[top] - final[k] < 0.03 ? i : -1)).filter((i) => i >= 0);
      return {
        type: 'readrange',
        prompt: `${s.story}按常规玩家的打法，他现在的范围里哪一类牌最多？`,
        board: s.board,
        options: picks.map((k) => CLASS_NAMES[k]), answer: picks.indexOf(top), accept,
        formula: `他现在的范围：${sorted.filter((k) => final[k] >= 0.01).map((k) => `${short(k)} ${pct(final[k])}`).join(' · ')}`,
        explain: storyLines(r.steps, river).join('') + capNote(s),
        steps: r.steps,
      };
    }

    // unlikely: one hand he almost never has, three he often has.
    const all = readLine(s.vRange, s.board, []).combos;
    const byKey = new Map(r.combos.map((c) => [`${c.a},${c.b}`, c]));
    const live = all.map((c) => byKey.get(`${c.a},${c.b}`) ?? { ...c, w: 0 });
    const maxW = Math.max(...live.map((c) => c.w));
    const likely = shuffle(live.filter((c) => c.w >= maxW * 0.5), rng);
    const chosen: Combo[] = [];
    const seen = new Set<HClass>();
    for (const c of likely) {
      const k = classAt([c.a, c.b], s.board);
      if (seen.has(k) && chosen.length < 2) continue;
      seen.add(k); chosen.push(c);
      if (chosen.length === 3) break;
    }
    if (chosen.length < 3) continue;
    // The odd one out: either outside his preflop range, or a hand the line rules out.
    const used = new Set(s.board);
    let odd: { a: Card; b: Card; why: string } | null = null;
    if (rng() < 0.5) {
      const outside = shuffle(freshDeck().filter((c) => !used.has(c)), rng);
      for (let i = 0; i + 1 < outside.length && !odd; i += 2) {
        const [a, b] = [outside[i], outside[i + 1]];
        const k = classAt([a, b], s.board);
        // A hand that would look strong here, so the trap is to think he has it.
        if ((k === 'strong' || k === 'top') && !all.some((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a))) {
          odd = { a, b, why: preflopReason(s, handLabel(a, b)) + '。' };
        }
      }
    }
    if (!odd) {
      const ruled = shuffle(live.filter((c) => c.pre > 0 && c.w < maxW * 0.04), rng)[0];
      if (!ruled) continue;
      const where = s.line.find((a) => actWeightsFor(a, ruled, s.board) <= 0.2) ?? s.line[0];
      odd = { a: ruled.a, b: ruled.b, why: `${handLabel(ruled.a, ruled.b)} 翻前在他范围里，但在这个牌面是${CLASS_NAMES[classAt([ruled.a, ruled.b], s.board.slice(0, BOARD_N[where.street]))]}，「${actText(where)}」时这类牌很少这样打。` };
    }
    if (chosen.some((c) => (c.a === odd!.a && c.b === odd!.b))) continue;
    const opts = shuffle([...chosen.map((c) => ({ a: c.a, b: c.b, odd: false })), { a: odd.a, b: odd.b, odd: true }], rng);
    return {
      type: 'readrange',
      prompt: `${s.story}下面哪手牌他最不可能有？`,
      board: s.board,
      options: opts.map((o) => `${cardsText([o.a, o.b])}（${short(classAt([o.a, o.b], s.board))}）`),
      answer: opts.findIndex((o) => o.odd),
      explain: odd.why + '其他三手都是他这样打时很常见的牌。' + storyLines(r.steps, river).join(''),
      steps: r.steps,
    };
  }
}

const actWeightsFor = (a: LineAct, c: Combo, board: Card[]) => actWeights(a)[classAt([c.a, c.b], board.slice(0, BOARD_N[a.street]))];

function capNote(s: Scene): string {
  if (s.role === 'caller' && s.m.kind === 'srp') return '另外记住：他翻前只是跟注，AA、KK、AK 这类最强的牌多半会 3Bet，所以他的范围「封顶」，很少有超强的超对。';
  return '';
}
