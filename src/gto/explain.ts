import { depthLine } from './depth';
import { RANKS } from '../engine/cards';
import { callEV, pushEV } from './pushfold';
import { behindOf, freqOf, Freq, Spot, spotTotals } from './ranges';

/*
 * Plain-language reasons behind a chart decision. Three angles, all derived from the chart itself
 * or from simple facts about the hand, never invented numbers:
 *   1. where the hand sits in its family (e.g. suited one-gappers) relative to the range boundary;
 *   2. what this kind of hand is good or bad at;
 *   3. what the position and the action so far mean for how wide to play.
 */

type Fam = { name: string; hands: string[] }; // strongest first

const label = (hi: number, lo: number, suited: boolean) =>
  hi === lo ? `${RANKS[hi]}${RANKS[lo]}` : `${RANKS[hi]}${RANKS[lo]}${suited ? 's' : 'o'}`;

export function parseHand(h: string) {
  const hi = RANKS.indexOf(h[0]), lo = RANKS.indexOf(h[1]);
  return { hi, lo, pair: hi === lo, suited: h[2] === 's', gap: hi - lo - 1 };
}

const RANK_CN: Record<string, string> = { A: 'A', K: 'K', Q: 'Q', J: 'J', T: '10' };
const rn = (i: number) => RANK_CN[RANKS[i]] ?? RANKS[i];

export function familyOf(hand: string): Fam {
  const { hi, lo, pair, suited, gap } = parseHand(hand);
  if (pair) return { name: '口袋对子', hands: Array.from({ length: 13 }, (_, i) => label(12 - i, 12 - i, false)) };
  // Small/medium suited connectors and gappers are played for straights and flushes, so compare along the diagonal.
  if (suited && gap <= 2 && hi <= 8) {
    const names = ['同花连张（如 98s、76s）', '同花隔一张（如 97s、86s）', '同花隔两张（如 96s、85s）'];
    const hands: string[] = [];
    for (let h = 12; h - gap - 1 >= 0; h--) hands.push(label(h, h - gap - 1, true));
    return { name: names[gap], hands };
  }
  // Otherwise: same top card and suitedness, kicker going down.
  const hands: string[] = [];
  for (let k = hi - 1; k >= 0; k--) hands.push(label(hi, k, suited));
  void lo;
  return { name: `${rn(hi)} 带${suited ? '同花' : '不同花'}踢脚的牌（${RANKS[hi]}x${suited ? 's' : 'o'}）`, hands };
}

const cont = (f: Freq) => f.raise + f.call;
const bestOf = (f: Freq): keyof Freq => (f.raise >= f.call && f.raise >= f.fold ? 'raise' : f.call >= f.fold ? 'call' : 'fold');
const pct = (x: number) => `${Math.round(x * 100)}%`;

function familyLine(spot: Spot, hand: string): string | null {
  const fam = familyOf(hand);
  const f = freqOf(spot, hand);
  const playing = fam.hands.filter((h) => cont(freqOf(spot, h)) >= 0.5);
  const idx = fam.hands.indexOf(hand);
  const weakest = [...fam.hands].reverse().find((h) => cont(freqOf(spot, h)) >= 0.5);
  if (bestOf(f) === 'fold') {
    if (!playing.length) return `同类的${fam.name}在这个场景全部弃掉。`;
    const above = fam.hands.slice(0, idx).reverse().find((h) => cont(freqOf(spot, h)) >= 0.5);
    if (!above) return `同类的${fam.name}里，这个场景玩的是 ${playing.slice(0, 3).join('、')} 这些，${hand} 不在其中。`;
    const mixed = cont(f) > 0.05 ? `（${hand} 偶尔也玩，约 ${pct(cont(f))}）` : '';
    const steps = idx - fam.hands.indexOf(above);
    const between = fam.hands.slice(fam.hands.indexOf(above) + 1, idx);
    return steps === 1
      ? `同类的${fam.name}，这个场景只玩到 ${above}，${hand} 比它低一档，刚好在线下面${mixed}。`
      : `同类的${fam.name}，这个场景只玩到 ${above}，中间的 ${between.join('、')} 都已经弃了，${hand} 更弱${mixed}。`;
  }
  if (weakest && weakest !== hand && fam.hands.indexOf(weakest) > idx) {
    return `同类的${fam.name}，这个场景一直玩到 ${weakest}，${hand} 在范围里面。`;
  }
  return `${hand} 是同类的${fam.name}里还在范围内最弱的一手，属于边缘牌。`;
}

