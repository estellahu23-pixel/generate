import type { Position, Spot } from './ranges';

/*
 * 40BB and 200BB versions of the 6-max Open / facing-Open / facing-3Bet charts.
 *
 * They are derived from the 100BB charts by the standard depth adjustments, hand class by hand class,
 * not solved separately; the notes say so. What changes with depth:
 *
 *  40BB  - Opens get smaller (2.2BB) and a bit tighter: small pairs and suited connectors need deep
 *          stacks to pay off when they hit, so they lose value; high cards hold up.
 *        - A 3Bet leaves too little behind to fold to a 4Bet, so re-raising means all-in (3Bet jam).
 *          Value hands jam; the 100BB 3Bet bluffs mostly fold (A5s-type hands keep a little).
 *          Flatting is tighter, speculative hands most of all.
 *        - Facing a 3Bet it is 4Bet all-in or fold, with a few calls in position.
 *  200BB - Speculative hands (small pairs, suited connectors and gappers, suited aces) gain: when they
 *          make a big hand they can win a big pot. Offsuit broadways that make second-best one pair
 *          (KJo, QJo, ATo) lose, from early position most.
 *        - 3Bets get more polar: the very top for value, suited blockers as bluffs; JJ, TT and AQ flat more.
 *        - 4Bets are only KK+ and AK with a few bluffs; many more hands call a 3Bet in position.
 */

export type Depth = 40 | 200;
export const DEPTHS: Depth[] = [40, 200];

const RANKS = '23456789TJQKA';
interface H { pair: boolean; hi: number; lo: number; s: boolean }
function parse(h: string): H {
  const hi = RANKS.indexOf(h[0]), lo = RANKS.indexOf(h[1]);
  return { pair: hi === lo, hi, lo, s: h[2] === 's' };
}
const A = 12, K = 11, Q = 10, J = 9, T = 8;

const premium = (x: H) => (x.pair && x.hi >= Q) || (x.hi === A && x.lo === K);
const smallPair = (x: H) => x.pair && x.hi <= 3; // 22-55
const midPair = (x: H) => x.pair && x.hi >= 4 && x.hi <= 7; // 66-99
/** Suited connectors and one-gappers below T9s/T8s, plus small suited kings and queens. */
const suitedSpec = (x: H) => x.s && ((x.hi <= T && x.hi - x.lo <= 2) || ((x.hi === K || x.hi === Q) && x.lo <= 6));
const wheelAce = (x: H) => x.s && x.hi === A && x.lo <= 3; // A2s-A5s
const suitedAce = (x: H) => x.s && x.hi === A;
/** Offsuit hands that mostly make one pair with a so-so kicker: ATo-, KJo-, QJo, JTo. */
const offDominated = (x: H) => !x.s && !x.pair && x.lo >= T - 1 && !(x.hi === A && x.lo >= Q) && !(x.hi === K && x.lo === Q);
const early = (p: Position) => p === 'UTG' || p === 'HJ';

const get = (m: Map<string, number>, h: string) => m.get(h) ?? 0;
const clamp = (x: number) => Math.max(0, Math.min(1, Math.round(x * 20) / 20));

function make(base: Spot, depth: Depth, raise: Map<string, number>, call: Map<string, number>, extra: Partial<Spot>): Spot {
  // Never more than 100% between the two actions.
  for (const [h, r] of raise) {
    const c = get(call, h);
    if (r + c > 1) call.set(h, clamp(1 - r));
  }
  const clean = (m: Map<string, number>) => new Map([...m].filter(([, w]) => w > 0));
  return { ...base, id: `${base.id}@${depth}`, depth, raise: clean(raise), call: clean(call), ...extra } as Spot;
}

const NOTE = '由 100BB 的表按常见的筹码深度调整推出来的近似范围，不是单独解出来的 Solver 结果。';

