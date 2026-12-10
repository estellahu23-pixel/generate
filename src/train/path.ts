import { LogEntry, recent } from './log';

/*
 * Learning path: stages in a sensible order, each with milestones measured from real data.
 * Nothing is locked; the first unfinished stage is "current" and drives the daily session's focus.
 */

export type Req =
  | { kind: 'acc'; label: string; keys: string[]; n: number; acc: number }
  | { kind: 'hands'; label: string; n: number }
  | { kind: 'coach'; label: string; n: number; acc: number }
  | { kind: 'visit'; label: string; page: 'rules' }
  /** Guide chapters (規則與術語) to open at least once. */
  | { kind: 'read'; label: string; chapters: string[] }
  /** Actual vs chart rate from the coach report: at least `min` of what the chart plays, over `n` spots. */
  | { kind: 'rate'; label: string; family: RateFamily; n: number; min: number }
  | { kind: 'manual'; label: string; n: number }
  | { kind: 'notes'; label: string; n: number };

export type RateFamily = 'open' | 'defend';

/** An optional stage never becomes "current" and doesn't hold the path back. */
export interface Stage { id: string; title: string; why: string; reqs: Req[]; optional?: boolean }

const R = (k: string) => `range:${k}`, P = (k: string) => `post:${k}`;
const READ = (label: string, ...chapters: string[]): Req => ({ kind: 'read', label: `先读讲解：${label}`, chapters });