function handLine(hand: string): string {
  const { hi, lo, pair, suited, gap } = parseHand(hand);
  const T = 8, J = 9, A = 12;
  if (pair) {
    if (hi >= 10) return '大对子翻牌前就领先绝大多数手牌，要加注拿价值，不能让别人便宜看牌。';
    if (hi >= 7) return '中对子有一定摊牌价值，但 Flop 经常出现高牌，打得太大会被压制；主要靠位置和中 Set。';
    return '小对子主要靠中三条（Set）赚钱，Flop 中 Set 的概率只有约 12%，没中就很难继续，所以需要便宜入池、后手筹码深。';
  }
  if (hi === A && suited && lo <= 3) return '同花 A 带小牌有坚果同花和轮子顺（A-5）的潜力，A 还能阻断对手的 AA、AK，所以经常被用来 3Bet 诈唬。';
  if (hi === A && !suited && lo <= 7) return 'A 带小踢脚的不同花牌，中了 A 也常被 AK、AQ 这类更大踢脚压制（Domination），又没有同花潜力。';
  if (lo >= T) return suited ? '两张大牌又同花，中顶对时踢脚好，还有同花和顺子潜力，是很强的起手牌。' : '两张大牌，中顶对时踢脚好；不同花少了同花潜力，比同花版本弱一些。';
  if (hi >= J && !suited) return `${rn(hi)} 带小踢脚的不同花牌，中了 ${rn(hi)} 也常输给踢脚更大的同类牌（Domination），是最容易亏钱的一类牌。`;
  if (hi >= J && suited) return `同花让它多了约 3% 的胜率和成同花的可能，但踢脚小，中了 ${rn(hi)} 也怕被压制。`;
  if (suited && gap <= 2) return '同花连张/隔张的价值在于成顺子和同花的潜力，但翻牌前大多是空气，适合在有位置、底池便宜、筹码深的时候玩。';
  if (suited) return '同花但两张牌离得远，顺子潜力小，主要靠同花，整体偏弱。';
  return '不同花、不连张，成大牌的潜力很小，一般直接弃掉。';
}

const BEHIND: Record<string, number> = { UTG: 5, HJ: 4, CO: 3, BTN: 2, SB: 1 };
const BEHIND9: Record<string, number> = { UTG: 8, 'UTG+1': 7, 'UTG+2': 6, LJ: 5, HJ: 4, CO: 3, BTN: 2, SB: 1 };

function contextLine(spot: Spot): string {
  const t = spotTotals(spot);
  if (spot.kind === 'rfi9') {
    const n = BEHIND9[spot.hero];
    if (spot.hero === 'SB') return `SB 只需要打过 BB 一个人，范围很宽（约 ${pct(1 - t.fold)} 的牌），但翻牌后永远没有位置。`;
    return `9 人桌 ${spot.hero} 后面还有 ${n} 个人没说话，${n >= 6 ? '比 6 人桌的 UTG 还多，有人拿到大牌的机会更大，范围要比 6 人桌更紧' : n >= 4 ? '范围和 6 人桌同名位置差不多' : '只剩后位和盲注，偷盲很划算，范围可以很宽'}（这张表大约开 ${pct(1 - t.fold)} 的牌）。线下对手跟注偏多、诈唬偏少，开池范围以有价值的牌为主。`;
  }
  if (spot.kind === 'bvb') {
    if (spot.hero === 'BB') return `SB Limp 后只剩你们两个人，而且你翻牌后有位置。你可以免费看 Flop，所以永远不弃牌；大约 ${pct(t.raise)} 的牌加注（强牌拿价值，加一些很难打的弱牌当诈唬），其余 Check。`;
    return `只剩 BB 一个人，Limp 只要补 0.5BB，所以 SB 能玩约 ${pct(1 - t.fold)} 的牌：最强的和一部分很难打的弱牌 Raise（约 ${pct(t.raise)}），中间的牌 Limp（约 ${pct(t.call)}），这样 BB 很难针对你。`;
  }
  if (spot.kind === 'iso') {
    if (spot.hero === 'BB') return `你已经投了 1BB，可以免费看 Flop，所以不该弃牌。翻牌后没有位置，只用强牌（约 ${pct(t.raise)}）加注，把底池做大。`;
    return `Limper 的范围通常很弱（强牌一般会加注），Iso Raise 能把他隔离成单挑、拿到主动权，还常常直接赢下底池；能玩但不够强的牌跟着 Limp 便宜看 Flop。这张表大约 Iso Raise ${pct(t.raise)}、${spot.callLabel} ${pct(t.call)}。`;
  }
  if (spot.kind === 'rfi') {
    const n = BEHIND[spot.hero];
    if (spot.hero === 'SB') return `SB 只需要打过 BB 一个人，所以范围很宽（约 ${pct(1 - t.fold)} 的牌）；但翻牌后永远没有位置。`;
    return `${spot.hero} 后面还有 ${n} 个人没说话，${n >= 4 ? '有人拿到强牌 3Bet、或者你翻牌后没位置的机会很大，所以范围要紧' : n === 3 ? '范围可以比前位宽一些' : '只剩盲注，偷盲很划算，范围可以很宽'}（这张表大约开 ${pct(1 - t.fold)} 的牌）。`;
  }
  if (spot.kind === 'vsOpen') {
    const early = spot.villain === 'UTG' || spot.villain === 'HJ';
    const parts: string[] = [];
    parts.push(`${spot.villain} 的开池范围${early ? '很紧，你需要更强的牌才能继续' : '比较宽，可以用更多牌反击或防守'}`);
    if (spot.hero === 'BB') parts.push('你在 BB 已经投入 1BB，补一点就能看 Flop，价格好，所以防守范围比其他位置宽；但翻牌后没有位置');
    else if (spot.hero === 'SB') parts.push('SB 翻牌后没有位置，后面还有 BB，所以一般不平跟，要么 3Bet 要么弃');
    else parts.push('你在他后面，翻牌后有位置，这是平跟的主要理由');
    return `${parts.join('；')}。这张表总共继续约 ${pct(1 - t.fold)}（3Bet ${pct(t.raise)}）。`;
  }
  return `被 3Bet 后底池已经很大，对手的范围也很强。继续的牌要么够强能 4Bet，要么有位置、可玩性好能跟注；这张表大约继续 ${pct(1 - t.fold)} 的牌。`;
}

