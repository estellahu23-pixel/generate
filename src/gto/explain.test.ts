import { describe, expect, it } from 'vitest';
import { familyOf, whyLines } from './explain';
import { ALL_HANDS, SPOTS, SPOT_BY_ID } from './ranges';

describe('why lines', () => {
  it('families', () => {
    expect(familyOf('86s').hands).toContain('T8s');
    expect(familyOf('K5o').hands[0]).toBe('KQo');
    expect(familyOf('22').hands).toHaveLength(13);
  });

  it('names the boundary hand and what lies between', () => {
    const [first] = whyLines(SPOT_BY_ID.get('rfi-HJ')!, '86s');
    expect(first).toMatch(/只玩到 \S+s/);
    expect(first).not.toContain('低一档');
  });

  it('every spot and hand gets 3-4 non-empty lines (2 in the BB facing a limp, which never folds; one more at 40/200BB)', () => {
    for (const s of SPOTS) for (const h of ALL_HANDS) {
      const l = whyLines(s, h);
      expect(l.length).toBeGreaterThanOrEqual(s.id === 'iso-BB' || s.id === 'bvb-BB' ? 2 : 3);
      expect(l.length).toBeLessThanOrEqual(s.depth ? 5 : 4);
      expect(l.every((x) => x.length > 10 && !x.includes('undefined'))).toBe(true);
    }
  });
});
