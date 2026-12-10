import { mergeSnapshots, same, Snapshot } from './merge';

/*
 * Sync between devices. Every device that knows the same sync code shares one encrypted copy on the server.
 *   - The sync code never leaves the browser: the server address is a hash of it, and the data is
 *     encrypted (AES-GCM, key derived from the code) before upload, so the server only stores ciphertext.
 *   - Each sync pulls, merges three-way against the last synced copy (kept in IndexedDB) and pushes.
 *     The server only accepts a push based on its current revision, so two devices can't overwrite each other.
 */

/** What is synced. Per-device things (open tab, table in progress, half-done session, drafts) are not. */
export const SYNC_KEYS = [
  'poker.hands.v1',
  'poker.trainLog.v1',
  'poker.srs.v1',
  'poker.drill.v1',
  'poker.postDrill.v1',
  'poker.visited.v1',
  'poker.dailyGoal.v1',
  'poker.settings.v1',
  'poker.opponents.v1',
  'poker.speed.v1',
  'poker.blindStats.v1',
  'poker.mySpots.v1',
  'poker.sessions.v1',
  'poker.sessionCur.v1',
];

declare const __SINGLE_FILE__: boolean;
/** Sync is for the online version only (the offline file has no server to talk to). */
export const SYNC_AVAILABLE = typeof __SINGLE_FILE__ !== 'undefined' && !__SINGLE_FILE__
  && typeof location !== 'undefined' && location.protocol.startsWith('http') && !!globalThis.crypto?.subtle;

const CFG_KEY = 'poker.sync.v1';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

export interface SyncCfg { code: string }
export type Status = 'off' | 'syncing' | 'ok' | 'error';
export interface Counts { hands: number; answers: number; cards: number }
export interface SyncState {
  status: Status; at: number | null; error: string | null; dataVersion: number;
  /** What the server holds after the last successful sync, and its revision (for the diagnostics line). */
  server: (Counts & { rev: number }) | null;
}

// ---------------- Code ----------------

export function newCode(): string {
  const r = crypto.getRandomValues(new Uint8Array(16));
  const s = Array.from(r, (x) => ALPHABET[x % ALPHABET.length]).join('');
  return s.match(/.{4}/g)!.join('-');
}

/** Normalise what the user typed: case, spaces and dashes don't matter. Returns null if it isn't a code. */
export function parseCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== 16 || [...s].some((c) => !ALPHABET.includes(c))) return null;
  return s.match(/.{4}/g)!.join('-');
}

export const joinLink = (code: string) => `${location.origin}${location.pathname}#sync=${code}`;

export function codeFromHash(): string | null {
  const m = /[#&]sync=([A-Za-z0-9-]+)/.exec(location.hash);
  return m ? parseCode(m[1]) : null;
}

// ---------------- Crypto ----------------

const enc = new TextEncoder();
const keyCache = new Map<string, Promise<{ id: string; key: CryptoKey }>>();

function keysFor(code: string) {
  let p = keyCache.get(code);
  if (!p) {
    p = (async () => {
      const raw = code.replace(/-/g, '');
      const digest = await crypto.subtle.digest('SHA-256', enc.encode(`poker-sync-id:${raw}`));
      const id = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      const material = await crypto.subtle.importKey('raw', enc.encode(raw), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: enc.encode('poker-sync-salt-v1'), iterations: 200_000, hash: 'SHA-256' },
        material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
      );
      return { id, key };
    })();
    keyCache.set(code, p);
  }
  return p;
}

const canZip = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function toB64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function encrypt(key: CryptoKey, snap: Snapshot): Promise<string> {
  let data: Uint8Array = enc.encode(JSON.stringify(snap));
  if (canZip) data = await pipe(data, new CompressionStream('gzip'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data as BufferSource));
  const all = new Uint8Array(12 + ct.length);
  all.set(iv);
  all.set(ct, 12);
  return `${canZip ? 'g1' : 'p1'}:${toB64(all)}`;
}

