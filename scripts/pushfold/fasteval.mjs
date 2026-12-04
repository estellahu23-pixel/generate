// Fast 7-card score: higher is better. cards are 0..51, rank = c>>2, suit = c&3.
const topBits = (m, n) => { let out = 0, k = 0; for (let r = 12; r >= 0 && k < n; r--) if (m >> r & 1) { out = out * 16 + r; k++; } while (k++ < n) out *= 16; return out; };
const strHigh = (m) => { for (let h = 12; h >= 4; h--) if (((m >> (h - 4)) & 31) === 31) return h; if ((m & 15) === 15 && (m & 4096)) return 3; return -1; };
const cnt = new Int8Array(13), sm = new Int32Array(4), sc = new Int8Array(4);
export function score7(c) {
  cnt.fill(0); sm.fill(0); sc.fill(0); let all = 0;
  for (let i = 0; i < c.length; i++) { const r = c[i] >> 2, s = c[i] & 3; cnt[r]++; sm[s] |= 1 << r; sc[s]++; all |= 1 << r; }
  const B = 16 ** 5;
  for (let s = 0; s < 4; s++) if (sc[s] >= 5) {
    const h = strHigh(sm[s]); if (h >= 0) return 8 * B + h * 65536;
    var flush = 5 * B + topBits(sm[s], 5);
  }
  let q = -1, t1 = -1, t2 = -1, p1 = -1, p2 = -1;
  for (let r = 12; r >= 0; r--) { const n = cnt[r]; if (n === 4) q = r; else if (n === 3) { if (t1 < 0) t1 = r; else if (t2 < 0) t2 = r; } else if (n === 2) { if (p1 < 0) p1 = r; else if (p2 < 0) p2 = r; } }
  if (q >= 0) return 7 * B + q * 65536 + topBits(all & ~(1 << q), 1) * 4096;
  if (t1 >= 0 && (t2 >= 0 || p1 >= 0)) return 6 * B + t1 * 65536 + Math.max(t2, p1) * 4096;
  if (flush !== undefined) return flush;
  const sh = strHigh(all); if (sh >= 0) return 4 * B + sh * 65536;
  if (t1 >= 0) return 3 * B + t1 * 65536 + topBits(all & ~(1 << t1), 2) * 256;
  if (p2 >= 0) return 2 * B + p1 * 65536 + p2 * 4096 + topBits(all & ~(1 << p1) & ~(1 << p2), 1) * 256;
  if (p1 >= 0) return 1 * B + p1 * 65536 + topBits(all & ~(1 << p1), 3) * 16;
  return topBits(all, 5);
}
export const RANKS = '23456789TJQKA';
const lab = (hi, lo, k) => RANKS[hi] + RANKS[lo] + (hi === lo ? '' : k);
export const CLASSES = Array.from({ length: 169 }, (_, i) => { const r = Math.floor(i / 13), c = i % 13, a = 12 - r, b = 12 - c; return a === b ? lab(a, a, '') : a > b ? lab(a, b, 's') : lab(b, a, 'o'); });
export function combos(label) {
  const hi = RANKS.indexOf(label[0]), lo = RANKS.indexOf(label[1]), out = [];
  for (let s1 = 0; s1 < 4; s1++) for (let s2 = 0; s2 < 4; s2++) {
    if (hi === lo) { if (s2 <= s1) continue; }
    else if (label[2] === 's' ? s1 !== s2 : s1 === s2) continue;
    out.push([hi * 4 + s1, lo * 4 + s2]);
  }
  return out;
}
