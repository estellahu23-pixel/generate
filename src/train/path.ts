import { LogEntry, recent } from './log';

/*
 * Learning path: stages in a sensible order, each with milestones measured from real data.
 * Nothing is locked; the first unfinished stage is "current" and drives the daily session's focus.
 */

export type Req =
  | { kind: 'acc'; label: string; keys: string[]; n: number; acc: number }
  | { kind: 'hands'; label: string; n: number }
  | { kind: 'coach'; label: string; n: number; acc: number }
  | { kind: 'visit'; label: string; page: 'rules' };

export interface Stage { id: string; title: string; why: string; reqs: Req[] }

const R = (k: string) => `range:${k}`, P = (k: string) => `post:${k}`;

export const STAGES: Stage[] = [
  {
    id: 'basics', title: '入门：规则和读牌',
    why: '先确保看牌不出错：谁赢、踢脚、牌面上最大的牌是什么。',
    reqs: [
      { kind: 'visit', label: '读一遍「规则与术语」', page: 'rules' },
      { kind: 'acc', label: '谁赢', keys: [P('showdown')], n: 20, acc: 0.85 },
      { kind: 'acc', label: '找 Nuts', keys: [P('nuts')], n: 20, acc: 0.8 },
    ],
  },
  {
    id: 'open', title: '翻前：开池范围',
    why: '前面没人入池时 Open 什么牌，是最常出现、也最容易提升的决定。',
    reqs: [
      { kind: 'acc', label: '范围练习：Open 开池', keys: [R('rfi')], n: 50, acc: 0.85 },
      { kind: 'hands', label: '在牌桌打 50 手', n: 50 },
    ],
  },
  {
    id: 'math', title: '翻后：基础数学',
    why: 'Pot Odds、MDF 和 2/4 法则是翻牌后所有决定的底子，要做到不用想就能答。',
    reqs: [
      { kind: 'acc', label: 'Pot Odds', keys: [P('potodds')], n: 20, acc: 0.9 },
      { kind: 'acc', label: '2/4 法则', keys: [P('rule24')], n: 20, acc: 0.9 },
      { kind: 'acc', label: 'MDF', keys: [P('mdf')], n: 20, acc: 0.85 },
      { kind: 'acc', label: '跟还是弃', keys: [P('callfold')], n: 20, acc: 0.85 },
    ],
  },
  {
    id: 'defend', title: '翻前：面对加注',
    why: '面对 Open 和 3Bet 时跟、加还是弃，决定了你多少时候带着劣势进翻牌。',
    reqs: [
      { kind: 'acc', label: '范围练习：面对 Open', keys: [R('vsOpen')], n: 60, acc: 0.8 },
      { kind: 'acc', label: '范围练习：面对 3Bet', keys: [R('vs3bet')], n: 40, acc: 0.8 },
    ],
  },
  {
    id: 'reading', title: '翻后：Outs、诈唬和牌面',
    why: '会数 Outs 才知道听牌值多少；知道诈唬比例才能下注平衡；看懂牌面上谁有优势，才知道该不该持续下注。',
    reqs: [
      { kind: 'acc', label: '数 Outs', keys: [P('outs')], n: 30, acc: 0.75 },
      { kind: 'acc', label: '诈唬比例', keys: [P('bluff')], n: 20, acc: 0.85 },
      { kind: 'acc', label: '牌面优势', keys: [P('board')], n: 30, acc: 0.75 },
    ],
  },
  {
    id: 'live', title: '线下：满桌和 Limp',
    why: '线下现金局大多是 9 人桌，前面常有人 Limp。满桌的前位要更紧；面对 Limp 用 Iso Raise 隔离弱牌，是线下最赚钱的打法之一。',
    reqs: [
      { kind: 'acc', label: '范围练习：9 人桌 Open', keys: [R('rfi9')], n: 40, acc: 0.85 },
      { kind: 'acc', label: '范围练习：面对 Limp', keys: [R('iso')], n: 40, acc: 0.8 },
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

export interface PathCtx { log: LogEntry[]; hands: number; coach: { count: number; ok: number }; visited: Set<string> }
export interface ReqState { req: Req; done: boolean; frac: number; text: string }
export interface StageState { stage: Stage; reqs: ReqState[]; done: boolean }

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function reqState(req: Req, c: PathCtx): ReqState {
  switch (req.kind) {
    case 'visit': {
      const done = c.visited.has(req.page);
      return { req, done, frac: done ? 1 : 0, text: done ? '已读' : '还没读' };
    }
    case 'hands': {
      const done = c.hands >= req.n;
      return { req, done, frac: Math.min(1, c.hands / req.n), text: `${Math.min(c.hands, req.n)} / ${req.n} 手` };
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
  const cur = stages.findIndex((s) => !s.done);
  return { stages, current: cur < 0 ? stages.length : cur };
}

/** Drill keys worth practising now: unfinished accuracy milestones of the current stage. */
export function focusKeys(p: { stages: StageState[]; current: number }): string[] {
  const s = p.stages[p.current];
  if (!s) return [];
  return s.reqs.filter((r) => !r.done && r.req.kind === 'acc').flatMap((r) => (r.req as { keys: string[] }).keys);
}

/** Keys from every stage up to and including the current one. */
export function unlockedKeys(p: { stages: StageState[]; current: number }): string[] {
  const out: string[] = [];
  p.stages.slice(0, p.current + 1).forEach((s) => s.stage.reqs.forEach((r) => { if (r.kind === 'acc') out.push(...r.keys); }));
  return [...new Set(out)];
}
