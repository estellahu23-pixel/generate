import { Card } from '../engine/cards';
import { LoggedAction, Street } from '../engine/game';
import { Answer, grade } from '../gto/drill';
import { whyLines } from '../gto/explain';
import { SPOT_BY_ID } from '../gto/ranges';
import type { HandRecord } from '../storage';
import { analyze, ctxFromRecord, Decision } from './coach';

/*
 * 用我的牌出题: every decision the coach marked as a mistake in your own hands, stopped at that
 * moment and asked again. Preflop answers are graded against the chart, postflop call/fold
 * against your equity and the price, bet-or-check against the rough value of each option, the same
 * way the coach graded them.
 */

export type Choice = 'fold' | 'call' | 'raise' | 'check' | 'bet33' | 'bet75';
export interface MySpot {
  id: string;
  hand: HandRecord;
  d: Decision;
  street: Street;
  hole: Card[];
  board: Card[];
  pos: string;
  /** What happened before the decision, one line per street. */
  context: string[];
  pot: number;
  toCall: number;
  options: { key: Choice; label: string }[];
  correct: Choice[];
  /** Nearly as good: counts as right. */
  accept: Choice[];
  actual: Choice;
  explain: string[];
}

const BOARD_AT: Record<Street, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };
const SN: Record<Street, string> = { preflop: '翻前', flop: 'Flop', turn: 'Turn', river: 'River' };
const bbs = (chips: number, bb: number) => `${+(chips / bb).toFixed(1)}BB`;

function actionText(a: LoggedAction, h: HandRecord): string {
  const who = a.seat === h.heroSeat ? '你' : h.players[a.seat].position;
  switch (a.type) {
    case 'fold': return `${who} Fold`;
    case 'check': return `${who} Check`;
    case 'call': return `${who} Call ${bbs(a.amount, h.bb)}`;
    case 'bet': return `${who} 下注 ${bbs(a.to ?? a.amount, h.bb)}`;
    case 'raise': return `${who} 加注到 ${bbs(a.to ?? a.amount, h.bb)}`;
    default: return '';
  }
}

/** The action before index, by street; runs of folds are grouped so a 9-handed hand stays short. */
function contextLines(h: HandRecord, index: number): string[] {
  const out: string[] = [];
  const prev = h.actions.slice(0, index).filter((a) => a.type !== 'post');
  for (const st of ['preflop', 'flop', 'turn', 'river'] as Street[]) {
    const acts = prev.filter((a) => a.street === st);
    if (!acts.length) continue;
    const parts: string[] = [];
    let folds: string[] = [];
    const flush = () => { if (folds.length) parts.push(`${folds.join('、')} Fold`); folds = []; };
    for (const a of acts) {
      if (a.type === 'fold') { folds.push(a.seat === h.heroSeat ? '你' : h.players[a.seat].position); continue; }
      flush();
      parts.push(actionText(a, h));
    }
    flush();
    out.push(`${SN[st]}：${parts.join('，')}`);
  }
  return out;
}

const ANS: Partial<Record<LoggedAction['type'], Choice>> = { fold: 'fold', call: 'call', check: 'call', raise: 'raise', bet: 'raise' };

