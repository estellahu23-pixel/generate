import { readFileSync, writeFileSync } from 'node:fs';
import { CLASSES } from './fasteval.mjs';
const M = JSON.parse(readFileSync('eq.json'));
const W = CLASSES.map((h) => (h.length === 2 ? 6 : h[2] === 's' ? 4 : 12) / 1326);
const n = 169;
const share = (r) => r.reduce((s, x, i) => s + x * W[i], 0);
const eqVs = (r) => { const tot = share(r); return M.map((row) => tot ? row.reduce((s, e, j) => s + e * r[j] * W[j], 0) / tot : 0.5); };

/** Pusher with k players behind (k=1: SB vs BB). Returns push freq and caller freqs (index 0..k-1 in act order). */
export function solve(k, S, ante, iters = 400) {
  const D = 1.5 + ante;
  const posted = Array.from({ length: k }, (_, q) => (q === k - 1 ? 1 : q === k - 2 ? 0.5 : 0));
  const pp = k === 1 ? 0.5 : 0;
  let P = new Array(n).fill(0.5), C = posted.map(() => new Array(n).fill(0.3));
  for (let t = 1; t <= iters; t++) {
    const a = 1 / (t + 1);
    // Push best response.
    const cs = C.map(share), ce = C.map(eqVs);
    const bp = new Array(n);
    for (let h = 0; h < n; h++) {
      let reach = 1, ev = 0;
      for (let q = 0; q < k; q++) {
        const pot = 2 * S + D - pp - posted[q];
        ev += reach * cs[q] * (ce[q][h] * pot - S);
        reach *= 1 - cs[q];
      }
      ev += reach * (D - pp);
      bp[h] = ev > -pp ? 1 : 0;
    }
    // Callers' best responses to the push range.
    const pe = eqVs(P);
    const bc = posted.map((pq) => pe.map((e) => (e * (2 * S + D - pp - pq) - S > -pq ? 1 : 0)));
    P = P.map((x, h) => x + a * (bp[h] - x));
    C = C.map((c, q) => c.map((x, h) => x + a * (bc[q][h] - x)));
  }
  return { P, C, posted };
}
if (process.argv[2] === 'test') {
  for (const [k, S, ante] of [[1, 10, 0], [1, 10, 1], [1, 15, 0], [5, 10, 0], [2, 10, 0]]) {
    const { P, C } = solve(k, S, ante);
    console.log(`k=${k} S=${S} ante=${ante}: push ${(share(P) * 100).toFixed(1)}%  calls ${C.map((c) => (share(c) * 100).toFixed(1) + '%').join(' ')}`);
  }
}
