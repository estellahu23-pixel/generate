import { parentPort, workerData } from 'node:worker_threads';
import { score7, CLASSES, combos } from './fasteval.mjs';
const { pairs, N } = workerData;
const C = CLASSES.map(combos);
let seed = workerData.seed >>> 0;
const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
const used = new Uint8Array(52), a = new Array(7), b = new Array(7);
const out = [];
for (const [i, j] of pairs) {
  // Enumerate all compatible combo pairs, spread samples evenly over them.
  const cp = [];
  for (const x of C[i]) for (const y of C[j]) if (x[0] !== y[0] && x[0] !== y[1] && x[1] !== y[0] && x[1] !== y[1]) cp.push([x, y]);
  const per = Math.max(1, Math.ceil(N / cp.length));
  let w = 0, n = 0;
  for (const [x, y] of cp) {
    for (let k = 0; k < per; k++) {
      used.fill(0); used[x[0]] = used[x[1]] = used[y[0]] = used[y[1]] = 1;
      a[0] = x[0]; a[1] = x[1]; b[0] = y[0]; b[1] = y[1];
      for (let m = 2; m < 7; m++) { let c; do c = (rnd() * 52) | 0; while (used[c]); used[c] = 1; a[m] = b[m] = c; }
      const s1 = score7(a), s2 = score7(b);
      w += s1 > s2 ? 1 : s1 === s2 ? 0.5 : 0; n++;
    }
  }
  out.push([i, j, w / n]);
}
parentPort.postMessage(out);
