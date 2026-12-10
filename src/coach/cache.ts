import { analyzePostflop, Decision } from './coach';
import type { HandRecord } from '../storage';

// Postflop grading runs an equity simulation per decision, so the results are kept per hand id.

const CACHE_KEY = 'poker.coach.v2';
export type Cache = Record<string, Decision[]>;
export function loadCache(): Cache {
  localStorage.removeItem('poker.coach.v1'); // graded before bets and checks were
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch { return {}; }
}
export function saveCache(c: Cache, ids: Set<string>) {
  // Drop entries for hands that were deleted.
  const kept: Cache = {};
  for (const id of Object.keys(c)) if (ids.has(id)) kept[id] = c[id];
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(kept)); } catch { /* full: fine, it is only a cache */ }
}

/** Postflop decisions for a single hand, from the cache or computed now. */
export function postflopFor(h: HandRecord): Decision[] {
  const c = loadCache();
  if (c[h.id]) return c[h.id];
  const ds = analyzePostflop(h);
  c[h.id] = ds;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* ignore */ }
  return ds;
}


/** Postflop decisions already computed for a hand, without computing anything. */
export const cachedPostflop = (h: HandRecord): Decision[] | undefined => loadCache()[h.id];

/** Keep postflop decisions graded elsewhere (the table grades them as you play). */
export function storePostflop(id: string, ds: Decision[]) {
  const c = loadCache();
  c[id] = ds;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* ignore */ }
}
