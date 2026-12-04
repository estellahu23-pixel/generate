import { shuffle } from '../engine/cards';
import type { PQuestion } from '../postflop/drills';

/*
 * Opponent types on two axes: loose or tight (how many hands they play) and aggressive or passive
 * (whether they bet and raise or mostly call). Used by the 认识对手类型 chapter, the 认对手 drill
 * and the table hints, whose bots carry the same labels.
 */

type Rng = () => number;

export type OppType = 'nit' | 'tag' | 'lag' | 'maniac' | 'station' | 'fish';

export interface OppInfo {
  id: OppType;
  name: string;
  /** The label the bots at the table wear, when there is one. */
  tag?: string;
  axes: string;
  /** Typical 6-max VPIP and PFR ranges, in percent. */
  vpip: [number, number];
  pfr: [number, number];
  signs: string[];
  /** The one adjustment to remember. */
  vs: string;
}

export const OPP_TYPES: OppInfo[] = [
  {
    id: 'nit', name: '很紧的玩家（Nit）', tag: 'Nit', axes: '紧 + 偏被动',
    vpip: [8, 15], pfr: [6, 12],
    signs: ['一圈圈弃牌，很久才玩一手', '一加注就是大牌，摊牌亮出来都是 AA、KK、AK', '大盲位也很少防守'],
    vs: '多偷他的盲注；他下大注或加注时相信他，中等牌弃掉。',
  },
  {
    id: 'tag', name: '紧凶（TAG）', tag: 'TAG', axes: '紧 + 凶',
    vpip: [18, 25], pfr: [15, 21],
    signs: ['入池不多，但入池几乎都是加注', '很少平跟（Limp），翻后会持续下注', '打法接近范围表'],
    vs: '按范围表打，别硬去剥削；少和他打没位置的大底池。',
  },
  {
    id: 'lag', name: '松凶（LAG）', tag: 'LAG', axes: '松 + 凶',
    vpip: [27, 36], pfr: [22, 30],
    signs: ['玩很多手，而且大多是加注进池', '3Bet 很多，翻后常常连续下注', '摊牌时有强牌也有诈唬'],
    vs: '用强一点的牌 3Bet 和跟注抓他；不要用边缘牌和他对着加注。',
  },
  {
    id: 'maniac', name: '疯狂玩家（Maniac）', axes: '非常松 + 非常凶',
    vpip: [45, 70], pfr: [35, 55],
    signs: ['几乎每手都加注、全下', '下注大小很随意，经常超池', '摊牌常常是空气或很弱的牌'],
    vs: '让他来下注：强牌多跟注、少主动下，用更宽的牌（顶对、好的第二对）抓诈唬。',
  },
  {
    id: 'station', name: '跟注站（Station）', tag: 'Station', axes: '松 + 被动',
    vpip: [35, 55], pfr: [4, 12],
    signs: ['什么都跟，很少加注，也很少弃牌', '摊牌常常用第二对、底对跟到底', '自己很少主动下注'],
    vs: '别诈唬他；有牌就下大注拿价值，中等牌也可以拿薄价值。',
  },
  {
    id: 'fish', name: '被动鱼（爱 Limp）', tag: 'Fish', axes: '松 + 被动，打法随意',
    vpip: [35, 60], pfr: [3, 10],
    signs: ['经常 Limp（平跟大盲）进池', '玩的牌很随意，K7o、Q5s 都能进池', '突然加注时通常是很强的牌'],
    vs: '他 Limp 时用好牌 Iso Raise 隔离成单挑；翻后他 Check 就多下注。',
  },
];

export const OPP_BY_ID = new Map(OPP_TYPES.map((o) => [o.id, o]));
/** Bot style at the table → opponent type. */
export const OPP_BY_TAG = new Map(OPP_TYPES.filter((o) => o.tag).map((o) => [o.tag!, o]));

const pickIn = ([a, b]: [number, number], rng: Rng) => a + Math.floor(rng() * (b - a + 1));

/** 认对手: from stats or from what you saw, which type is this? */
export function oppReadQuestion(rng: Rng): PQuestion {
  const o = OPP_TYPES[Math.floor(rng() * OPP_TYPES.length)];
  const byStats = rng() < 0.5;
  let prompt: string;
  if (byStats) {
    let vpip = pickIn(o.vpip, rng);
    let pfr = pickIn(o.pfr, rng);
    if (pfr > vpip) [vpip, pfr] = [pfr, vpip];
    prompt = `观察了 100 手：这个人 VPIP（入池率）${vpip}%，PFR（翻前加注率）${pfr}%。他最像哪类对手？`;
  } else {
    const s = shuffle(o.signs, rng).slice(0, 2);
    prompt = `你注意到这个人：${s.join('；')}。他最像哪类对手？`;
  }
  // Wrong options: never two types that the clues cannot tell apart (station vs fish by stats alone).
  const twin: Partial<Record<OppType, OppType>> = { station: 'fish', fish: 'station' };
  const pool = OPP_TYPES.filter((x) => x.id !== o.id && !(byStats && twin[o.id] === x.id));
  const opts = shuffle([o, ...shuffle(pool, rng).slice(0, 3)], rng);
  const gap = byStats
    ? `VPIP ${o.vpip[0]}–${o.vpip[1]}%、PFR ${o.pfr[0]}–${o.pfr[1]}% 是${o.axes}。看两个数：VPIP 高低是松紧，PFR 和 VPIP 差多少是凶还是被动（差得越多，跟注越多、加注越少）。`
    : `这些是${o.name}的典型表现（${o.axes}）。`;
  return {
    type: 'oppread',
    prompt,
    options: opts.map((x) => x.name),
    answer: opts.indexOf(o),
    explain: `${gap}对付他：${o.vs}`,
  };
}