async function decrypt(key: CryptoKey, blob: string): Promise<Snapshot> {
  const [kind, b64] = blob.split(':');
  const all = fromB64(b64);
  let data: Uint8Array = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, key, all.subarray(12)));
  if (kind === 'g1') data = await pipe(data, new DecompressionStream('gzip'));
  return JSON.parse(new TextDecoder().decode(data));
}

// ---------------- Last synced copy (IndexedDB: it can be several MB) ----------------

interface Base { code: string; rev: number; snap: Snapshot; at: number }

function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('poker-sync', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { db.close(); resolve(req.result as T); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}
const loadBase = () => idb<Base | undefined>('readonly', (s) => s.get('base'));
const saveBase = (b: Base) => idb('readwrite', (s) => s.put(b, 'base'));
const clearBase = () => idb('readwrite', (s) => s.delete('base'));

// ---------------- Local data ----------------

function readLocal(): Snapshot {
  const out: Snapshot = {};
  for (const k of SYNC_KEYS) {
    const raw = localStorage.getItem(k);
    if (raw === null) continue;
    try { out[k] = JSON.parse(raw); } catch { /* unreadable value: leave it out */ }
  }
  return out;
}

let writing = false;
function writeLocal(snap: Snapshot) {
  writing = true;
  try {
    for (const k of SYNC_KEYS) {
      if (k in snap) localStorage.setItem(k, JSON.stringify(snap[k]));
      else localStorage.removeItem(k);
    }
  } finally {
    writing = false;
  }
}

/** What this device holds, so two devices can be compared at a glance. */
export function countsOf(snap: Snapshot): Counts {
  const n = (k: string) => (Array.isArray(snap[k]) ? (snap[k] as unknown[]).length : 0);
  return { hands: n('poker.hands.v1'), answers: n('poker.trainLog.v1'), cards: n('poker.srs.v1') };
}
export const localSummary = (): Counts => countsOf(readLocal());

// ---------------- State ----------------

export function loadCfg(): SyncCfg | null {
  try {
    const c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
    return c && typeof c.code === 'string' && parseCode(c.code) ? c : null;
  } catch {
    return null;
  }
}

let state: SyncState = { status: loadCfg() ? 'syncing' : 'off', at: null, error: null, dataVersion: 0, server: null };
const listeners = new Set<() => void>();
function set(p: Partial<SyncState>) {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getState = () => state;

const MESSAGES: Record<string, string> = {
  'no-storage': '服务器还没有配置存储空间，暂时不能同步（需要在 Railway 给服务挂一个 Volume）。挂好后会自动同步，同步码不用改。',
  'too-large': '数据太大，超过了服务器的上限。',
  'too-many': '同步太频繁，稍后会自动再试。',
  'bad-code': '这个同步码的数据解不开，请确认同步码是否正确。',
  offline: '连不上服务器（可能没网），恢复后会自动同步。',
  'http-502': '服务器正在重启（比如刚更新或刚改过设置），过一两分钟再点「立即同步」。',
  'http-503': '服务器正在重启，过一两分钟再点「立即同步」。',
};

class SyncError extends Error {}

// ---------------- Sync ----------------

let running: Promise<void> | null = null;
let again = false;

/** Pull, merge and push. Concurrent calls are folded into one more round. */
export function syncNow(): Promise<void> {
  if (!loadCfg()) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    set({ status: 'syncing' });
    try {
      do { again = false; await once(); } while (again);
      set({ status: 'ok', at: Date.now(), error: null });
    } catch (e) {
      const code = e instanceof SyncError ? e.message : 'offline';
      set({ status: 'error', error: MESSAGES[code] ?? `同步失败（${code}）` });
    }
  })().finally(() => { running = null; });
  return running;
}

async function api(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new SyncError('offline');
  }
}