/** Extra line on raise vs call when both are in play. */
function raiseCallLine(spot: Spot, hand: string): string | null {
  if (spot.kind === 'rfi' || spot.kind === 'rfi9' || spot.kind === 'push' || spot.kind === 'callpush') return null;
  const f = freqOf(spot, hand);
  if (spot.kind === 'bvb') {
    const { hi, lo, pair } = parseHand(hand);
    const strong = (pair && hi >= 7) || (hi === 12 && lo >= 8) || (hi >= 10 && lo >= 9);
    if (spot.hero === 'BB') {
      if (f.raise >= 0.5) return strong ? '加注拿价值：SB Limp 的范围里大多是中等牌，这手牌明显更强。' : '加注当诈唬：这手牌 Check 下去翻牌后也很难赢，不如加注让 SB 弃掉他的弱牌。';
      if (f.raise > 0) return `可以偶尔加注（${pct(f.raise)}），主要是 Check：这手牌在小底池里有位置打，赢面不错。`;
      return 'Check 看 Flop：有位置、免费，这手牌没必要把底池做大。';
    }
    if (f.raise >= 0.5) return strong ? 'Raise 拿价值：强牌要把底池做大，Limp 会让 BB 便宜看牌。' : 'Raise 当诈唬：这手牌 Limp 进去翻牌后很难赢，加注能直接拿下盲注，还让你的加注范围不全是强牌。';
    if (f.call >= 0.5) return `Limp：这手牌能玩，但加注被 BB 3Bet 时很难办；补 0.5BB 看 Flop 最划算${f.raise > 0 ? `（也可以偶尔 Raise，${pct(f.raise)}）` : ''}。`;
    return null;
  }
  if (spot.kind === 'iso') {
    if (f.raise >= 0.5) return 'Iso Raise：这手牌比 Limper 的范围强很多，加注能拿价值，还能把后面的人赶走、翻牌后单挑有位置（或有主动权）。';
    if (spot.hero === 'BB' && f.call >= 0.5) return '直接 Check：免费看 Flop。这手牌加注后被跟注，没有位置会很难打。';
    if (f.call >= 0.5) return `${spot.callLabel}：这类牌靠中大牌（三条、同花、顺子）赚钱，便宜看 Flop 最合适，不需要把底池做大。`;
    return null;
  }
  const { hi, lo, pair, suited } = parseHand(hand);
  if (f.raise >= 0.5) {
    if ((pair && hi >= 10) || (hi === 12 && lo >= 10)) return `用 ${spot.raiseLabel} 是为了拿价值：这手牌比对手的大部分范围强，要把底池做大。`;
    if ((pair && hi >= 8) || lo >= 8) return `这手牌够强，${spot.raiseLabel} 既能从更差的牌那里拿价值，又能拿到主动权；平跟的话，后面的人还可能再加注挤压（Squeeze）你。`;
    return `这手牌用 ${spot.raiseLabel} 主要是半诈唬：对手弃牌就直接赢下底池，被跟注时还有${suited ? '同花、' : ''}顺子等可玩性。`;
  }
  if (f.call >= 0.5 && f.raise > 0) return `也可以偶尔 ${spot.raiseLabel}（${pct(f.raise)}），但它不够强到总是加注，平跟能保留对手范围里更弱的牌。`;
  return null;
}

