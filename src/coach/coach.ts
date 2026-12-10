import { EquityCalc, PlayerSpec } from '../engine/calc';
import { Card, handLabel } from '../engine/cards';
import { GameState, LoggedAction, positionName, Street } from '../engine/game';
import { Answer, grade } from '../gto/drill';
import { whyLines } from '../gto/explain';
import { freqOf, Position, rangeText, SPOT_BY_ID, Spot, spotFor } from '../gto/ranges';
import type { HandRecord } from '../storage';
import { BetKey, gradeBetCheck } from './betting';

/*
 * Coach: grades the hero's decisions in a hand.
 *
 * Preflop  - against the 6-max 100bb charts (exact: the chart gives a frequency for this hand in this spot).
 * Postflop - calls and folds facing a bet, against pot odds. The hero's equity is estimated against
 *            each opponent's *preflop* range from the charts, so it ignores how their postflop betting
 *            narrows that range. Good enough to catch clearly bad prices, not a solver.
 *            Heads-up checks and first bets are graded in betting.ts against his range read along his line.
 */

export type Verdict = 'good' | 'ok' | 'mistake';

export type LeakTag =
  | 'rfi-tight' | 'rfi-loose' | 'limp'
  | 'vsopen-tight' | 'vsopen-loose-call' | 'vsopen-passive' | 'vsopen-loose-3bet'
  | 'vs3bet-overfold' | 'vs3bet-loose'
  | 'iso-passive' | 'iso-loose' | 'bvb'
  | 'push-tight' | 'push-loose' | 'callpush-tight' | 'callpush-loose'
  | 'post-bad-call' | 'post-tight-fold'
  | 'post-missed-value' | 'post-thin-value' | 'post-bad-bluff' | 'post-missed-bluff' | 'post-sizing';

export interface Decision {
  /** Index of the hero's action in the hand's action list. */
  index: number;
  street: Street;
  verdict: Verdict;
  title: string;
  detail: string;
  leak?: LeakTag;
  spotId?: string;
  hand?: string;
  /** Postflop only. */
  equity?: number;
  need?: number;
  /** Bet-or-check spots: the canonical options with their rough value, and which one the hero took. */
  bets?: { chose: BetKey; pot: number; options: { key: BetKey; label: string; bet: number; ev: number }[] };
}

/** Everything a decision depends on. Works for a finished HandRecord and for a hand in progress. */
export interface HandCtx {
  n: number;
  button: number;
  heroSeat: number;
  bb: number;
  stackStart: number[];
  hole: Card[];
  board: Card[];
  actions: LoggedAction[];
}

export const ctxFromRecord = (h: HandRecord): HandCtx => ({
  n: h.players.length, button: h.button, heroSeat: h.heroSeat, bb: h.bb,
  stackStart: h.players.map((p) => p.stackStart), hole: h.players[h.heroSeat].hole, board: h.board, actions: h.actions,
});

export const ctxFromGame = (g: GameState, heroSeat = 0): HandCtx => ({
  n: g.players.length, button: g.button, heroSeat, bb: g.bb,
  stackStart: g.players.map((p) => p.stackStart), hole: g.players[heroSeat].hole, board: g.board, actions: g.actions,
});

const ANSWER: Partial<Record<LoggedAction['type'], Answer>> = { fold: 'fold', call: 'call', raise: 'raise', bet: 'raise' };
const BOARD_AT: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };
const pct = (x: number) => `${Math.round(x * 100)}%`;

