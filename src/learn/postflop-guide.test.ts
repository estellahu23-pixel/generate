import { describe, expect, it } from 'vitest';
import { PTYPES } from '../postflop/drills';
import { chapterFor, GUIDE } from './postflop-guide';

describe('postflop guide', () => {
  it('has a chapter for every postflop question type', () => {
    for (const t of PTYPES) expect(chapterFor(t.type), t.type).toBeTruthy();
  });
  it('uses unique chapter ids and block headings', () => {
    expect(new Set(GUIDE.map((c) => c.id)).size).toBe(GUIDE.length);
    for (const c of GUIDE) expect(new Set(c.blocks.map((b) => b.h)).size, c.id).toBe(c.blocks.length);
  });
});
