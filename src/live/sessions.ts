/*
 * 线下记账: one entry per live session (buy-in, cash-out, hours, stakes, venue), and what they add up to.
 *
 * Win rates are given three ways: money per hour, big blinds per hour (comparable across stakes) and
 * big blinds per 100 hands. Live play deals about 30 hands an hour, so bb/100 is an estimate unless
 * the session has a hand count.
 *
 * The confidence range uses the usual model for poker results: each hour is an independent draw with
 * some standard deviation, so a session of h hours has variance h * sd^2. With few hours the range is
 * wide, which is the honest answer to "am I a winning player?".
 */

export interface Session {
  id: string;
  /** Start of the session (ms). */
  time: number;
  hours: number;
  /** As written on the table, e.g. "1/2", "2/5". */
  stakes: string;
  /** Size of the big blind in money. */
  bb: number;
  venue: string;
  buyIn: number;
  cashOut: number;
  /** Optional: hands played, when counted. */
  hands?: number;
  tags: string[];
  note: string;
}

/** A session in progress on this device. */
export interface LiveSession { start: number; stakes: string; bb: number; venue: string; buyIn: number }

export const KEY = 'poker.sessions.v1';
export const LIVE_KEY = 'poker.sessionLive.v1';
export const CUR_KEY = 'poker.sessionCur.v1';
export const HANDS_PER_HOUR = 30;

export const STATE_TAGS = [
  { id: 'tilt', name: '上头了' },
  { id: 'tired', name: '累 / 困' },
  { id: 'drink', name: '喝了酒' },
  { id: 'focus', name: '状态好' },
  { id: 'tough', name: '桌子很难' },
  { id: 'soft', name: '桌子很软' },
];
export const CURRENCIES = ['¥', '$', 'HK$', 'MOP', '€', '£'];

function read<T>(k: string, d: T): T {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
}
export const loadSessions = (): Session[] => read<Session[]>(KEY, []);
export function saveSessions(s: Session[]) {
  localStorage.setItem(KEY, JSON.stringify([...s].sort((a, b) => a.time - b.time)));
}
export const loadLive = (): LiveSession | null => read<LiveSession | null>(LIVE_KEY, null);
export function saveLive(l: LiveSession | null) {
  if (l) localStorage.setItem(LIVE_KEY, JSON.stringify(l)); else localStorage.removeItem(LIVE_KEY);
}
export const loadCur = (): string => read<string>(CUR_KEY, '¥');
export const saveCur = (c: string) => localStorage.setItem(CUR_KEY, JSON.stringify(c));

/** "1/2" -> 2, "2/5/10" -> 5 (the second number is the big blind). */
export function bbFromStakes(s: string): number | null {
  const n = s.split(/[/／-]/).map((x) => Number(x.trim())).filter((x) => Number.isFinite(x) && x > 0);
  return n.length >= 2 ? n[1] : null;
}

export const profit = (s: Session) => s.cashOut - s.buyIn;
export const bbWon = (s: Session) => (s.bb > 0 ? profit(s) / s.bb : 0);
export const handsOf = (s: Session) => s.hands ?? Math.round(s.hours * HANDS_PER_HOUR);

export interface Group { key: string; n: number; hours: number; profit: number; bbWon: number }
export interface Stats {
  n: number;
  hours: number;
  profit: number;
  perHour: number;
  bbPerHour: number;
  bb100: number;
  /** True when every session has a hand count. */
  bb100Exact: boolean;
  winning: number;
  best: Session | null;
  worst: Session | null;
  /** Largest fall from a high point of the running total, in money. */
  drawdown: number;
  /** Standard deviation per hour (bb), and the 95% range for the true bb/hour; null with too little data. */
  sdHour: number | null;
  range: [number, number] | null;
  /** Running total after each session, oldest first, with cumulative hours. */
  curve: { s: Session; hours: number; total: number }[];
  byStakes: Group[];
  byVenue: Group[];
  /** For each state tag used: bb/hour with that tag vs without. */
  byTag: { tag: string; n: number; withRate: number; withoutRate: number | null }[];
}

function group(list: Session[], keyOf: (s: Session) => string): Group[] {
  const m = new Map<string, Group>();
  for (const s of list) {
    const k = keyOf(s) || '未填';
    const g = m.get(k) ?? { key: k, n: 0, hours: 0, profit: 0, bbWon: 0 };
    g.n++; g.hours += s.hours; g.profit += profit(s); g.bbWon += bbWon(s);
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.hours - a.hours);
}

export function stats(all: Session[]): Stats {
  const list = [...all].sort((a, b) => a.time - b.time);
  const hours = list.reduce((t, s) => t + s.hours, 0);
  const total = list.reduce((t, s) => t + profit(s), 0);
  const bbTotal = list.reduce((t, s) => t + bbWon(s), 0);
  const hands = list.reduce((t, s) => t + handsOf(s), 0);
  const bbPerHour = hours ? bbTotal / hours : 0;

  let run = 0, peak = 0, dd = 0, h = 0;
  const curve = list.map((s) => {
    run += profit(s); h += s.hours;
    peak = Math.max(peak, run);
    dd = Math.max(dd, peak - run);
    return { s, hours: h, total: run };
  });

  let sdHour: number | null = null;
  let range: [number, number] | null = null;
  const timed = list.filter((s) => s.hours > 0);
  if (timed.length >= 3 && hours > 0) {
    const ss = timed.reduce((t, s) => t + (bbWon(s) - bbPerHour * s.hours) ** 2 / s.hours, 0);
    sdHour = Math.sqrt((ss / timed.length) * (timed.length / (timed.length - 1)));
    const half = (1.96 * sdHour) / Math.sqrt(hours);
    range = [bbPerHour - half, bbPerHour + half];
  }

  const tags = new Set(list.flatMap((s) => s.tags));
  const rate = (xs: Session[]) => {
    const hh = xs.reduce((t, s) => t + s.hours, 0);
    return hh ? xs.reduce((t, s) => t + bbWon(s), 0) / hh : null;
  };
  const byTag = [...tags].map((tag) => {
    const w = list.filter((s) => s.tags.includes(tag));
    const wo = list.filter((s) => !s.tags.includes(tag));
    return { tag, n: w.length, withRate: rate(w) ?? 0, withoutRate: rate(wo) };
  }).sort((a, b) => b.n - a.n);

  const by = (f: (a: Session, b: Session) => number) => (list.length ? [...list].sort(f)[0] : null);
  return {
    n: list.length, hours, profit: total,
    perHour: hours ? total / hours : 0,
    bbPerHour,
    bb100: hands ? (bbTotal / hands) * 100 : 0,
    bb100Exact: list.length > 0 && list.every((s) => s.hands !== undefined),
    winning: list.filter((s) => profit(s) > 0).length,
    best: by((a, b) => profit(b) - profit(a)),
    worst: by((a, b) => profit(a) - profit(b)),
    drawdown: dd,
    sdHour, range, curve,
    byStakes: group(list, (s) => s.stakes),
    byVenue: group(list, (s) => s.venue.trim()),
    byTag,
  };
}

/** Hours needed for the 95% range to be no wider than ±target bb/hour, at this standard deviation. */
export const hoursFor = (sdHour: number, target: number) => Math.ceil(((1.96 * sdHour) / target) ** 2);