/** Turn one coach decision into a question, or null when it cannot be asked again cleanly. */
export function spotFrom(h: HandRecord, d: Decision): MySpot | null {
  const a = h.actions[d.index];
  const actual = ANS[a.type];
  const hole = h.players[h.heroSeat].hole;
  if (!actual || hole.length !== 2) return null;
  const prev = h.actions.slice(0, d.index);
  const pot = prev.reduce((s, x) => s + x.amount, 0);
  const put = new Map<number, number>();
  for (const x of prev.filter((x) => x.street === a.street)) put.set(x.seat, (put.get(x.seat) ?? 0) + x.amount);
  const toCall = Math.max(0, Math.max(0, ...put.values()) - (put.get(h.heroSeat) ?? 0));
  const base = {
    id: `${h.id}:${d.index}`, hand: h, d, street: a.street, hole, board: h.board.slice(0, BOARD_AT[a.street]),
    pos: h.players[h.heroSeat].position, context: contextLines(h, d.index), pot, toCall, actual,
  };

  if (a.street === 'preflop') {
    const spot = d.spotId ? SPOT_BY_ID.get(d.spotId) : undefined;
    if (!spot || !d.hand) return null;
    const open = spot.kind === 'rfi' || spot.kind === 'rfi9' || spot.kind === 'push';
    // Facing an all-in there is nothing to raise: Fold or Call (the chart keeps its calls as the raise action).
    const cp = spot.kind === 'callpush';
    const options: MySpot['options'] = cp
      ? [{ key: 'fold', label: 'Fold' }, { key: 'call', label: 'Call' }]
      : [
        { key: 'fold', label: 'Fold' },
        { key: 'call', label: open ? 'Limp' : spot.callLabel },
        { key: 'raise', label: spot.raiseLabel },
      ];
    const verdict = (c: Choice) => (open && c === 'call' ? 'wrong' : grade(spot, d.hand!, (cp && c === 'call' ? 'raise' : c) as Answer));
    const correct = options.map((o) => o.key).filter((k) => verdict(k) === 'correct');
    const accept = options.map((o) => o.key).filter((k) => verdict(k) === 'mixed');
    if (!correct.length) return null;
    return { ...base, options, correct, accept, explain: [d.detail.split('。')[0] + '。', ...whyLines(spot, d.hand)] };
  }

  if (d.bets) {
    const { options: bo, pot: p } = d.bets;
    const best = Math.max(...bo.map((o) => o.ev));
    const correct = bo.filter((o) => o.ev === best).map((o) => o.key as Choice);
    const accept = bo.filter((o) => o.ev !== best && best - o.ev <= 0.05 * p).map((o) => o.key as Choice);
    const actual = d.bets.chose as Choice;
    // A size mistake that rounds onto the best canonical size cannot be asked again cleanly.
    if (correct.includes(actual) || accept.includes(actual)) return null;
    return {
      ...base, actual, correct, accept,
      options: bo.map((o) => ({ key: o.key as Choice, label: o.key === 'check' ? 'Check' : `Bet ${bbs(o.bet, h.bb)}（${o.key === 'bet33' ? '1/3' : '3/4'} 池）` })),
      explain: d.detail.split(/(?<=。)/).filter((x) => x.trim()),
    };
  }

  if (d.equity === undefined || d.need === undefined || toCall <= 0) return null;
  const margin = d.equity - d.need;
  const correct: Choice[] = [margin >= 0 ? 'call' : 'fold'];
  const accept: Choice[] = Math.abs(margin) <= 0.03 ? [margin >= 0 ? 'fold' : 'call'] : [];
  return {
    ...base,
    options: [{ key: 'fold', label: 'Fold' }, { key: 'call', label: `Call ${bbs(toCall, h.bb)}` }],
    correct, accept,
    explain: [d.detail],
  };
}

/** Every graded decision of a hand, preflop (cheap) plus the postflop ones given, in order. */
export function allDecisions(h: HandRecord, post: Decision[] = []): Decision[] {
  return [...analyze(ctxFromRecord(h), false), ...post].sort((a, b) => a.index - b.index);
}

export const isRight = (s: MySpot, c: Choice) => s.correct.includes(c) || s.accept.includes(c);

/** All the mistakes in these hands that can be asked again, newest hand first. */
export function collectSpots(hands: HandRecord[], decisions: (h: HandRecord) => Decision[]): MySpot[] {
  const out: MySpot[] = [];
  for (const h of [...hands].reverse()) {
    for (const d of decisions(h)) {
      if (d.verdict !== 'mistake') continue;
      const s = spotFrom(h, d);
      if (s) out.push(s);
    }
  }
  return out;
}

// ---------------- Progress ----------------

/**
 * Counters and the last result only, so two devices merge cleanly (counts add up).
 * `carded`: the spot has been put in the review deck once, so it is not added again after it is learned.
 */
export interface SpotProgress { right: number; wrong: number; lastOk: boolean; carded?: boolean }
const KEY = 'poker.mySpots.v1';
export function loadProgress(): Record<string, SpotProgress> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
export function saveProgress(p: Record<string, SpotProgress>) { localStorage.setItem(KEY, JSON.stringify(p)); }
/** A mistake counts as fixed after two right answers, the latest one right. */
export const isFixed = (p?: SpotProgress) => !!p && p.right >= 2 && p.lastOk;