export const LEAKS: Record<LeakTag, { title: string; advice: string }> = {
  'rfi-tight': { title: '前面没人入池时开得太紧', advice: '后位（CO、BTN、SB）在前面都弃牌时应该积极开池，偷盲是稳定的收入来源。多练这些位置的 Open 范围。' },
  'rfi-loose': { title: '前面没人入池时开得太松', advice: '前位（UTG、HJ）后面还有很多人没说话，范围要紧。边缘牌在前位开池，经常被 3Bet 或在没位置时被动。' },
  limp: { title: '平跟入池（Limp）', advice: '前面没人加注时，要么 Raise 要么 Fold。Limp 让你失去主动权，也让大盲免费看牌。' },
  'vsopen-tight': { title: '面对 Open 弃牌太多', advice: '尤其在 BB，你已经投入 1BB，价格很好，范围表里很多牌应该防守。弃得太多会被后位随便偷。' },
  'vsopen-loose-call': { title: '面对 Open 跟注太宽', advice: '用不够好的牌平跟，翻牌后经常被压制（比如 KJ 对 KQ）。不在范围里的牌直接 Fold。' },
  'vsopen-passive': { title: '该 3Bet 的牌只是跟注', advice: '强牌和部分同花 A（A5s、A4s）应该 3Bet，平跟会放进后面的人、浪费价值。' },
  'vsopen-loose-3bet': { title: '3Bet 太宽', advice: '3Bet 的牌要么够强拿价值，要么有阻断牌和可玩性（A5s 这类）。随便的牌 3Bet 被 4Bet 就只能弃。' },
  'vs3bet-overfold': { title: '被 3Bet 后弃牌太多', advice: '你开池后被 3Bet，范围表里有不少牌应该继续（跟注或 4Bet）。弃太多，对手 3Bet 你就稳赚。' },
  'iso-passive': { title: '面对 Limp 打得太被动', advice: '前面有人 Limp 时，强牌要 Iso Raise（4BB + 每多 1 个 Limper 加 1BB），把弱的 Limper 隔离成单挑。跟着 Limp 或弃掉都会少赚。' },
  bvb: { title: '盲注对抗（SB Limp）打法有误', advice: 'SB 用混合 Limp 打法时：最强的牌和一部分很难打的弱牌 Raise，中间的牌 Limp，最差的 Fold。BB 面对 SB Limp 永远不弃牌，强牌和少量弱牌加注，其余 Check。' },
  'iso-loose': { title: '面对 Limp 玩得太宽', advice: '有人 Limp 不代表什么牌都能玩：弱的不同花牌跟着进池，翻牌后常常被压制。没有在表里的牌直接 Fold。' },
  'vs3bet-loose': { title: '被 3Bet 后继续得太宽', advice: '面对 3Bet，底池已经很大，弱牌继续会在翻牌后很难打。只用范围里的牌继续。' },
  'push-tight': { title: '短筹码该全下时弃牌', advice: '筹码 20BB 左右时，前面都弃牌就是偷盲的好机会：全下范围比 100BB 的开池范围宽得多，尤其在后位和 SB。看「短筹码」的全下表。' },
  'push-loose': { title: '短筹码全下太宽（或该全下时小加注）', advice: '全下范围随位置变化很大：前位后面还有很多人，只能用强牌。另外，短筹码时不要小加注，要么全下要么弃。' },
  'callpush-tight': { title: '面对短筹码全下弃得太多', advice: '在盲注位已经投了钱，对手又是短筹码全下（范围很宽），跟注所需的胜率比想象的低。看「面对全下」的表。' },
  'callpush-loose': { title: '跟全下太宽', advice: '跟注只能靠摊牌赢，所以跟注范围要比全下范围紧：全下的人还有对手弃牌这一种赢法。' },
  'post-bad-call': { title: '翻牌后跟注价格不够', advice: '跟注前先算 Pot Odds：需要的胜率 = 跟注额 ÷（底池 + 跟注额）。胜率明显不够时，除非有很大的隐含赔率，否则应该弃牌。' },
  'post-missed-value': { title: '强牌没有下注拿价值', advice: '你的牌对他会跟注的那部分牌仍然领先时，就该下注。Check 让比你差的牌免费看牌，River 上更是直接少赢一注。' },
  'post-thin-value': { title: '中等牌下注，只被更好的牌跟', advice: '下注前想一想：他哪些比你差的牌会跟？如果比你差的都会弃、跟的都比你强，这注就是在亏钱。中等牌多 Check，留着摊牌。' },
  'post-bad-bluff': { title: '诈唬的时机不对', advice: '诈唬要看他的范围能弃掉多少：他这条线已经说明手里有东西（比如一路跟注）时，再小的诈唬也很难让他弃牌。' },
  'post-missed-bluff': { title: '放弃了好的诈唬机会', advice: '对手过牌、范围里大多是弱牌和空气时，你没牌也可以下注拿走底池。特别是你是翻前加注的人、牌面对你的范围更有利时。' },
  'post-sizing': { title: '下注大小不合适', advice: '强牌对上会跟注的范围时可以下大；对手的范围很弱、只有少数牌会跟时下小，让更多比你差的牌付钱。' },
  'post-tight-fold': { title: '翻牌后弃牌太紧', advice: '对手下注小、你的胜率又明显够时，弃牌会被对手的小注不断剥削。记住：只要胜率高于 Pot Odds，跟注长期就是赚的。' },
};