function rfi40(b: Spot, hands: string[]): Spot {
  const raise = new Map<string, number>();
  for (const h of hands) {
    const x = parse(h);
    let m = 1;
    if (smallPair(x) || suitedSpec(x)) m = early(b.hero) ? 0.4 : 0.6;
    raise.set(h, clamp(get(b.raise, h) * m));
  }
  return make(b, 40, raise, new Map(), {
    title: `${b.hero} Open（40BB，前面全部 Fold）`,
    sizing: b.hero === 'SB' ? 'Raise 到 2.5–3BB' : 'Raise 到 2–2.2BB（筹码浅，小尺寸就够）',
    note: `40BB 时开池用小尺寸、范围略紧：小对子和同花连张要靠中大牌后赢大底池，筹码浅了这样的机会少；大牌（A、K 带好踢脚）相对更值钱。${NOTE}`,
  });
}

function vsOpen40(b: Spot, hands: string[]): Spot {
  const raise = new Map<string, number>(), call = new Map<string, number>();
  const bb = b.hero === 'BB';
  const late = b.villain === 'CO' || b.villain === 'BTN' || b.villain === 'SB';
  for (const h of hands) {
    const x = parse(h);
    const r100 = get(b.raise, h), c100 = get(b.call, h), cont = r100 + c100;
    if (cont <= 0) continue;
    let jam = 0;
    if (premium(x) || (x.pair && x.hi >= T - 0)) jam = 1; // TT+, AK
    else if (midPair(x)) jam = late ? 0.6 : 0.3;
    else if (x.hi === A && x.lo === Q) jam = 1;
    else if ((x.hi === A && x.lo >= T && x.s) || (x.hi === K && x.lo === Q && x.s)) jam = late ? 0.6 : 0.3;
    else if (x.hi === A && x.lo === J) jam = late ? 0.4 : 0;
    else if (wheelAce(x)) jam = Math.min(r100, 0.5);
    jam = Math.min(cont, jam);
    let m = offDominated(x) ? 0.5 : smallPair(x) || suitedSpec(x) ? 0.3 : 0.8;
    if (bb) m = Math.min(1, m * 1.4);
    raise.set(h, clamp(jam));
    call.set(h, clamp(Math.max(0, Math.min(c100, cont - jam)) * m));
  }
  return make(b, 40, raise, call, {
    title: `${b.hero} 面对 ${b.villain} Open（40BB）`,
    raiseLabel: 'All-in',
    sizing: '再加注就直接全下（3Bet Jam）：40BB 时 3Bet 到 9–10BB 后，被 4Bet 已经弃不掉，不如直接全下，逼对手用整个筹码做决定',
    note: `40BB 时 3Bet 等于全下：拿价值的牌（TT+、AQ+，对后位开池再宽一点）全下；100BB 时用来 3Bet 诈唬的牌大多改成弃牌，A5s 这类保留一点。平跟更紧，小对子、同花连张筹码不够深，很少值得跟。${NOTE}`,
  });
}

function vs3bet40(b: Spot, hands: string[]): Spot {
  const raise = new Map<string, number>(), call = new Map<string, number>();
  const ip = b.hero === 'CO' || b.hero === 'BTN';
  for (const h of hands) {
    const x = parse(h);
    const r100 = get(b.raise, h), c100 = get(b.call, h), cont = r100 + c100;
    if (cont <= 0) continue;
    let jam = 0;
    if (premium(x) || (x.pair && x.hi >= T)) jam = 1;
    else if (x.hi === A && x.lo === Q) jam = x.s ? 1 : 0.6;
    else if (x.pair && x.hi >= 6) jam = 0.5; // 88-99
    else if (x.hi === A && x.lo === J && x.s) jam = 0.5;
    else if (wheelAce(x)) jam = 0.3;
    jam = Math.min(cont, Math.max(jam, 0));
    raise.set(h, clamp(jam));
    call.set(h, clamp(Math.max(0, Math.min(c100, cont - jam)) * (ip ? 0.4 : 0.2)));
  }
  return make(b, 40, raise, call, {
    title: `${b.hero} Open 后被 3Bet（40BB）`,
    raiseLabel: 'All-in',
    sizing: '再加注就直接全下（4Bet Jam）；跟注只在有位置时用少量牌',
    note: `40BB 被 3Bet 后，剩下的筹码大约只有底池的 2 倍，基本是全下或弃牌：TT+、AQ+ 全下，88–99 和 AJs 一部分全下，其余大多弃掉。没位置时尽量不要只跟注。${NOTE}`,
  });
}

