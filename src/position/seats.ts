/*
 * Seats and order of action at a 6- or 9-handed table.
 * The button moves one seat to the left (clockwise) every hand, so each player's position moves the other way:
 * BB → SB → BTN → CO → HJ → … → UTG → BB.
 */

export type TableSize = 6 | 9;

/** Seats clockwise from the button. */
export const SEATS: Record<TableSize, string[]> = {
  6: ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO'],
  9: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO'],
};

/** Preflop: UTG first, the big blind last. */
export const preflopOrder = (n: TableSize) => [...SEATS[n].slice(3), ...SEATS[n].slice(0, 3)];
/** Postflop: the small blind first, the button last. */
export const postflopOrder = (n: TableSize) => [...SEATS[n].slice(1), SEATS[n][0]];

/** Where a player sits on the next hand. */
export const nextHand = (n: TableSize, pos: string) => {
  const s = SEATS[n];
  return s[(s.indexOf(pos) - 1 + s.length) % s.length];
};

/** Whether `a` acts after `b` on the flop. */
export const hasPosition = (n: TableSize, a: string, b: string) => postflopOrder(n).indexOf(a) > postflopOrder(n).indexOf(b);

export const GROUP: Record<string, 'early' | 'mid' | 'late' | 'blind'> = {
  SB: 'blind', BB: 'blind', CO: 'late', BTN: 'late', UTG: 'early', 'UTG+1': 'early', 'UTG+2': 'early', HJ: 'mid', LJ: 'mid',
};

/** HJ is an early seat at a 6-handed table and a middle seat at a full one. */
export const groupOf = (n: TableSize, pos: string) => (n === 6 && pos === 'HJ' ? 'early' : GROUP[pos]);