export const STAGES: Stage[] = [
  {
    id: 'basics', title: '入门：规则和读牌',
    why: '先确保看牌不出错：谁赢、踢脚、牌面上最大的牌是什么。',
    reqs: [
      { kind: 'visit', label: '读一遍「规则与术语」', page: 'rules' },
      READ('翻后的基本词、读牌', 'g-basics', 'g-read'),
      { kind: 'acc', label: '认牌型', keys: [P('handname')], n: 20, acc: 0.9 },
      { kind: 'acc', label: '谁赢', keys: [P('showdown')], n: 20, acc: 0.85 },
      { kind: 'acc', label: '找 Nuts', keys: [P('nuts')], n: 20, acc: 0.8 },
    ],
  },
  {
    id: 'position', title: '位置：谁先说话、谁有位置',
    why: '位置决定了几乎所有打法：翻前越靠后开得越宽，翻后最后说话的人能先看到对手怎么做。先把座位名字、行动顺序和「有位置」弄熟，后面的范围表和翻后练习才看得懂。',
    reqs: [
      READ('位置', 'p-position'),
      { kind: 'acc', label: '位置练习', keys: [P('position')], n: 40, acc: 0.9 },
    ],
  },
  {
    id: 'open', title: '翻前：开池范围',
    why: '前面没人入池时 Open 什么牌，是最常出现、也最容易提升的决定。',
    reqs: [
      READ('起手牌和范围表、Open 开池', 'p-basics', 'p-open'),
      { kind: 'acc', label: '范围练习：Open 开池', keys: [R('rfi')], n: 50, acc: 0.85 },
      { kind: 'hands', label: '在牌桌打 50 手', n: 50 },
    ],
  },
  {
    id: 'live', title: '线下：满桌和 Limp',
    why: '线下现金局大多是 9 人桌，前面常有人 Limp。满桌的前位要更紧；面对 Limp 用 Iso Raise 隔离弱牌，是线下最赚钱的打法之一。',
    reqs: [
      READ('线下现金局', 'p-live'),
      { kind: 'acc', label: '范围练习：9 人桌 Open', keys: [R('rfi9')], n: 40, acc: 0.85 },
      { kind: 'acc', label: '范围练习：面对 Limp', keys: [R('iso')], n: 40, acc: 0.8 },
    ],
  },
  {
    id: 'math', title: '基础数学和胜率直觉',
    why: 'Pot Odds、MDF 和 2/4 法则是翻牌后所有决定的底子；常见对抗的胜率（对子对高张、被压制的牌）要做到不用算就知道。',
    reqs: [
      READ('算数', 'g-math'),
      { kind: 'acc', label: '胜率直觉', keys: [P('equity')], n: 30, acc: 0.8 },
      { kind: 'acc', label: 'Pot Odds', keys: [P('potodds')], n: 20, acc: 0.9 },
      { kind: 'acc', label: '认听牌', keys: [P('draw')], n: 20, acc: 0.85 },
      { kind: 'acc', label: '2/4 法则', keys: [P('rule24')], n: 20, acc: 0.9 },
      { kind: 'acc', label: 'MDF', keys: [P('mdf')], n: 20, acc: 0.85 },
      { kind: 'acc', label: '跟还是弃', keys: [P('callfold')], n: 20, acc: 0.85 },
    ],
  },
  {
    id: 'defend', title: '翻前：面对加注',
    why: '面对 Open 和 3Bet 时跟、加还是弃，决定了你多少时候带着劣势进翻牌。',
    reqs: [
      READ('面对 Open、面对 3Bet', 'p-vsopen', 'p-vs3bet'),
      { kind: 'acc', label: '范围练习：面对 Open', keys: [R('vsOpen')], n: 60, acc: 0.8 },
      { kind: 'acc', label: '范围练习：面对 3Bet', keys: [R('vs3bet')], n: 40, acc: 0.8 },
    ],
  },
  {
    id: 'bvb', title: '翻前：盲注对抗',
    why: '前面都弃牌、只剩两个盲注时，范围要比平时宽得多；SB 可以 Limp，BB 面对 Limp 永远不弃牌。',
    reqs: [
      READ('盲注对抗', 'p-bvb'),
      { kind: 'acc', label: '范围练习：盲注对抗', keys: [R('bvb')], n: 40, acc: 0.8 },
    ],
  },
  {
    id: 'flop', title: '翻牌：C-bet 和面对 C-bet',
    why: '翻牌是翻后第一个决定：加注的人要不要继续下注、下多大；跟注的人面对下注该弃、跟还是加。先看懂牌面上谁有优势，再按自己的牌决定。',
    reqs: [
      READ('范围思维、翻牌', 'g-range', 'g-flop'),
      { kind: 'acc', label: '牌面优势', keys: [P('board')], n: 30, acc: 0.75 },
      { kind: 'acc', label: '翻牌 C-bet', keys: [P('cbet')], n: 40, acc: 0.75 },
      { kind: 'acc', label: '面对 C-bet', keys: [P('vscbet')], n: 40, acc: 0.75 },
    ],
  },
  {
    id: 'turn', title: '转牌：第二枪',
    why: '翻牌下注被跟注后，转牌是继续开第二枪还是放弃？要看两件事：这张转牌帮谁（高张多半帮加注的人，成同花、成顺多半帮跟注的人），以及你的牌对他跟注范围还有多少胜率。',
    reqs: [
      READ('转牌', 'g-turn'),
      { kind: 'acc', label: '转牌好坏', keys: [P('turncard')], n: 30, acc: 0.75 },
      { kind: 'acc', label: '转牌第二枪', keys: [P('barrel')], n: 40, acc: 0.75 },
      { kind: 'acc', label: '面对第二枪', keys: [P('vsbarrel')], n: 40, acc: 0.75 },
    ],
  },
  {
    id: 'river', title: '河牌：价值下注和诈唬',
    why: '会数 Outs 才知道听牌值多少；河牌要敢用中等牌拿薄价值、对跟注站下大注，诈唬的比例也要有数。',
    reqs: [
      READ('河牌', 'g-river'),
      { kind: 'acc', label: '数 Outs', keys: [P('outs')], n: 30, acc: 0.75 },
      { kind: 'acc', label: '河牌下注尺寸', keys: [P('riversize')], n: 40, acc: 0.75 },
      { kind: 'acc', label: '诈唬比例', keys: [P('bluff')], n: 20, acc: 0.85 },
    ],
  },
  {
    id: 'readrange', title: '读对手范围',
    why: '前面练的大多是「我该怎么打」。赢钱更多靠想清楚「他拿什么」：从翻前范围开始，看他每一个动作划掉哪些牌。会读范围，跟注、弃牌和价值下注的决定都会准很多。',
    reqs: [
      READ('读对手范围', 'g-readrange'),
      { kind: 'acc', label: '读范围', keys: [P('readrange')], n: 30, acc: 0.75 },
    ],
  },
  {
    id: 'short', title: '筹码深度：短筹码、40BB 和 200BB', optional: true,
    why: '筹码只剩 20BB 以下时，小加注后被 3Bet 只能弃牌，直接全下更好；40BB 时再加注就等于全下；200BB 时投机牌更值钱。线下买入深浅不一，对手的筹码也常常和你不一样。可选，不影响后面的进度。',
    reqs: [
      READ('短筹码', 'p-short'),
      { kind: 'acc', label: '范围练习：短筹码全下', keys: [R('push')], n: 40, acc: 0.8 },
      { kind: 'acc', label: '范围练习：面对全下', keys: [R('callpush')], n: 40, acc: 0.8 },
      READ('筹码深度', 'p-depth'),
      { kind: 'acc', label: '范围练习：40BB', keys: ['range:depth40'], n: 30, acc: 0.8 },
      { kind: 'acc', label: '范围练习：200BB', keys: ['range:depth200'], n: 30, acc: 0.8 },
    ],
  },
  {
    id: 'tight', title: '松紧检查',
    why: '用你在牌桌上的真实决定检查是不是打得太紧：Open 和面对 Open 继续的比例，要接近范围表对同样的牌应有的比例。',
    reqs: [
      READ('打得太紧的几个信号', 'p-tight'),
      { kind: 'rate', label: 'Open 率达到范围表的 90%', family: 'open', n: 40, min: 0.9 },
      { kind: 'rate', label: '面对 Open 继续率达到范围表的 85%', family: 'defend', n: 30, min: 0.85 },
    ],
  },
  {
    id: 'review', title: '复盘线下真实牌局',
    why: '把你们真打过的牌录进来，看教练怎么点评；有问题的决定会自动加进复习卡。这是把练习和真实牌局连起来的一步。',
    reqs: [
      { kind: 'manual', label: '录入 20 手线下真实牌局', n: 20 },
    ],
  },
  {
    id: 'exploit', title: '针对对手调整',
    why: '线下对手各有毛病：跟注站不弃牌、紧的人只用好牌加注、疯狂玩家乱诈唬。认出来、记下来、针对性地改打法，比背范围表赚得多。',
    reqs: [
      READ('认识对手类型、对手调整', 'g-types', 'g-exploit'),
      { kind: 'acc', label: '认对手', keys: [P('oppread')], n: 20, acc: 0.8 },
      { kind: 'acc', label: '对手调整', keys: [P('exploit')], n: 30, acc: 0.8 },
      { kind: 'notes', label: '给 3 个常见对手记笔记', n: 3 },
    ],
  },
  {
    id: 'play', title: '实战检验',
    why: '把练习的东西带到牌桌上：打够手数，让教练确认翻前决定已经稳定。',
    reqs: [
      { kind: 'hands', label: '累计打 300 手', n: 300 },
      { kind: 'coach', label: '教练点评：最近 100 个翻前决定', n: 100, acc: 0.85 },
    ],
  },
];