function rfi200(b: Spot, hands: string[]): Spot {
  const raise = new Map<string, number>();
  const lateP = !early(b.hero);
  for (const h of hands) {
    const x = parse(h);
    let w = get(b.raise, h);
    if (smallPair(x) || suitedSpec(x) || suitedAce(x)) w = Math.max(w * 1.3, lateP && (smallPair(x) || (suitedSpec(x) && x.hi - x.lo <= 1)) ? 0.5 : 0);
    else if (offDominated(x) && early(b.hero)) w *= 0.6;
    raise.set(h, clamp(w));
  }
  return make(b, 200, raise, new Map(), {
    title: `${b.hero} Open（200BB，前面全部 Fold）`,
    sizing: b.hero === 'SB' ? 'Raise 到 3–3.5BB' : 'Raise 到 2.5–3BB',
    note: `200BB 时能做成大牌的牌更值钱（小对子中 Set、同花连张中顺子或同花，可能赢到对手整个筹码），开得更多；ATo、KJo 这类常常只做成一对、又容易被更好的同类牌压制的牌，在前位要少开。${NOTE}`,
  });
}

function vsOpen200(b: Spot, hands: string[]): Spot {
  const raise = new Map<string, number>(), call = new Map<string, number>();
  const sbCold = b.hero === 'SB';
  for (const h of hands) {
    const x = parse(h);
    const r100 = get(b.raise, h), c100 = get(b.call, h);
    let r = r100, c = c100;
    if (!premium(x) && (x.pair && x.hi >= J - 1 || (x.hi === A && x.lo === Q))) {
      // JJ, TT, AQ: 3Bet less, flat more (except the SB, which still 3Bets or folds).
      if (!sbCold) { c += r * 0.5; r *= 0.5; }
    }
    if ((smallPair(x) || suitedSpec(x)) && r100 + c100 > 0 && !sbCold) c = Math.max(c, Math.min(1 - r, (r100 + c100) * 1.3));
    else if ((smallPair(x) || (suitedSpec(x) && x.hi - x.lo <= 1)) && r100 + c100 === 0 && (b.hero === 'BTN' || b.hero === 'BB')) c = 0.4;
    if (offDominated(x)) c *= 0.6;
    raise.set(h, clamp(r));
    call.set(h, clamp(c));
  }
  return make(b, 200, raise, call, {
    title: `${b.hero} 面对 ${b.villain} Open（200BB）`,
    sizing: '3Bet 比 100BB 时略大（有位置约 3.5 倍，没位置约 4.5 倍），因为后面的筹码多，不想让对手便宜地跟进来',
    note: `200BB 时 3Bet 范围更两极：QQ+、AK 拿价值，同花小 A、同花连张这类当诈唬；JJ、TT、AQ 更多是平跟。小对子、同花连张更值得跟注看翻牌（中了能赢大底池）；KJo、QJo 这类要少跟。${NOTE}`,
  });
}

