import { Worker } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
const N = +process.argv[2] || 6000, W = 4;
const pairs = []; for (let i = 0; i < 169; i++) for (let j = i + 1; j < 169; j++) pairs.push([i, j]);
const parts = Array.from({ length: W }, (_, k) => pairs.filter((_, x) => x % W === k));
const res = await Promise.all(parts.map((p, k) => new Promise((ok, bad) => { const w = new Worker(new URL('./eqworker.mjs', import.meta.url), { workerData: { pairs: p, N, seed: 12345 + k * 7919 } }); w.on('message', ok); w.on('error', bad); })));
const M = Array.from({ length: 169 }, () => new Array(169).fill(0.5));
for (const part of res) for (const [i, j, e] of part) { M[i][j] = e; M[j][i] = 1 - e; }
writeFileSync('eq.json', JSON.stringify(M));
console.log('done');
