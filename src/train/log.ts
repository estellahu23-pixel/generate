/*
 * Every drill answer, in one compact log. Daily progress, the streak and
 * "recent accuracy" for the learning path are all computed from it.
 *
 * Keys: range:rfi | range:vsOpen | range:vs3bet | post:<type>
 */

export interface LogEntry { t: number; k: string; ok: 0 | 1 }

const KEY = 'poker.trainLog.v1';
const MAX = 10000;

export function loadLog(): LogEntry[] {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}

export function logAnswer(k: string, ok: boolean, now = Date.now()) {
  const l = loadLog();
  l.push({ t: now, k, ok: ok ? 1 : 0 });
  try {
    localStorage.setItem(KEY, JSON.stringify(l.length > MAX ? l.slice(-MAX) : l));
  } catch { /* storage full: progress tracking is best effort */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('poker-train'));
}

export const clearLog = () => localStorage.removeItem(KEY);

// ---------------- Days ----------------

const pad = (n: number) => String(n).padStart(2, '0');
/** Local calendar day, YYYY-MM-DD. */
export const dayKey = (t: number | Date = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}

export function byDay(log: LogEntry[]): Map<string, { n: number; ok: number }> {
  const m = new Map<string, { n: number; ok: number }>();
  for (const e of log) {
    const k = dayKey(e.t);
    const v = m.get(k) ?? { n: 0, ok: 0 };
    v.n++; v.ok += e.ok;
    m.set(k, v);
  }
  return m;
}

/** Consecutive days reaching the goal, ending today (or yesterday, if today is not done yet). */
export function streak(days: Map<string, { n: number }>, goal: number, today = dayKey()): number {
  let d = (days.get(today)?.n ?? 0) >= goal ? today : addDays(today, -1);
  let s = 0;
  while ((days.get(d)?.n ?? 0) >= goal) { s++; d = addDays(d, -1); }
  return s;
}

/** Accuracy over the last `n` answers whose key is in `keys`. */
export function recent(log: LogEntry[], keys: string[], n: number): { count: number; ok: number } {
  let count = 0, ok = 0;
  for (let i = log.length - 1; i >= 0 && count < n; i--) {
    if (keys.includes(log[i].k)) { count++; ok += log[i].ok; }
  }
  return { count, ok };
}

const GOAL_KEY = 'poker.dailyGoal.v1';
export const loadGoal = () => {
  const g = Number(localStorage.getItem(GOAL_KEY));
  return [10, 20, 30, 50].includes(g) ? g : 20;
};
export const saveGoal = (g: number) => localStorage.setItem(GOAL_KEY, String(g));