/** "Pushing earns 0.4BB more than folding, on average", or the reverse. */
const diffLine = (d: number, act: string) => Math.abs(d) < 0.05
  ? `${act}和弃牌差不多，两种都可以。`
  : `平均每次${act}比弃牌${d > 0 ? '多赚' : '多亏'} ${Math.abs(d).toFixed(1)}BB，所以${d > 0 ? `该${act}` : '该弃牌'}。`;

/** The numbers behind a short-stack decision for this exact hand. */
function shortLines(spot: Spot, hand: string): string[] {
  const t = spotTotals(spot);
  const ante = spot.ante ? '（盲注加前注）' : '（盲注）';
  if (spot.kind === 'push') {
    const e = pushEV(spot, hand);
    const k = behindOf(spot.hero);
    const evLine = `全下：约 ${pct(e.foldAll)} 的情况大家都弃牌，你直接赢 ${e.steal.toFixed(1)}BB${ante}；被跟注时你的胜率约 ${pct(e.eqCalled)}。${diffLine(e.push - e.fold, '全下')}`;
    const ctx = `筹码只有 ${spot.stack}BB 时，Open 小加注后被 3Bet 只能弃掉，太亏；直接全下让对手只能用强牌跟注，你还能靠弃牌赢下底池。${spot.hero} 后面还有 ${k} 个人，这张表全下约 ${pct(t.raise)} 的牌。`;
    const tight = e.push > e.fold && e.eqCalled < 0.5 && e.foldAll < 0.25
      ? `筹码这么短，几乎总会有人跟注；但底池里已经有盲注${spot.ante ? '和前注' : ''}，你被跟时还有 ${pct(e.eqCalled)} 胜率，赔率够了。再等下去盲注一过，筹码只会更少。`
      : e.push > e.fold && e.eqCalled < 0.5
      ? '被跟注时你多半落后，但这不重要：大家弃牌的次数够多，加起来全下仍然赚。很多人在这里太紧，等好牌等到盲注被吃光。'
      : e.push > e.fold ? '这手牌被跟注时也不怕，全下稳赚。' : '这手牌被跟注时太吃亏，后面跟注的人也多，弃牌等更好的机会。';
    return [familyLine(spot, hand), evLine, tight, ctx].filter((x): x is string => !!x);
  }
  const e = callEV(spot, hand);
  const evLine = `跟注需要胜率约 ${pct(e.needed)}（底池赔率）。${spot.villain} 在 ${spot.stack}BB 时全下的范围约占 ${pct(e.pushShare)} 的牌，${hand} 对这个范围的胜率约 ${pct(e.eq)}。${diffLine(e.call - e.fold, '跟注')}`;
  const ctx = `对手全下的范围比大多数人想的宽：${spot.villain} 在这个筹码量下全下约 ${pct(e.pushShare)} 的牌，所以你不需要等 AA、KK 才跟。这张表跟注约 ${pct(t.raise)} 的牌。`;
  const why = e.call > e.fold
    ? (e.eq < 0.5 ? '胜率不到一半也该跟：你已经投了盲注，底池里还有别人的钱，赔率够了。' : '你对他的全下范围领先，直接跟。')
    : '胜率达不到赔率要求，弃牌。';
  return [familyLine(spot, hand), evLine, why, ctx].filter((x): x is string => !!x);
}

export function whyLines(spot: Spot, hand: string): string[] {
  if (spot.kind === 'push' || spot.kind === 'callpush') return shortLines(spot, hand);
  // In the BB facing a limp nothing folds: the family edge and "usually fold this" lines don't apply.
  if ((spot.kind === 'iso' || spot.kind === 'bvb') && spot.hero === 'BB') return [raiseCallLine(spot, hand), contextLine(spot)].filter((x): x is string => !!x);
  return [familyLine(spot, hand), depthLine(spot, hand), handLine(hand), raiseCallLine(spot, hand), contextLine(spot)].filter((x): x is string => !!x);
}
