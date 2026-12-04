import { shuffle } from '../engine/cards';
import type { PQuestion } from '../postflop/drills';
import { hasPosition, nextHand, postflopOrder, preflopOrder, SEATS, TableSize } from './seats';

/*
 * Position questions: name a seat, where you sit next hand, the order of action before and after the flop,
 * who has position, and why position matters.
 */

type Rng = () => number;
const pick = <T,>(a: T[], rng: Rng): T => a[Math.floor(rng() * a.length)];
const arrow = (a: string[]) => a.join(' → ');

/** The answer plus up to three other choices, shuffled. */
function choices(answer: string, pool: string[], rng: Rng, k = 4) {
  const options = shuffle([answer, ...shuffle(pool.filter((x) => x !== answer), rng).slice(0, k - 1)], rng);
  return { options, answer: options.indexOf(answer) };
}

const size = (rng: Rng): TableSize => (rng() < 0.7 ? 6 : 9);

function seatName(rng: Rng): PQuestion {
  const n = size(rng);
  const seats = SEATS[n];
  const you = pick(seats, rng);
  const k = seats.indexOf(you);
  const where = k === 0 ? '拿着 D 按钮' : k <= seats.length / 2 ? `在按钮左边第 ${k} 个` : `在按钮右边第 ${seats.length - k} 个`;
  return {
    type: 'position',
    prompt: `${n} 人桌，D 是庄位按钮，你${where}（图上标「你」的座位）。你是哪个位置？`,
    seats: { n, names: false, you },
    ...choices(you, seats, rng),
    explain: `从按钮开始顺时针（往左）数：${arrow(seats)}。按钮左边第一个是 SB、第二个是 BB，按钮右边第一个是 CO。`,
  };
}

function nextQ(rng: Rng): PQuestion {
  const n = size(rng);
  const now = pick(SEATS[n], rng);
  const next = nextHand(n, now);
  return {
    type: 'position',
    prompt: `${n} 人桌，这手你在 ${now}。打完这手，按钮往左移一个人，下一手你在哪个位置？`,
    seats: { n, names: true, you: now },
    ...choices(next, SEATS[n], rng),
    explain: `按钮往左（顺时针）走，你离按钮的位置就往反方向变：${arrow(['BB', 'SB', 'BTN', 'CO', ...SEATS[n].slice(3).reverse().filter((x) => x !== 'CO'), 'BB'])}。所以 ${now} 的下一手是 ${next}。`,
  };
}

function preflopRank(rng: Rng): PQuestion {
  const n = size(rng);
  const order = preflopOrder(n);
  const pos = pick(order, rng);
  const rank = order.indexOf(pos) + 1;
  const nums = order.map((_, i) => `第 ${i + 1} 个`);
  return {
    type: 'position',
    prompt: `${n} 人桌，翻前（发完底牌、还没发 Flop）${pos} 是第几个说话的？`,
    ...choices(`第 ${rank} 个`, nums, rng),
    explain: `翻前从 UTG 开始顺时针说话，盲注已经先下了钱，所以最后说话：${arrow(order)}。`,
  };
}

/** An opener and one or two players who call; everyone else folds. */
function scene(rng: Rng, n: TableSize, players: number) {
  const pre = preflopOrder(n);
  for (;;) {
    const i = Math.floor(rng() * (pre.length - 1)); // the BB never opens
    const after = pre.slice(i + 1);
    if (after.length < players - 1) continue;
    const callers = shuffle(after, rng).slice(0, players - 1).sort((a, b) => pre.indexOf(a) - pre.indexOf(b));
    return { opener: pre[i], callers, active: [pre[i], ...callers] };
  }
}

function firstPostflop(rng: Rng): PQuestion {
  const n = size(rng);
  const s = scene(rng, n, rng() < 0.5 ? 2 : 3);
  const post = postflopOrder(n);
  const inHand = [...s.active].sort((a, b) => post.indexOf(a) - post.indexOf(b));
  const first = rng() < 0.6;
  const ans = first ? inHand[0] : inHand[inHand.length - 1];
  const options = shuffle(s.active, rng);
  return {
    type: 'position',
    prompt: `${n} 人桌，${s.opener} Open，${s.callers.join('、')} 跟注，其他人都弃牌。发出 Flop 后，谁${first ? '第一个' : '最后一个'}说话？`,
    seats: { n, names: true, active: s.active },
    options,
    answer: options.indexOf(ans),
    explain: `翻后从按钮左边开始：${arrow(post)}。还在牌局里的人按这个顺序是 ${arrow(inHand)}，所以 ${ans} ${first ? '第一个' : '最后一个'}说话。${first ? '' : '最后说话的人就是「有位置」的人。'}`,
  };
}

