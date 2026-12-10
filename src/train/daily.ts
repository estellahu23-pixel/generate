import { cardsFor, loadDrillStats, nextQuestion, Question } from '../gto/drill';
import { DEPTH_KINDS, SpotKind, SPOT_BY_ID } from '../gto/ranges';
import { nextPQuestion, PQuestion, PType } from '../postflop/drills';
import { dayKey } from './log';
import type { MySpot } from '../coach/myhands';
import { resolveMine } from './record';
import { dropReview, ReviewItem } from './srs';

/*
 * A training session is a list of slots, built up front, turned into questions one at a time.
 * The daily session mixes: due reviews, the current stage's focus, the top leak from the coach, and variety.
 */

export type Why = 'review' | 'focus' | 'leak' | 'mix';
export type Slot = { why: 'review'; item: ReviewItem } | { why: Exclude<Why, 'review'>; key: string };
export type Asked =
  | { kind: 'range'; q: Question; reviewId?: string }
  | { kind: 'post'; q: PQuestion; reviewId?: string }
  | { kind: 'mine'; spot: MySpot; reviewId?: string };

export interface Session {
  day: string;
  title: string;
  daily: boolean;
  slots: Slot[];
  i: number;
  ok: number;
  added: number;
  current: Asked | null;
  /** The current question was answered (survives a reload). */
  answered?: boolean;
  /** Your choice on a 'mine' question, kept so a re-render shows the answer. */
  picked?: string;
  paused?: boolean;
}

type Rng = () => number;

export interface PlanInput { goal: number; due: ReviewItem[]; focus: string[]; leakSpot?: string; pool: string[] }

export function buildDailyPlan(p: PlanInput, rng: Rng = Math.random): Slot[] {
  const slots: Slot[] = [];
  // Reviews take up to half the session; the rest stay due for tomorrow.
  for (const item of p.due.slice(0, Math.ceil(p.goal / 2))) slots.push({ why: 'review', item });
  const left = () => p.goal - slots.length;
  if (p.leakSpot && SPOT_BY_ID.has(p.leakSpot)) for (let i = 0; i < Math.min(3, left()); i++) slots.push({ why: 'leak', key: `spot:${p.leakSpot}` });
  const nFocus = p.focus.length ? Math.ceil(left() * 0.6) : 0;
  for (let i = 0; i < nFocus; i++) slots.push({ why: 'focus', key: p.focus[i % p.focus.length] });
  const pool = p.pool.length ? p.pool : ['range:rfi', 'post:potodds', 'post:showdown'];
  while (left() > 0) slots.push({ why: 'mix', key: pool[Math.floor(rng() * pool.length)] });
  // Interleave: reviews first (they are the point), then a shuffle of the rest so topics alternate.
  const rev = slots.filter((s) => s.why === 'review');
  const rest = slots.filter((s) => s.why !== 'review');
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [...rev, ...rest];
}

export function focusPlan(keys: string[], n: number): Slot[] {
  return Array.from({ length: n }, (_, i) => ({ why: 'focus' as const, key: keys[i % keys.length] }));
}

export function newSession(title: string, slots: Slot[], daily: boolean): Session {
  return { day: dayKey(), title, daily, slots, i: 0, ok: 0, added: 0, current: null };
}

const ALL_KINDS: SpotKind[] = ['rfi', 'vsOpen', 'vs3bet', 'rfi9', 'iso', 'bvb', 'push', 'callpush'];

/** Turn a slot into a concrete question. */
export function ask(slot: Slot, rng: Rng = Math.random): Asked {
  if (slot.why === 'review') {
    const it = slot.item;
    if (it.kind === 'post') return { kind: 'post', q: it.q, reviewId: it.id };
    if (it.kind === 'mine') {
      const spot = resolveMine(it);
      if (spot) return { kind: 'mine', spot, reviewId: it.id };
      // The hand was deleted: drop the card and ask something else in its place.
      dropReview(it.id);
      return { kind: 'post', q: nextPQuestion(['potodds'], rng) };
    }
    const q = nextQuestion({ kinds: ALL_KINDS, pool: 'all', spotId: it.spotId }, loadDrillStats(), null, rng);
    // Same spot and hand; nextQuestion picks the hand at random, so set it and deal matching cards.
    return { kind: 'range', q: { ...q, hand: it.hand, cards: cardsFor(it.hand, rng) }, reviewId: it.id };
  }
  const [type, arg] = slot.key.split(':');
  if (type === 'post') return { kind: 'post', q: nextPQuestion([arg as PType], rng) };
  if (type === 'spot') return { kind: 'range', q: nextQuestion({ kinds: ALL_KINDS, pool: 'edge', spotId: arg }, loadDrillStats(), null, rng) };
  if (arg.startsWith('depth')) {
    const depth = Number(arg.slice(5)) as 40 | 200;
    return { kind: 'range', q: nextQuestion({ kinds: DEPTH_KINDS, pool: 'edge', depth }, loadDrillStats(), null, rng) };
  }
  return { kind: 'range', q: nextQuestion({ kinds: [arg as SpotKind], pool: 'edge' }, loadDrillStats(), null, rng) };
}

const SKEY = 'poker.session.v1';
export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SKEY) || 'null') as Session | null;
    // A daily session from an earlier day is stale.
    if (!s || !Array.isArray(s.slots) || (s.daily && s.day !== dayKey())) return null;
    return s;
  } catch {
    return null;
  }
}
export const saveSession = (s: Session | null) => (s ? localStorage.setItem(SKEY, JSON.stringify(s)) : localStorage.removeItem(SKEY));

export const KEY_NAMES: Record<string, string> = {
  'range:rfi': 'Open 开池', 'range:vsOpen': '面对 Open', 'range:vs3bet': '面对 3Bet',
  'range:rfi9': '9 人桌 Open', 'range:iso': '面对 Limp', 'range:bvb': '盲注对抗', 'range:push': '短筹码全下', 'range:callpush': '面对全下', 'range:depth40': '40BB 翻前', 'range:depth200': '200BB 翻前',
  'post:position': '位置', 'post:showdown': '谁赢', 'post:nuts': '找 Nuts', 'post:outs': '数 Outs', 'post:rule24': '2/4 法则',
  'post:potodds': 'Pot Odds', 'post:mdf': 'MDF', 'post:bluff': '诈唬比例', 'post:callfold': '跟还是弃', 'post:board': '牌面优势',
  'post:riversize': '河牌下注尺寸', 'post:equity': '胜率直觉', 'post:cbet': '翻牌 C-bet', 'post:vscbet': '面对 C-bet', 'post:exploit': '对手调整',
  'post:turncard': '转牌好坏', 'post:barrel': '转牌第二枪', 'post:vsbarrel': '面对第二枪',
  'mine': '自己手牌的错题', 'post:handname': '认牌型', 'post:draw': '认听牌', 'post:oppread': '认对手', 'post:readrange': '读范围',
};
