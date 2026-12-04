// A card is an integer 0..51: rank = card >> 2 (0 = "2" ... 12 = "A"), suit = card & 3.
export type Card = number;

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc'; // spades, hearts, diamonds, clubs
export const SUIT_SYMBOLS = ['♠', '♥', '♦', '♣'];

export const rankOf = (c: Card) => c >> 2;
export const suitOf = (c: Card) => c & 3;
export const makeCard = (rank: number, suit: number): Card => (rank << 2) | suit;

export function cardToString(c: Card): string {
  return RANKS[rankOf(c)] + SUITS[suitOf(c)];
}

export function parseCard(s: string): Card {
  const r = RANKS.indexOf(s[0].toUpperCase());
  const su = SUITS.indexOf(s[1].toLowerCase());
  if (r < 0 || su < 0) throw new Error(`Bad card: ${s}`);
  return makeCard(r, su);
}

export const parseCards = (s: string): Card[] => s.trim().split(/\s+/).filter(Boolean).map(parseCard);

export function freshDeck(): Card[] {
  return Array.from({ length: 52 }, (_, i) => i);
}

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** "AKs", "QQ", "T9o" style label for two hole cards. */
export function handLabel(a: Card, b: Card): string {
  const [hi, lo] = rankOf(a) >= rankOf(b) ? [a, b] : [b, a];
  const r1 = RANKS[rankOf(hi)], r2 = RANKS[rankOf(lo)];
  if (rankOf(hi) === rankOf(lo)) return r1 + r2;
  return r1 + r2 + (suitOf(hi) === suitOf(lo) ? 's' : 'o');
}
