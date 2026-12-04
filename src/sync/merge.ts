/*
 * Three-way merge of the synced data.
 *
 * `base` is what both devices agreed on at the last successful sync, `local` is this device now,
 * `remote` is what the server holds now. Whatever changed on only one side is taken from that side;
 * when both changed the same value:
 *   - numbers (counters) add both sides' increases: remote + (local - base); `bestStreak` takes the max;
 *   - lists are merged item by item (by id), so additions and deletions from both sides survive;
 *   - objects are merged key by key;
 *   - anything else (a setting changed on both devices) keeps this device's value.
 */

type J = unknown;

const isObj = (x: J): x is Record<string, J> => typeof x === 'object' && x !== null && !Array.isArray(x);

export function same(a: J, b: J): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as J[];
    return a.length === bb.length && a.every((x, i) => same(x, bb[i]));
  }
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, J>)[k], (b as Record<string, J>)[k]));
}

/** Identity of a list item: its id, or a spot + hand pair, or the whole value. */
export function idOf(x: J): string {
  if (isObj(x)) {
    if (typeof x.id === 'string') return `id:${x.id}`;
    if (typeof x.spotId === 'string' && typeof x.hand === 'string') return `sh:${x.spotId}|${x.hand}`;
  }
  return `v:${JSON.stringify(x)}`;
}

const timeOf = (x: J): number | null => {
  if (!isObj(x)) return null;
  for (const k of ['t', 'time', 'added']) if (typeof x[k] === 'number') return x[k] as number;
  return null;
};

function mergeList(base: J[], local: J[], remote: J[]): J[] {
  const B = new Map(base.map((x) => [idOf(x), x]));
  const L = new Map(local.map((x) => [idOf(x), x]));
  const R = new Map(remote.map((x) => [idOf(x), x]));
  const out: J[] = [];
  const seen = new Set<string>();
  // Remote order first, then items only this device has.
  for (const id of [...R.keys(), ...L.keys()]) {
    if (seen.has(id)) continue;
    seen.add(id);
    const b = B.get(id), l = L.get(id), r = R.get(id);
    const inB = B.has(id), inL = L.has(id), inR = R.has(id);
    if (inB) {
      if (!inL || !inR) continue; // deleted on one side
      // An item changed on both sides (a review card answered on both devices) is taken whole from this device.
      out.push(same(l, b) ? r : l);
    } else {
      out.push(inL ? l : r);
    }
  }
  // Keep time order where the items carry a time (hands, answer log, review cards).
  if (out.length && out.every((x) => timeOf(x) !== null)) {
    out.sort((a, b) => timeOf(a)! - timeOf(b)!);
  }
  return out;
}

export function merge3(base: J, local: J, remote: J, key = ''): J {
  if (same(local, remote)) return local;
  if (base !== undefined && same(local, base)) return remote;
  if (base !== undefined && same(remote, base)) return local;
  if (local === undefined) return remote;
  if (remote === undefined) return local;

  if (typeof local === 'number' && typeof remote === 'number') {
    // Records keep the higher value; every other number is a counter and adds up.
    if (key === 'bestStreak' || key === 'best') return Math.max(local, remote);
    const b = typeof base === 'number' ? base : 0;
    return remote + (local - b);
  }
  if (Array.isArray(local) && Array.isArray(remote)) {
    return mergeList(Array.isArray(base) ? base : [], local, remote);
  }
  if (isObj(local) && isObj(remote)) {
    const b = isObj(base) ? base : {};
    const out: Record<string, J> = {};
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const inB = k in b;
      // A key removed on one side and untouched on the other stays removed.
      if (inB && !(k in local) && same(remote[k], b[k])) continue;
      if (inB && !(k in remote) && same(local[k], b[k])) continue;
      const v = merge3(inB ? b[k] : undefined, local[k], remote[k], k);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return local;
}

export type Snapshot = Record<string, J>;

/** Merge whole snapshots (one entry per storage key). A missing base means the first sync of this device. */
export function mergeSnapshots(base: Snapshot | null, local: Snapshot, remote: Snapshot): Snapshot {
  const out: Snapshot = {};
  for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    const b = base ? base[k] : undefined;
    if (base && k in base && !(k in local) && same(remote[k], b)) continue;
    if (base && k in base && !(k in remote) && same(local[k], b)) continue;
    const v = merge3(b, local[k], remote[k], k);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
