import { describe, expect, it } from 'vitest';
import { PTYPES } from '../postflop/drills';
import { GUIDE } from './postflop-guide';

describe('postflop guide', () => {
  it('has a chapter for every postflop question type', () => {
    for (const t of PTYPES) expect(guideLinkFor(t.type), t.type).toBeTruthy();
  });
  it('uses unique chapter ids and block headings', () => {
    expect(new Set(GUIDE.map((c) => c.id)).size).toBe(GUIDE.length);
    for (const c of GUIDE) expect(new Set(c.blocks.map((b) => b.h)).size, c.id).toBe(c.blocks.length);
  });
});

import { guideLinkFor, PRE_GUIDE, preChapterFor } from './preflop-guide';
import { SPOT_BY_ID, SPOTS } from '../gto/ranges';

describe('preflop guide', () => {
  it('has a chapter for every chart kind and valid chart links', () => {
    for (const k of new Set(SPOTS.map((s) => s.kind))) expect(preChapterFor(k), k).toBeTruthy();
    for (const c of PRE_GUIDE) if (c.chart) expect(SPOT_BY_ID.has(c.chart), c.chart).toBe(true);
  });
  it('does not reuse ids from the postflop guide', () => {
    const ids = [...PRE_GUIDE, ...GUIDE].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
