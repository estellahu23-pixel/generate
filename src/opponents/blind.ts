import { BotStyle } from '../ai/bot';

/*
 * 盲猜对手: the table deals the five opponents random hidden types. You read them from the HUD and
 * from how they play, write down a guess for each seat, and reveal when you are ready.
 */

export const BOT_STYLES: BotStyle[] = ['tag', 'lag', 'nit', 'station', 'fish'];

export interface BlindRound {
  id: number;
  /** Seats 1-5. */
  styles: BotStyle[];
  guesses: Record<number, BotStyle | ''>;
  revealed: boolean;
}

/** Random types with repeats allowed, but at least three different ones so there is something to tell apart. */
export function newRound(rng: () => number = Math.random): BlindRound {
  for (;;) {
    const styles = Array.from({ length: 5 }, () => BOT_STYLES[Math.floor(rng() * BOT_STYLES.length)]);
    if (new Set(styles).size >= 3) return { id: Date.now(), styles, guesses: {}, revealed: false };
  }
}

export type GuessResult = 'right' | 'close' | 'wrong' | 'none';
/** Station and fish are both loose-passive and are played the same way, so mixing them up is close enough. */
export function gradeGuess(guess: BotStyle | '' | undefined, actual: BotStyle): GuessResult {
  if (!guess) return 'none';
  if (guess === actual) return 'right';
  const lp = new Set<BotStyle>(['station', 'fish']);
  return lp.has(guess) && lp.has(actual) ? 'close' : 'wrong';
}

const ROUND_KEY = 'poker.blindRound.v1';
const STATS_KEY = 'poker.blindStats.v1';

export function loadRound(): BlindRound | null {
  try {
    const r = JSON.parse(localStorage.getItem(ROUND_KEY) || 'null');
    return r && Array.isArray(r.styles) && r.styles.length === 5 ? r : null;
  } catch { return null; }
}
export const saveRound = (r: BlindRound | null) => (r ? localStorage.setItem(ROUND_KEY, JSON.stringify(r)) : localStorage.removeItem(ROUND_KEY));

/** Counters only, so two devices merge by adding. */
export interface BlindStats { rounds: number; seats: number; right: number; close: number }
export function loadBlindStats(): BlindStats {
  try {
    const s = JSON.parse(localStorage.getItem(STATS_KEY) || 'null');
    if (s && typeof s.rounds === 'number') return s;
  } catch { /* ignore */ }
  return { rounds: 0, seats: 0, right: 0, close: 0 };
}
export const saveBlindStats = (s: BlindStats) => localStorage.setItem(STATS_KEY, JSON.stringify(s));