function preflopLeak(kind: Spot['kind'], a: Answer, f: { raise: number; call: number; fold: number }): LeakTag {
  const cont = f.raise + f.call;
  if (kind === 'rfi' || kind === 'rfi9') return a === 'fold' ? 'rfi-tight' : a === 'call' ? 'limp' : 'rfi-loose';
  if (kind === 'bvb') return 'bvb';
  if (kind === 'push') return a === 'fold' ? 'push-tight' : 'push-loose';
  if (kind === 'callpush') return a === 'fold' ? 'callpush-tight' : 'callpush-loose';
  if (kind === 'iso') {
    if (a === 'raise') return 'iso-loose';
    return f.raise >= 0.5 || (a === 'fold' && cont >= 0.5) ? 'iso-passive' : 'iso-loose';
  }
  if (kind === 'vsOpen') {
    if (a === 'fold') return 'vsopen-tight';
    if (a === 'call') return f.raise > f.fold ? 'vsopen-passive' : 'vsopen-loose-call';
    return f.call > f.fold && cont > 0.5 ? 'vsopen-passive' : 'vsopen-loose-3bet';
  }
  return a === 'fold' ? 'vs3bet-overfold' : 'vs3bet-loose';
}

/** Grade one preflop hero action. Returns null when no chart applies. */
export function gradePreflop(c: HandCtx, index: number): Decision | null {
  const a = c.actions[index];
  const ans = ANSWER[a.type];
  if (!ans || c.hole.length !== 2) return null;
  const look = spotFor({ n: c.n, button: c.button, heroSeat: c.heroSeat, bb: c.bb, stackStart: c.stackStart[c.heroSeat], actions: c.actions.slice(0, index) });
  if (!look.spot) return null;
  const hand = handLabel(c.hole[0], c.hole[1]);
  // A limp from the SB is graded against the SB limp chart rather than the raise-or-fold one.
  const spot = look.spot.hero === 'SB' && (look.spot.kind === 'rfi' || look.spot.kind === 'rfi9') && ans === 'call' ? SPOT_BY_ID.get('bvb-SB')! : look.spot;
  const f = freqOf(spot, hand);
  // In an open-raise spot a "call" is a limp. In a call-the-all-in chart the calls are stored as its raise action.
  const open = spot.kind === 'rfi' || spot.kind === 'rfi9' || spot.kind === 'push';
  const g: Answer = spot.kind === 'callpush' && ans === 'call' ? 'raise' : ans;
  const v = open && ans === 'call' ? 'wrong' : grade(spot, hand, g);
  const name = (x: Answer) => (x === 'raise' ? (a.allIn || spot.raiseLabel !== 'All-in' ? spot.raiseLabel : `加注到 ${+((a.to ?? 0) / c.bb).toFixed(1)}BB`) : x === 'call' ? (open ? 'Limp' : spot.callLabel) : 'Fold');
  const chart = describe(spot, f);
  const did = `${spot.hero} 用 ${hand} ${name(g)}`;
  // The chart says all-in, and a small raise was made instead: the hand was right, the size was not.
  if (g === 'raise' && spot.raiseLabel === 'All-in' && !a.allIn && v !== 'wrong') {
    return { index, street: 'preflop', verdict: 'ok', title: did, detail: `这手牌该继续，但范围表是直接全下（${chart}）：筹码这么浅，小加注被再加注时已经弃不掉，不如一次全下。${look.caveat ? ` ${look.caveat}` : ''}`, spotId: spot.id, hand };
  }
  if (v === 'correct') return { index, street: 'preflop', verdict: 'good', title: `${did}`, detail: `符合范围表（${chart}）。`, spotId: spot.id, hand };
  if (v === 'mixed') return { index, street: 'preflop', verdict: 'ok', title: `${did}`, detail: `可以，但范围表主要是 ${chart}。`, spotId: spot.id, hand };
  return {
    index, street: 'preflop', verdict: 'mistake', title: `${did}`,
    detail: `范围表：${chart}。${whyLines(spot, hand)[0]}${look.caveat ? ` ${look.caveat}` : ''}`,
    leak: preflopLeak(spot.kind, g, f), spotId: spot.id, hand,
  };
}

