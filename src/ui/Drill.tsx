import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DrillOptions, DrillStats, emptyStats, loadDrillStats, nextQuestion, Pool, Question, recordAnswer,
  saveDrillStats, Verdict, weakSpots,
} from '../gto/drill';
import { DEPTH_KINDS, SPOT_BY_ID, SpotKind } from '../gto/ranges';
import { recordRange } from '../train/record';
import { RangeGrid } from './Ranges';
import { preChapterFor } from '../learn/preflop-guide';
import { RangeQuestionCard } from './questions';

const KINDS: [SpotKind, string][] = [
  ['rfi', 'Open 开池'],
  ['vsOpen', '面对 Open'],
  ['vs3bet', '面对 3Bet'],
  ['rfi9', '9 人桌 Open'],
  ['iso', '面对 Limp'],
  ['bvb', '盲注对抗'],
  ['push', '短筹码全下'],
  ['callpush', '面对全下'],
];
const POOLS: [Pool, string][] = [
  ['edge', '边缘牌'],
  ['all', '全部手牌'],
  ['mistakes', '错题'],
];
const OPTS_KEY = 'poker.drillOpts.v1';

/** Open the drill on the next visit with only these chart kinds selected. */
export function focusDrillKinds(kinds: DrillOptions['kinds']) {
  localStorage.setItem(OPTS_KEY, JSON.stringify({ ...loadOpts(), kinds }));
}

