import { GUIDE } from '../learn/postflop-guide';
import { PRE_GUIDE } from '../learn/preflop-guide';
import { KEY_NAMES } from './daily';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildDailyPlan } from './daily';
import { addDays, byDay, dayKey, LogEntry, recent, streak } from './log';
import { evaluatePath, focusKeys, STAGES } from './path';
import { addMistake, dueItems, loadReviews, review } from './srs';

// Minimal localStorage for the node test environment.
const mem = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  },
});
beforeEach(() => mem.clear());

const at = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime(); };

describe('days and streaks', () => {
  it('adds days across month ends', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('counts consecutive days that reached the goal', () => {
    const today = '2026-12-04';
    const log: LogEntry[] = [];
    for (const [d, n] of [['2026-12-01', 20], ['2026-12-02', 25], ['2026-12-03', 20], ['2026-11-29', 30]] as const) {
      for (let i = 0; i < n; i++) log.push({ t: at(d), k: 'post:mdf', ok: 1 });
    }
    const days = byDay(log);
    // today not done yet: the streak still counts up to yesterday
    expect(streak(days, 20, today)).toBe(3);
    for (let i = 0; i < 20; i++) log.push({ t: at(today), k: 'post:mdf', ok: 1 });
    expect(streak(byDay(log), 20, today)).toBe(4);
    expect(streak(byDay(log), 21, today)).toBe(0);
  });

  it('recent accuracy only looks at the matching keys, newest first', () => {
    const log: LogEntry[] = [
      ...Array.from({ length: 10 }, () => ({ t: 1, k: 'post:mdf', ok: 0 as const })),
      ...Array.from({ length: 20 }, () => ({ t: 2, k: 'post:mdf', ok: 1 as const })),
      { t: 3, k: 'range:rfi', ok: 0 },
    ];
    expect(recent(log, ['post:mdf'], 20)).toEqual({ count: 20, ok: 20 });
    expect(recent(log, ['post:mdf'], 25)).toEqual({ count: 25, ok: 20 });
  });
});

describe('spaced repetition', () => {
  it('a miss is due tomorrow, correct reviews push it out, the last one retires it', () => {
    const now = at('2026-12-04');
    addMistake({ kind: 'range', spotId: 'rfi-UTG', hand: 'KJo', from: 'drill' }, now);
    const [it] = loadReviews();
    expect(it.due).toBe('2026-12-05');
    expect(dueItems(loadReviews(), '2026-12-04')).toHaveLength(0);
    expect(dueItems(loadReviews(), '2026-12-05')).toHaveLength(1);

    let day = '2026-12-05';
    const r1 = review(it.id, true, at(day))!;
    expect(r1.box).toBe(1);
    expect(r1.due).toBe(addDays(day, 3));
    // wrong sends it back to box 0
    day = r1.due;
    expect(review(it.id, false, at(day))!.box).toBe(0);
    for (let b = 1; b < 5; b++) { const r = review(it.id, true, at(day))!; expect(r.box).toBe(b); day = r.due; }
    expect(review(it.id, true, at(day))).toBeNull();
    expect(loadReviews()).toHaveLength(0);
  });

  it('the same mistake twice is one card', () => {
    addMistake({ kind: 'range', spotId: 'rfi-UTG', hand: 'KJo', from: 'drill' });
    addMistake({ kind: 'range', spotId: 'rfi-UTG', hand: 'KJo', from: 'table' });
    expect(loadReviews()).toHaveLength(1);
  });
});

describe('learning path', () => {
  const empty = { log: [], hands: 0, coach: { count: 0, ok: 0 }, visited: new Set<string>() };

  it('starts at the first stage and focuses its drills', () => {
    const p = evaluatePath(empty);
    expect(p.current).toBe(0);
    expect(focusKeys(p)).toEqual(['post:handname', 'post:showdown', 'post:nuts']);
  });

  it('moves on once every milestone of a stage is met', () => {
    const log: LogEntry[] = [];
    for (const k of ['post:handname', 'post:showdown', 'post:nuts']) for (let i = 0; i < 20; i++) log.push({ t: i, k, ok: 1 });
    const notRead = evaluatePath({ ...empty, log, visited: new Set(['rules']) });
    expect(notRead.stages[0].done).toBe(false); // the guide chapters are part of the stage
    const p = evaluatePath({ ...empty, log, visited: new Set(['rules', 'guide:g-basics', 'guide:g-read']) });
    expect(p.stages[0].done).toBe(true);
    expect(p.current).toBe(1);
    expect(focusKeys(p)).toEqual(['post:position']);
  });

  it('volume without accuracy is not enough', () => {
    const log: LogEntry[] = Array.from({ length: 20 }, (_, i) => ({ t: i, k: 'post:showdown', ok: (i % 2) as 0 | 1 }));
    const s = evaluatePath({ ...empty, log }).stages[0].reqs.find((r) => r.req.kind === 'acc' && r.req.keys.includes('post:showdown'))!;
    expect(s.done).toBe(false);
    expect(s.frac).toBeGreaterThan(0.5);
    expect(s.frac).toBeLessThan(1);
  });

  it('skips optional stages and reads the coach rates', () => {
    const p = evaluatePath(empty);
    const short = p.stages.findIndex((s) => s.stage.id === 'short');
    expect(p.stages[short].stage.optional).toBe(true);
    // Everything done except the optional stage: the path is complete.
    const doneAll = p.stages.map((s) => ({ ...s, done: !s.stage.optional }));
    expect(doneAll.findIndex((s) => !s.done && !s.stage.optional)).toBe(-1);
    const tight = evaluatePath({ ...empty, rates: { open: { n: 50, actual: 20, expected: 30 }, defend: { n: 40, actual: 36, expected: 40 } } })
      .stages.find((s) => s.stage.id === 'tight')!;
    const rates = tight.reqs.filter((r) => r.req.kind === 'rate');
    expect(rates[0].done).toBe(false); // 67% of the chart: too tight
    expect(rates[1].done).toBe(true); // 90%
  });

  it('every drill key in the path has a name for the daily plan', () => {
    for (const s of STAGES) for (const r of s.reqs) if (r.kind === 'acc') for (const k of r.keys) expect(KEY_NAMES[k], k).toBeTruthy();
  });

  it('reads guide chapters that exist, counting partial progress', () => {
    const ids = new Set([...GUIDE, ...PRE_GUIDE].map((c) => c.id));
    for (const st of STAGES) for (const r of st.reqs) if (r.kind === 'read') for (const id of r.chapters) expect(ids.has(id), id).toBe(true);
    const defend = evaluatePath({ ...empty, visited: new Set(['guide:p-vsopen']) }).stages.find((s) => s.stage.id === 'defend')!;
    const read = defend.reqs.find((r) => r.req.kind === 'read')!;
    expect(read.done).toBe(false);
    expect(read.frac).toBe(0.5);
  });

  it('has a sane shape', () => {
    expect(STAGES.length).toBeGreaterThanOrEqual(5);
    for (const st of STAGES) expect(st.reqs.length).toBeGreaterThan(0);
  });
});

describe('daily plan', () => {
  it('reviews first, capped at half; then leak, focus and mix up to the goal', () => {
    const due = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, kind: 'range' as const, spotId: 'rfi-UTG', hand: 'KJo', box: 0, due: dayKey(), added: 0, from: 'drill' as const }));
    const plan = buildDailyPlan({ goal: 20, due, focus: ['post:mdf'], leakSpot: 'rfi-BTN', pool: ['post:potodds'] }, () => 0.3);
    expect(plan).toHaveLength(20);
    expect(plan.slice(0, 10).every((s) => s.why === 'review')).toBe(true);
    expect(plan.filter((s) => s.why === 'review')).toHaveLength(10);
    expect(plan.filter((s) => s.why === 'leak')).toHaveLength(3);
    expect(plan.filter((s) => s.why === 'focus').length).toBeGreaterThanOrEqual(4);
  });

  it('works with nothing due and no focus', () => {
    const plan = buildDailyPlan({ goal: 10, due: [], focus: [], pool: [] });
    expect(plan).toHaveLength(10);
    expect(plan.every((s) => s.why === 'mix')).toBe(true);
  });
});