function describe(spot: Spot, f: { raise: number; call: number; fold: number }): string {
  const parts: string[] = [];
  if (f.raise > 0.001) parts.push(`${spot.raiseLabel} ${pct(f.raise)}`);
  if (f.call > 0.001) parts.push(`${spot.callLabel} ${pct(f.call)}`);
  if (f.fold > 0.001) parts.push(`Fold ${pct(f.fold)}`);
  return parts.join(' · ');
}

/** Best guess at a villain's preflop range from the charts, as range text ('' = any two cards). */
export function villainRange(c: HandCtx, seat: number): string {
  if (c.n !== 6) return '';
  const pre = c.actions.filter((a) => a.street === 'preflop' && a.type !== 'post');
  const mine = pre.filter((a) => a.seat === seat);
  if (!mine.length) return '';
  const last = mine[mine.length - 1];
  const before = pre.slice(0, pre.indexOf(last));
  const look = spotFor({ n: c.n, button: c.button, heroSeat: seat, bb: c.bb, stackStart: c.stackStart[seat], actions: before });
  if (!look.spot) {
    // e.g. BB checking a limped pot, or a 4-bet pot: fall back to something sensible.
    const raises = before.filter((a) => a.type === 'raise').length;
    return raises >= 2 ? 'QQ+, AKs, AKo' : '';
  }
  const m = last.type === 'call' || last.type === 'check' ? look.spot.call : look.spot.raise;
  const text = rangeText(m);
  return text || rangeText(look.spot.raise);
}