function loadOpts(): Omit<DrillOptions, 'spotId'> {
  try {
    const o = JSON.parse(localStorage.getItem(OPTS_KEY) || 'null');
    if (o && Array.isArray(o.kinds) && o.kinds.length && typeof o.pool === 'string') return o;
  } catch { /* fall through */ }
  return { kinds: ['rfi', 'vsOpen', 'vs3bet'], pool: 'edge' };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export default function Drill({ lockedSpot, onLock, onUnlock, onOpenChart, onLearn }: {
  onLearn: (id: string) => void;
  lockedSpot?: string;
  onLock: (spotId: string) => void;
  onUnlock: () => void;
  onOpenChart: (spotId: string, hand: string) => void;
}) {
  const [base, setBase] = useState(loadOpts);
  const opts: DrillOptions = useMemo(() => ({ ...base, spotId: lockedSpot }), [base, lockedSpot]);
  const [stats, setStats] = useState<DrillStats>(loadDrillStats);
  const [q, setQ] = useState<Question>(() => nextQuestion(opts, stats));
  const [answered, setAnswered] = useState(false);
  const [qn, setQn] = useState(0);
  const [session, setSession] = useState({ n: 0, ok: 0, streak: 0 });

  useEffect(() => localStorage.setItem(OPTS_KEY, JSON.stringify(base)), [base]);

  // New question whenever the question pool changes.
  const optsKey = `${opts.kinds.join()}|${opts.pool}|${opts.spotId ?? ''}|${opts.depth ?? 100}`;
  useEffect(() => {
    setQ((prev) => nextQuestion(opts, loadDrillStats(), prev));
    setAnswered(false);
    setQn((n) => n + 1);
  }, [optsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const spot = SPOT_BY_ID.get(q.spotId)!;
  const ch = preChapterFor(spot.kind);
  const missCount = stats.mistakes.length;

  const onAnswer = useCallback((v: Verdict) => {
    const ok = v !== 'wrong';
    const streak = ok ? session.streak + 1 : 0;
    setAnswered(true);
    setSession((s) => ({ n: s.n + 1, ok: s.ok + (ok ? 1 : 0), streak }));
    setStats((s) => {
      const next = recordAnswer(s, q, v, streak);
      saveDrillStats(next);
      return next;
    });
    recordRange(q, v);
  }, [q, session.streak]);

  const next = useCallback(() => {
    if (opts.pool === 'mistakes' && !stats.mistakes.length) setBase((b) => ({ ...b, pool: 'edge' }));
    setQ((prev) => nextQuestion(opts, stats, prev));
    setAnswered(false);
    setQn((n) => n + 1);
  }, [opts, stats]);

  const toggleKind = (k: SpotKind) =>
    setBase((b) => {
      const kinds = b.kinds.includes(k) ? b.kinds.filter((x) => x !== k) : [...b.kinds, k];
      return kinds.length ? { ...b, kinds } : b;
    });

  const weak = weakSpots(stats);
  const lockedTitle = lockedSpot ? SPOT_BY_ID.get(lockedSpot)?.title : undefined;
  const resetStats = () => {
    if (!confirm('清空所有练习记录和错题？')) return;
    const e = emptyStats();
    saveDrillStats(e);
    setStats(e);
    setSession({ n: 0, ok: 0, streak: 0 });
  };

  return (
    <div className="drill">
      <section className="panel drill-controls">
        {lockedTitle ? (
          <div className="picker">
            <span className="picker-label">只练</span>
            <span className="lock-chip">{lockedTitle}<button className="link" onClick={onUnlock}>取消</button></span>
          </div>
        ) : (
          <div className="picker">
            <span className="picker-label">场景</span>
            <div className="chips">
              {KINDS.map(([k, name]) => (
                <button key={k} className={`chip ${base.kinds.includes(k) ? 'active' : ''}`} aria-pressed={base.kinds.includes(k)} onClick={() => toggleKind(k)}>{name}</button>
              ))}
            </div>
          </div>
        )}
        {!lockedTitle && base.kinds.some((k) => DEPTH_KINDS.includes(k)) && (
          <div className="picker">
            <span className="picker-label">筹码深度</span>
            <div className="seg-group" role="radiogroup" aria-label="筹码深度">
              {([40, 100, 200] as const).map((d) => (
                <button key={d} role="radio" aria-checked={(base.depth ?? 100) === d} className={(base.depth ?? 100) === d ? 'active' : ''} onClick={() => setBase((b) => ({ ...b, depth: d }))}
                  title="只影响 Open、面对 Open、面对 3Bet 三类">{d}BB</button>
              ))}
            </div>
          </div>
        )}
        <div className="picker">
          <span className="picker-label">出题</span>
          <div className="seg-group">
            {POOLS.map(([p, name]) => (
              <button key={p} className={base.pool === p ? 'active' : ''} aria-pressed={base.pool === p} onClick={() => setBase((b) => ({ ...b, pool: p }))}
                disabled={p === 'mistakes' && missCount === 0} title={p === 'edge' ? '只出范围边界附近和混合频率的手牌，最有练习价值' : undefined}>
                {name}{p === 'mistakes' ? ` ${missCount}` : ''}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="drill-body">
        <RangeQuestionCard
          key={qn}
          q={q}
          onAnswer={onAnswer}
          onNext={next}
          learn={ch && <button className="link" onClick={() => onLearn(ch.id)}>看不懂？先看讲解</button>}
          extra={<>
            <button className="link" onClick={() => onOpenChart(spot.id, q.hand)}>在范围表中查看</button>
            {ch && <button className="link" onClick={() => onLearn(ch.id)}>讲解：{ch.title}</button>}
          </>}
        />

        <aside className="drill-side">
          <section className="panel drill-stats">
            <h3>本次练习</h3>
            <div className="drill-stat-row">
              <div><b>{session.n ? pct(session.ok / session.n) : '–'}</b><span>正确率（{session.ok}/{session.n}）</span></div>
              <div><b>{session.streak}</b><span>连续答对</span></div>
            </div>
            <div className="drill-stat-row sub">
              <div><b>{stats.total ? pct(stats.correct / stats.total) : '–'}</b><span>累计（{stats.total} 题）</span></div>
              <div><b>{stats.bestStreak}</b><span>最长连对</span></div>
            </div>
          </section>

          {answered && (
            <section className="panel drill-mini">
              <h3>{spot.title}</h3>
              <RangeGrid spot={spot} hand={q.hand} compact />
            </section>
          )}

          <section className="panel drill-weak">
            <h3>薄弱场景</h3>
            {weak.length ? (
              <ul>
                {weak.map((w) => (
                  <li key={w.spot.id}>
                    <span>{w.spot.title}</span>
                    <span className="weak-rate">{pct(w.rate)} · {w.n} 题</span>
                    <button className="link" onClick={() => onLock(w.spot.id)}>专练</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">每个场景答满 5 题后，这里会列出正确率最低的场景。</p>
            )}
            {stats.total > 0 && <button className="link danger-link" onClick={resetStats}>清空练习记录</button>}
          </section>
        </aside>
      </div>
    </div>
  );
}