export interface RateSum { n: number; actual: number; expected: number }
export interface PathCtx {
  log: LogEntry[]; hands: number; coach: { count: number; ok: number }; visited: Set<string>;
  /** Preflop rates from the coach report (summed over positions). */
  rates?: Partial<Record<RateFamily, RateSum>>;
  manual?: number;
  notes?: number;
}
export interface ReqState { req: Req; done: boolean; frac: number; text: string }
export interface StageState { stage: Stage; reqs: ReqState[]; done: boolean }

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function reqState(req: Req, c: PathCtx): ReqState {
  switch (req.kind) {
    case 'visit': {
      const done = c.visited.has(req.page);
      return { req, done, frac: done ? 1 : 0, text: done ? '已读' : '还没读' };
    }
    case 'read': {
      const have = req.chapters.filter((id) => c.visited.has(`guide:${id}`)).length;
      const done = have === req.chapters.length;
      return { req, done, frac: have / req.chapters.length, text: done ? '已读' : req.chapters.length > 1 ? `已读 ${have} / ${req.chapters.length} 章` : '还没读' };
    }
    case 'hands': {
      const done = c.hands >= req.n;
      return { req, done, frac: Math.min(1, c.hands / req.n), text: `${Math.min(c.hands, req.n)} / ${req.n} 手` };
    }
    case 'rate': {
      const r = c.rates?.[req.family] ?? { n: 0, actual: 0, expected: 0 };
      const ratio = r.expected ? r.actual / r.expected : 0;
      const done = r.n >= req.n && ratio >= req.min;
      const frac = done ? 1 : 0.5 * Math.min(1, r.n / req.n) + 0.5 * Math.min(1, ratio / req.min) * Math.min(1, r.n / req.n);
      const text = r.n < req.n
        ? `${r.n} / ${req.n} 次机会${r.n ? `，目前是范围表的 ${pct(ratio)}` : ''}（在牌桌上打出来）`
        : `你玩了范围表应玩的 ${pct(ratio)}（目标 ${pct(req.min)} 以上）`;
      return { req, done, frac, text };
    }
    case 'manual':
    case 'notes': {
      const have = (req.kind === 'manual' ? c.manual : c.notes) ?? 0;
      const done = have >= req.n;
      return { req, done, frac: Math.min(1, have / req.n), text: `${Math.min(have, req.n)} / ${req.n}${req.kind === 'manual' ? ' 手' : ' 个对手'}` };
    }
    case 'acc':
    case 'coach': {
      const r = req.kind === 'acc' ? recent(c.log, req.keys, req.n) : c.coach;
      const acc = r.count ? r.ok / r.count : 0;
      const done = r.count >= req.n && acc >= req.acc;
      // Half the bar is volume, half is accuracy relative to the target.
      const frac = done ? 1 : 0.5 * Math.min(1, r.count / req.n) + 0.5 * Math.min(1, r.count ? acc / req.acc : 0) * Math.min(1, r.count / req.n);
      const text = r.count < req.n
        ? `${r.count} / ${req.n} 题${r.count ? `，正确率 ${pct(acc)}` : ''}（目标 ${pct(req.acc)}）`
        : `最近 ${req.n} 题正确率 ${pct(acc)}（目标 ${pct(req.acc)}）`;
      return { req, done, frac, text: req.kind === 'coach' ? text.replace(/题/g, '个决定') : text };
    }
  }
}

export function evaluatePath(c: PathCtx): { stages: StageState[]; current: number } {
  const stages = STAGES.map((stage) => {
    const reqs = stage.reqs.map((r) => reqState(r, c));
    return { stage, reqs, done: reqs.every((r) => r.done) };
  });
  const cur = stages.findIndex((s) => !s.done && !s.stage.optional);
  return { stages, current: cur < 0 ? stages.length : cur };
}

/** Drill keys worth practising now: unfinished accuracy milestones of the current stage. */
export function focusKeys(p: { stages: StageState[]; current: number }): string[] {
  const s = p.stages[p.current];
  if (!s) return [];
  return s.reqs.filter((r) => !r.done && r.req.kind === 'acc').flatMap((r) => (r.req as { keys: string[] }).keys);
}

/** Keys from every stage up to and including the current one (optional stages only once practised). */
export function unlockedKeys(p: { stages: StageState[]; current: number }): string[] {
  const out: string[] = [];
  p.stages.slice(0, p.current + 1).filter((s) => !s.stage.optional || s.reqs.some((r) => r.frac > 0)).forEach((s) => s.stage.reqs.forEach((r) => { if (r.kind === 'acc') out.push(...r.keys); }));
  return [...new Set(out)];
}