/** Grade a postflop call or fold facing a bet. */
export function gradePostflop(c: HandCtx, index: number, samples = 3000): Decision | null {
  const a = c.actions[index];
  if (a.type !== 'call' && a.type !== 'fold') return null;
  if (c.hole.length !== 2) return null;
  const prev = c.actions.slice(0, index);
  const pot = prev.reduce((s, x) => s + x.amount, 0);
  const sameStreet = prev.filter((x) => x.street === a.street);
  const contrib = new Map<number, number>();
  for (const x of sameStreet) contrib.set(x.seat, (contrib.get(x.seat) ?? 0) + x.amount);
  const facing = Math.max(0, ...contrib.values());
  const heroIn = contrib.get(c.heroSeat) ?? 0;
  const heroLeft = c.stackStart[c.heroSeat] - prev.filter((x) => x.seat === c.heroSeat).reduce((s, x) => s + x.amount, 0);
  const toCall = a.type === 'call' ? a.amount : Math.min(facing - heroIn, heroLeft);
  if (toCall <= 0) return null;
  const need = toCall / (pot + toCall);

  const folded = new Set(prev.filter((x) => x.type === 'fold').map((x) => x.seat));
  const live = Array.from({ length: c.n }, (_, i) => i).filter((i) => i !== c.heroSeat && !folded.has(i) && prev.some((x) => x.seat === i));
  if (!live.length) return null;
  const board = c.board.slice(0, BOARD_AT[a.street]);
  let equity: number;
  try {
    const specs: PlayerSpec[] = [{ kind: 'cards', cards: c.hole }, ...live.map((s) => ({ kind: 'range' as const, text: villainRange(c, s) }))];
    equity = new EquityCalc(specs, board, samples).runAll().equity[0];
  } catch {
    // A range with no combos left after card removal: use random hands instead.
    equity = new EquityCalc([{ kind: 'cards', cards: c.hole }, ...live.map(() => ({ kind: 'range' as const, text: '' }))], board, samples).runAll().equity[0];
  }
  const margin = equity - need;
  const street = a.street;
  const hand = handLabel(c.hole[0], c.hole[1]);
  const priced = `需要 ${pct(need)} 胜率（跟 ${fmt(toCall, c.bb)} 赢 ${fmt(pot + toCall, c.bb)}），你对对手翻前范围约有 ${pct(equity)}`;
  const label = `${street === 'flop' ? 'Flop' : street === 'turn' ? 'Turn' : 'River'} ${a.type === 'call' ? 'Call' : 'Fold'}`;
  const implied = street === 'river' ? '' : '还有牌要发，隐含赔率可能补上一点差距。';
  if (a.type === 'call') {
    if (margin >= -0.03) return { index, street, verdict: 'good', title: `${label}（${hand}）`, detail: `${priced}，价格合适。`, equity, need };
    if (margin >= -0.1) return { index, street, verdict: 'ok', title: `${label}（${hand}）`, detail: `${priced}，略微不够。${implied}`, equity, need };
    return { index, street, verdict: 'mistake', title: `${label}（${hand}）`, detail: `${priced}，价格不够。`, leak: 'post-bad-call', equity, need };
  }
  if (margin <= 0.03) return { index, street, verdict: 'good', title: `${label}（${hand}）`, detail: `${priced}，弃牌合理。`, equity, need };
  if (margin <= 0.12) return { index, street, verdict: 'ok', title: `${label}（${hand}）`, detail: `${priced}。胜率略高于要求，但对手下注后范围通常更强，弃牌可以接受。`, equity, need };
  return { index, street, verdict: 'mistake', title: `${label}（${hand}）`, detail: `${priced}，胜率明显够，可能弃得太紧。（对手的下注会让他的范围比翻前更强，所以这条只是提醒。）`, leak: 'post-tight-fold', equity, need };
}

const fmt = (chips: number, bb: number) => `${+(chips / bb).toFixed(1)}BB`;

/** All gradable hero decisions in a hand, in order. Preflop is cheap; set postflop=false to skip equity runs. */
export function analyze(c: HandCtx, postflop = true): Decision[] {
  const out: Decision[] = [];
  c.actions.forEach((a, i) => {
    if (a.seat !== c.heroSeat || a.type === 'post') return;
    const d = a.street === 'preflop' ? gradePreflop(c, i) : postflop ? gradePostflop(c, i) ?? gradeBetCheck(c, i) : null;
    if (d) out.push(d);
  });
  return out;
}

// ---------------- Leak report ----------------

export interface RateRow { key: string; label: string; n: number; actual: number; expected: number }
export interface Report {
  hands: number;
  graded: number;
  good: number;
  ok: number;
  mistakes: number;
  leaks: { tag: LeakTag; count: number; examples: { handId: string; decision: Decision }[]; spotId?: string }[];
  /** Per position / spot family: how often you continued vs how often the chart would, for the same cards. */
  rates: { key: string; title: string; hint: string; rows: RateRow[] }[];
}

const POS_ORDER: Position[] = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];

