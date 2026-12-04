import { describe, expect, test } from 'vitest';
import { merge3, mergeSnapshots } from './merge';

describe('sync merge', () => {
  test('takes the side that changed', () => {
    expect(merge3(1, 1, 2)).toBe(2);
    expect(merge3('a', 'b', 'a')).toBe('b');
  });

  test('counters add both increases, bestStreak takes max', () => {
    const base = { total: 10, correct: 8, bestStreak: 5, byType: { mdf: { n: 4, ok: 3 } } };
    const local = { total: 13, correct: 10, bestStreak: 6, byType: { mdf: { n: 7, ok: 5 } } };
    const remote = { total: 12, correct: 9, bestStreak: 9, byType: { mdf: { n: 4, ok: 3 }, nuts: { n: 2, ok: 1 } } };
    expect(merge3(base, local, remote)).toEqual({ total: 15, correct: 11, bestStreak: 9, byType: { mdf: { n: 7, ok: 5 }, nuts: { n: 2, ok: 1 } } });
  });

  test('a reset on one side keeps only the other side\'s new answers', () => {
    expect(merge3({ total: 10 }, { total: 0 }, { total: 13 })).toEqual({ total: 3 });
  });

  test('lists keep additions and deletions from both sides, in time order', () => {
    const h = (id: string, time: number, note?: string) => ({ id, time, ...(note ? { note } : {}) });
    const base = [h('a', 1), h('b', 2), h('c', 3)];
    const local = [h('a', 1, 'mine'), h('c', 3), h('d', 5)]; // deleted b, noted a, added d
    const remote = [h('a', 1), h('b', 2), h('c', 3), h('e', 4)]; // added e
    expect(merge3(base, local, remote)).toEqual([h('a', 1, 'mine'), h('c', 3), h('e', 4), h('d', 5)]);
  });

  test('answer log entries without ids are matched by value', () => {
    const e = (t: number) => ({ t, k: 'post:mdf', ok: 1 });
    expect(merge3([e(1)], [e(1), e(3)], [e(1), e(2)])).toEqual([e(1), e(2), e(3)]);
  });

  test('a review card learned on one device is not brought back', () => {
    const card = { id: 'r:x', box: 4, due: '2026-12-01', added: 1 };
    expect(merge3([card], [], [card])).toEqual([]);
  });

  test('a card changed on both sides is taken whole from this device', () => {
    const c = (box: number) => ({ id: 'r:x', box, due: `d${box}`, added: 1 });
    expect(merge3([c(1)], [c(2)], [c(0)])).toEqual([c(2)]);
  });

  test('first sync of a device joins both sets', () => {
    const local = { 'poker.hands.v1': [{ id: 'a', time: 1 }], 'poker.postDrill.v1': { total: 2 } };
    const remote = { 'poker.hands.v1': [{ id: 'b', time: 2 }], 'poker.postDrill.v1': { total: 5 } };
    expect(mergeSnapshots(null, local, remote)).toEqual({ 'poker.hands.v1': [{ id: 'a', time: 1 }, { id: 'b', time: 2 }], 'poker.postDrill.v1': { total: 7 } });
  });

  test('first sync of an identical device does not double counters', () => {
    const s = { 'poker.postDrill.v1': { total: 5 } };
    expect(mergeSnapshots(null, s, s)).toEqual(s);
  });

  test('a best score keeps the higher value while the run count adds up', () => {
    const base = { 'poker.speed.v1': { best: 10, runs: 2 } };
    const local = { 'poker.speed.v1': { best: 14, runs: 3 } };
    const remote = { 'poker.speed.v1': { best: 12, runs: 4 } };
    expect(mergeSnapshots(base, local, remote)).toEqual({ 'poker.speed.v1': { best: 14, runs: 5 } });
  });

  test('a key removed on one side stays removed', () => {
    expect(mergeSnapshots({ k: [1] }, {}, { k: [1] })).toEqual({});
  });
});