function vs3bet200(b: Spot, hands: string[]): Spot {
  const raise = new Map<string, number>(), call = new Map<string, number>();
  const ip = b.hero === 'CO' || b.hero === 'BTN';
  for (const h of hands) {
    const x = parse(h);
    const r100 = get(b.raise, h), c100 = get(b.call, h), cont = r100 + c100;
    let r = 0;
    if ((x.pair && x.hi >= K) || (x.hi === A && x.lo === K && x.s)) r = 1;
    else if (x.hi === A && x.lo === K) r = 0.5;
    else if (x.pair && x.hi === Q) r = 0.3;
    else if (wheelAce(x) && r100 > 0) r = Math.min(r100, 0.5);
    r = Math.min(Math.max(cont, r > 0.9 ? 1 : 0), r);
    let c = Math.max(0, cont - r);
    if (x.pair || suitedSpec(x) || (x.s && x.hi >= T)) c = Math.min(1 - r, c * (ip ? 1.3 : 1.1) + (x.pair && x.hi >= 3 && cont === 0 && ip ? 0.5 : 0));
    else if (!x.s) c *= 0.5;
    raise.set(h, clamp(r));
    call.set(h, clamp(c));
  }
  return make(b, 200, raise, call, {
    title: `${b.hero} Open 后被 3Bet（200BB）`,
    sizing: '4Bet 到约 2.5 倍（比 100BB 稍大）；有位置时多跟注',
    note: `200BB 被 3Bet：4Bet 只用 KK+、AK 和少量 A5s 类诈唬，QQ 大多跟注；对子和同花牌跟注看翻牌更好（有位置时尤其如此）；AQo、AJo、KQo 这类不同花大牌被压制的风险大，多弃掉。${NOTE}`,
  });
}

/** The 40BB and 200BB charts, built from the 100BB 6-max charts. */
export function depthSpots(base: Spot[], hands: string[]): Spot[] {
  const out: Spot[] = [];
  for (const b of base) {
    if (b.kind === 'rfi') out.push(rfi40(b, hands), rfi200(b, hands));
    else if (b.kind === 'vsOpen') out.push(vsOpen40(b, hands), vsOpen200(b, hands));
    else if (b.kind === 'vs3bet') out.push(vs3bet40(b, hands), vs3bet200(b, hands));
  }
  return out;
}

/** Which chart depth fits a stack (in BB): 40 for roughly 28-60BB, 200 for 150BB and deeper, else 100. */
export function depthFor(stackBB: number): Depth | 100 {
  if (stackBB >= 150) return 200;
  if (stackBB > 22 && stackBB <= 60) return 40;
  return 100;
}

/** One line on what the stack depth does to this hand in this chart, for the drill and coach explanations. */
export function depthLine(spot: Spot, hand: string): string | null {
  if (!spot.depth) return null;
  const x = parse(hand);
  const spec = smallPair(x) || suitedSpec(x);
  if (spot.depth === 40) {
    if (spot.kind !== 'rfi' && (premium(x) || (x.pair && x.hi >= T) || (x.hi === A && x.lo === Q))) return '40BB 时再加注就直接全下：这手够强，全下拿价值。';
    if (spec) return '40BB 时小对子、同花连张价值下降：它们靠偶尔中大牌赢大底池，筹码浅了，中了也赢不到多少。';
    if (spot.kind === 'vsOpen' && wheelAce(x)) return '40BB 时 3Bet 诈唬变成全下诈唬，代价大得多，只保留一小部分 A5s 这类牌。';
    return spot.kind === 'rfi' ? '40BB 时开池用小尺寸（2–2.2BB），范围比 100BB 略紧。' : '40BB 时再加注就是全下，平跟也更紧。';
  }
  if (spec || suitedAce(x)) return '200BB 时能做成大牌的牌更值钱：中了 Set、顺子或同花，可能赢到对手整个筹码。';
  if (offDominated(x)) return '200BB 时这类不同花牌常常只做成一对，又容易被同类更好的牌压制，比 100BB 少玩。';
  if (!premium(x) && ((x.pair && x.hi >= T) || (x.hi === A && x.lo === Q))) return '200BB 时 JJ、TT、AQ 这类牌更多平跟：3Bet 后被 4Bet 时很难打。';
  return '200BB 时 3Bet、4Bet 范围更两极：最强的牌拿价值，同花小 A 这类当诈唬。';
}