export function buildReport(hands: HandRecord[], post: Map<string, Decision[]>): Report {
  let graded = 0, good = 0, ok = 0, mistakes = 0;
  const leakMap = new Map<LeakTag, { count: number; examples: { handId: string; decision: Decision }[]; spots: Map<string, number> }>();
  const fam = {
    open: new Map<string, RateRow>(),
    defend: new Map<string, RateRow>(),
    threeBet: new Map<string, RateRow>(),
    vs3bet: new Map<string, RateRow>(),
    iso: new Map<string, RateRow>(),
  };
  const bump = (m: Map<string, RateRow>, key: string, label: string, actual: number, expected: number) => {
    const r = m.get(key) ?? { key, label, n: 0, actual: 0, expected: 0 };
    r.n++; r.actual += actual; r.expected += expected;
    m.set(key, r);
  };

  for (const h of hands) {
    const c = ctxFromRecord(h);
    const ds = [...analyze(c, false), ...(post.get(h.id) ?? [])];
    for (const d of ds) {
      graded++;
      if (d.verdict === 'good') good++; else if (d.verdict === 'ok') ok++; else mistakes++;
      if (d.leak) {
        const e = leakMap.get(d.leak) ?? { count: 0, examples: [] as { handId: string; decision: Decision }[], spots: new Map<string, number>() };
        e.count++;
        e.examples.push({ handId: h.id, decision: d });
        if (d.spotId) e.spots.set(d.spotId, (e.spots.get(d.spotId) ?? 0) + 1);
        leakMap.set(d.leak, e);
      }
      // Frequencies vs chart, for the exact cards dealt.
      if (d.spotId && d.hand) {
        const spot = SPOT_BY_ID.get(d.spotId)!;
        const f = freqOf(spot, d.hand);
        const a = ANSWER[c.actions[d.index].type];
        const cont = a !== 'fold' ? 1 : 0;
        if (spot.kind === 'rfi' || spot.kind === 'rfi9') bump(fam.open, spot.hero, spot.hero, a === 'raise' ? 1 : 0, f.raise);
        else if (spot.kind === 'iso') bump(fam.iso, spot.hero, spot.hero, a === 'raise' ? 1 : 0, f.raise);
        else if (spot.kind === 'vsOpen') {
          bump(fam.defend, spot.hero, spot.hero, cont, f.raise + f.call);
          bump(fam.threeBet, spot.hero, spot.hero, a === 'raise' ? 1 : 0, f.raise);
        } else if (spot.kind === 'vs3bet') bump(fam.vs3bet, spot.hero, spot.hero, cont, f.raise + f.call);
      }
    }
  }
  const sortRows = (m: Map<string, RateRow>) => [...m.values()].sort((a, b) => POS_ORDER.indexOf(a.key as Position) - POS_ORDER.indexOf(b.key as Position));
  const leaks = [...leakMap.entries()]
    .map(([tag, e]) => ({
      tag, count: e.count, examples: e.examples.slice(-5).reverse(),
      spotId: [...e.spots.entries()].sort((a, b) => b[1] - a[1])[0]?.[0],
    }))
    .sort((a, b) => b.count - a.count);
  return {
    hands: hands.length, graded, good, ok, mistakes, leaks,
    rates: [
      { key: 'open', title: 'Open 率（前面都弃牌时）', hint: '你实际开池的比例 vs 范围表对你拿到的这些牌的开池比例', rows: sortRows(fam.open) },
      { key: 'defend', title: '面对 Open 继续率', hint: '跟注或 3Bet 的比例', rows: sortRows(fam.defend) },
      { key: 'threeBet', title: '3Bet 率', hint: '面对 Open 时 3Bet 的比例', rows: sortRows(fam.threeBet) },
      { key: 'vs3bet', title: '被 3Bet 后继续率', hint: '你开池被 3Bet 后，跟注或 4Bet 的比例', rows: sortRows(fam.vs3bet) },
      { key: 'iso', title: 'Iso Raise 率（前面有人 Limp）', hint: '面对 Limp 时加注的比例', rows: sortRows(fam.iso) },
    ],
  };
}

/** One family of rates summed over positions (number of spots, actual and chart-expected counts). */
export function rateTotal(r: Report, key: string): { n: number; actual: number; expected: number } {
  const rows = r.rates.find((g) => g.key === key)?.rows ?? [];
  return rows.reduce((t, x) => ({ n: t.n + x.n, actual: t.actual + x.actual, expected: t.expected + x.expected }), { n: 0, actual: 0, expected: 0 });
}

/** Postflop decisions only (the expensive part), for caching. */
export function analyzePostflop(h: HandRecord, samples = 2500): Decision[] {
  const c = ctxFromRecord(h);
  const out: Decision[] = [];
  c.actions.forEach((a, i) => {
    if (a.seat !== c.heroSeat || a.street === 'preflop') return;
    const d = gradePostflop(c, i, samples) ?? gradeBetCheck(c, i, Math.min(samples, 1500));
    if (d) out.push(d);
  });
  return out;
}

export { positionName };