async function once() {
  const cfg = loadCfg();
  if (!cfg) return;
  const { id, key } = await keysFor(cfg.code);
  const url = `./api/sync/${id}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await api(`${url}?t=${Date.now()}`); // the query keeps any older service worker from serving a cached copy
    let remote: Snapshot | null = null, remoteRev = 0;
    if (res.ok) {
      const j = await res.json();
      remoteRev = j.rev ?? 0;
      if (typeof j.blob === 'string') {
        try { remote = await decrypt(key, j.blob); } catch { throw new SyncError('bad-code'); }
      }
    } else {
      throw new SyncError((await res.json().catch(() => ({}))).error ?? `http-${res.status}`);
    }

    const stored = await loadBase().catch(() => undefined);
    const base = stored && stored.code === cfg.code ? stored : undefined;
    const local = readLocal();
    const merged = !remote || (base && base.rev === remoteRev) ? local : mergeSnapshots(base?.snap ?? null, local, remote);

    if (!same(merged, local)) {
      // Something was saved while we were waiting on the network: start over with it.
      if (!same(readLocal(), local)) { again = true; return; }
      writeLocal(merged);
      set({ dataVersion: state.dataVersion + 1 });
    }
    if (remote && same(merged, remote)) {
      await saveBase({ code: cfg.code, rev: remoteRev, snap: merged, at: Date.now() });
      set({ server: { ...countsOf(merged), rev: remoteRev } });
      return;
    }
    const put = await api(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base: remoteRev, blob: await encrypt(key, merged) }),
    });
    if (put.status === 409) continue; // another device synced in between: merge again
    if (!put.ok) throw new SyncError((await put.json().catch(() => ({}))).error ?? `http-${put.status}`);
    const { rev } = await put.json();
    await saveBase({ code: cfg.code, rev, snap: merged, at: Date.now() });
    set({ server: { ...countsOf(merged), rev } });
    return;
  }
  throw new SyncError('busy');
}

/** True if the server already holds data for this code (false: a typo, or nothing uploaded yet). Null if it can't tell. */
export async function codeHasData(code: string): Promise<boolean | null> {
  try {
    const { id } = await keysFor(code);
    const res = await fetch(`./api/sync/${id}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return ((await res.json()).rev ?? 0) > 0;
  } catch {
    return null;
  }
}

/** Turn sync on with a code (new or from another device) and sync right away. */
export async function enable(code: string): Promise<void> {
  localStorage.setItem(CFG_KEY, JSON.stringify({ code }));
  await clearBase().catch(() => {});
  await syncNow();
}

/** Stop syncing on this device. The data on this device stays. */
export async function disable(): Promise<void> {
  localStorage.removeItem(CFG_KEY);
  await clearBase().catch(() => {});
  set({ status: 'off', at: null, error: null, server: null });
}

// ---------------- Triggers ----------------

let timer = 0;
function schedule(ms = 4000) {
  clearTimeout(timer);
  timer = window.setTimeout(() => { syncNow(); }, ms);
}

let started = false;
/** Watch for saves and for the app coming back to the foreground. Call once at startup. */
export function startSync() {
  if (started) return;
  started = true;
  const set0 = Storage.prototype.setItem, rm0 = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (k: string, v: string) {
    set0.call(this, k, v);
    if (this === localStorage && !writing && SYNC_KEYS.includes(k) && loadCfg()) schedule();
  };
  Storage.prototype.removeItem = function (k: string) {
    rm0.call(this, k);
    if (this === localStorage && !writing && SYNC_KEYS.includes(k) && loadCfg()) schedule();
  };
  let lastPull = 0;
  const pull = () => {
    if (!loadCfg() || Date.now() - lastPull < 5_000) return;
    lastPull = Date.now();
    syncNow();
  };
  document.addEventListener('visibilitychange', () => {
    if (!loadCfg()) return;
    if (document.visibilityState === 'hidden') { clearTimeout(timer); syncNow(); return; }
    pull();
  });
  // Coming back to the window from another app (no visibility change on desktop).
  window.addEventListener('focus', pull);
  window.addEventListener('pageshow', pull);
  window.addEventListener('online', () => { if (loadCfg()) syncNow(); });
  window.setInterval(() => { if (document.visibilityState === 'visible') pull(); }, 60_000);
}