function whoHasPosition(rng: Rng): PQuestion {
  const n = size(rng);
  const s = scene(rng, n, 2);
  const [a, b] = s.active;
  const ip = hasPosition(n, a, b) ? a : b;
  const oop = ip === a ? b : a;
  const options = [a, b];
  const why = oop === b
    ? `${b} 翻前比 ${a} 后说话，但翻后盲注最先说话，所以 ${b} 没有位置，${a} 有位置。`
    : a === 'SB'
      ? 'SB 翻后第一个说话，所以跟注的 BB 有位置。'
      : `翻后顺序是 ${arrow(postflopOrder(n))}，${ip} 在 ${oop} 后面，所以 ${ip} 有位置。`;
  return {
    type: 'position',
    prompt: `${n} 人桌，${a} Open，${b} 跟注，其他人都弃牌。翻牌后谁有位置（后说话）？`,
    seats: { n, names: true, active: s.active },
    options,
    answer: options.indexOf(ip),
    explain: why,
  };
}

interface Item { q: string; right: string; wrong: string[]; why: string }
const CONCEPTS: Item[] = [
  { q: '为什么 UTG 开池要比 BTN 紧得多？', right: '后面还有 5 个人没说话', wrong: ['UTG 发到的牌更差', 'UTG 要先下盲注', 'UTG 翻后最后说话'], why: '后面的人越多，越可能有人拿到强牌；UTG 翻后还常常要先说话。' },
  { q: '盲注位置为什么长期是亏钱的？', right: '被迫下注，翻后又先说话', wrong: ['盲注只能拿到差牌', '盲注不允许加注', '盲注翻前第一个说话'], why: '每一圈都被迫投钱，翻后又没位置，所以长期是负的。目标是少亏一点，不是不亏。' },
  { q: 'SB 面对 CO Open，为什么很少平跟？', right: '跟注后翻牌没有位置', wrong: ['规则不允许 SB 跟注', 'SB 跟注要付双倍', 'SB 翻后最后说话'], why: 'SB 翻后最先说话，跟注后还夹在 CO 和 BB 中间（BB 可能加注挤压），所以多用 3Bet 或弃牌。' },
  { q: 'BB 翻后没位置，为什么面对 BTN Open 还要防守很多牌？', right: '已经投了 1BB，跟注便宜', wrong: ['BB 翻后最后说话', 'BTN 只用强牌开池', 'BB 规定不能弃牌'], why: '面对 2.5BB 的 Open，BB 只要再跟 1.5BB 就能争 5.5BB 的底池，需要的胜率很低。' },
  { q: '你在 BTN，翻牌后 BB Check 给你，你拿听牌。有位置让你可以：', right: '也 Check，免费看下一张', wrong: ['必须下注', '必须弃牌', '等 BB 再说一次话'], why: '有位置时对方 Check，你可以下注半诈唬，也可以 Check 免费看牌，选择权在你。' },
  { q: '你没有位置，拿中等对子。比较简单的打法是：', right: '多 Check，控制底池', wrong: ['每条街都先下注', '直接全下', '一定弃牌'], why: '没位置时下注后被加注很难办；Check 能控制底池，也让对方的空气有机会诈唬。' },
  { q: 'River 对手先 Check 给你（你有位置），这告诉你什么？', right: '他多半不太强', wrong: ['你必须 Check', '他一定是坚果', '没有任何信息'], why: '最后说话的人能看到对方最后的动作再决定，这就是位置的价值。' },
  { q: '9 人桌的 LJ 大概相当于 6 人桌的哪个位置？', right: 'UTG', wrong: ['BTN', 'CO', 'BB'], why: 'LJ 后面还有 HJ、CO、BTN、SB、BB 五个人，和 6 人桌 UTG 一样，所以范围也差不多。' },
  { q: '「有位置」指的是：', right: '翻牌后比对手晚说话', wrong: ['坐在庄位上', '翻前第一个说话', '筹码比对手多'], why: '位置是两个人之间比的：翻后谁后说话谁有位置。CO 对 UTG 有位置，但对 BTN 就没有。' },
  { q: '翻前谁最后说话？', right: 'BB（大盲）', wrong: ['BTN（庄位）', 'SB（小盲）', 'UTG（枪口）'], why: '翻前盲注已经先下了钱，所以最后说话，BB 是最后一个；翻后正好反过来，BTN 最后。' },
];

function concept(rng: Rng): PQuestion {
  const it = pick(CONCEPTS, rng);
  const options = shuffle([it.right, ...it.wrong], rng);
  return { type: 'position', prompt: it.q, options, answer: options.indexOf(it.right), explain: it.why };
}

const KINDS: [(rng: Rng) => PQuestion, number][] = [[seatName, 2], [nextQ, 2], [preflopRank, 1], [firstPostflop, 2], [whoHasPosition, 2], [concept, 2]];
const TOTAL = KINDS.reduce((s, [, w]) => s + w, 0);

export function positionQuestion(rng: Rng): PQuestion {
  let r = rng() * TOTAL;
  for (const [f, w] of KINDS) { r -= w; if (r < 0) return f(rng); }
  return concept(rng);
}
