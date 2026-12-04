import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Answer, DrillOptions, DrillStats, emptyStats, grade, loadDrillStats, nextQuestion, Pool, Question, recordAnswer,
  saveDrillStats, situation, Verdict, weakSpots,
} from '../gto/drill';
import { freqOf, SPOT_BY_ID, SpotKind } from '../gto/ranges';
import { CardView } from './common';
import { describeFreq, FreqBar, RangeGrid } from './Ranges';

const KINDS: [SpotKind, string][] = [
  ['rfi', 'Open 开池'],
  ['vsOpen', '面对 Open'],
  ['vs3bet', '面对 3Bet'],
];
const POOLS: [Pool, string][] = [
  ['edge', '边缘牌'],
  ['all', '全部手牌'],
  ['mistakes', '错题'],
];
const OPTS_KEY = 'poker.drillOpts.v1';

function loadOpts(): Omit<DrillOptions, 'spotId'> {
  try {
    const o = JSON.parse(localStorage.getItem(OPTS_KEY) || 'null');
    if (o && Array.isArray(o.kinds) && o.kinds.length && typeof o.pool === 'string') return o;
  } catch { /* fall through */ }
  return { kinds: ['rfi', 'vsOpen', 'vs3bet'], pool: 'edge' };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const VERDICT_TEXT: Record<Verdict, string> = { correct: '正确', mixed: '可以，但不是主要打法', wrong: '不对' };

export default function Drill({ lockedSpot, onLock, onUnlock, onOpenChart }: {
  lockedSpot?: string;
  onLock: (spotId: string) => void;
  onUnlock: () => void;
  onOpenChart: (spotId: string, hand: string) => void;
}) {
  const [base, setBase] = useState(loadOpts);
  const opts: DrillOptions = useMemo(() => ({ ...base, spotId: lockedSpot }), [base, lockedSpot]);
  const [stats, setStats] = useState<DrillStats>(loadDrillStats);
  const [q, setQ] = useState<Question>(() => nextQuestion(opts, stats));
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [session, setSession] = useState({ n: 0, ok: 0, streak: 0 });

  useEffect(() => localStorage.setItem(OPTS_KEY, JSON.stringify(base)), [base]);

  // New question whenever the question pool changes.
  const optsKey = `${opts.kinds.join()}|${opts.pool}|${opts.spotId ?? ''}`;
  useEffect(() => {
    setQ((prev) => nextQuestion(opts, loadDrillStats(), prev));
    setAnswer(null);
  }, [optsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const spot = SPOT_BY_ID.get(q.spotId)!;
  const f = freqOf(spot, q.hand);
  const verdict = answer ? grade(spot, q.hand, answer) : null;
  const missCount = stats.mistakes.length;

  const submit = useCallback((a: Answer) => {
    if (answer) return;
    const v = grade(spot, q.hand, a);
    const ok = v !== 'wrong';
    const streak = ok ? session.streak + 1 : 0;
    setAnswer(a);
    setSession((s) => ({ n: s.n + 1, ok: s.ok + (ok ? 1 : 0), streak }));
    setStats((s) => {
      const next = recordAnswer(s, q, v, streak);
      saveDrillStats(next);
      return next;
    });
  }, [answer, spot, q, session.streak]);

  const next = useCallback(() => {
    if (opts.pool === 'mistakes' && !stats.mistakes.length) setBase((b) => ({ ...b, pool: 'edge' }));
    setQ((prev) => nextQuestion(opts, stats, prev));
    setAnswer(null);
  }, [opts, stats]);

  // Keyboard: F / C / R to answer, Enter or Space for the next question.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, select, textarea')) return;
      const k = e.key.toLowerCase();
      if (!answer) {
        if (k === 'f') submit('fold');
        else if (k === 'c' && spot.call.size > 0) submit('call');
        else if (k === 'r') submit('raise');
      } else if (k === 'enter' || k === ' ' || k === 'n') {
        if (t.tagName === 'BUTTON' && k !== 'n') return; // let the focused button handle it
        e.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answer, submit, next, spot]);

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

  const btnClass = (a: Answer, base: string) => {
    if (!answer) return base;
    const v = grade(spot, q.hand, a);
    return `${base} ${a === answer ? 'picked' : ''} ${f[a] > 0 ? (v === 'correct' ? 'is-best' : v === 'mixed' ? 'is-mixed' : '') : ''}`;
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
        <section className="panel drill-card">
          <div className="drill-meta">
            <span className="drill-tag">{spot.title}</span>
            <span className="muted">6 人桌 · 100BB</span>
          </div>
          <p className="drill-situation">{situation(spot)}</p>
          <div className="drill-hand">
            <div className="drill-cards">{q.cards.map((c) => <CardView key={c} card={c} />)}</div>
            <div className="drill-hand-label">{q.hand}</div>
          </div>

          <div className="buttons drill-buttons">
            <button className={btnClass('fold', 'fold')} onClick={() => submit('fold')} disabled={!!answer}>
              Fold <kbd>F</kbd>
            </button>
            {spot.call.size > 0 && (
              <button className={btnClass('call', 'call')} onClick={() => submit('call')} disabled={!!answer}>
                Call <kbd>C</kbd>
              </button>
            )}
            <button className={btnClass('raise', 'raise')} onClick={() => submit('raise')} disabled={!!answer}>
              {spot.raiseLabel} <kbd>R</kbd>
            </button>
          </div>

          {answer && verdict && (
            <div className={`drill-result ${verdict}`} role="status">
              <div className="drill-verdict">
                <span className="verdict-mark" aria-hidden="true">{verdict === 'wrong' ? '×' : '✓'}</span>
                {VERDICT_TEXT[verdict]}
              </div>
              <FreqBar f={f} className="lg" />
              <div className="drill-freqs">{describeFreq(spot, f)}</div>
              <p className="drill-explain">{explain(verdict, answer, f, spot.raiseLabel)}</p>
              <div className="drill-next">
                <button className="primary" onClick={next} ref={(el) => el?.focus({ preventScroll: true })}>下一题 <kbd>Enter</kbd></button>
                <button className="link" onClick={() => onOpenChart(spot.id, q.hand)}>在范围表中查看</button>
              </div>
            </div>
          )}
        </section>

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

          {answer && (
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

function explain(v: Verdict, a: Answer, f: { raise: number; call: number; fold: number }, raiseLabel: string): string {
  const name = (x: Answer) => (x === 'raise' ? raiseLabel : x === 'call' ? 'Call' : 'Fold');
  const best = (['raise', 'call', 'fold'] as Answer[]).reduce((m, x) => (f[x] > f[m] ? x : m), 'raise');
  if (v === 'correct') {
    return f[a] >= 0.999 ? `这手牌在这个场景总是 ${name(a)}。` : `这是混合手牌，${name(a)} 占 ${pct(f[a])}，你的选择是主要打法。`;
  }
  if (v === 'mixed') return `${name(a)} 只占 ${pct(f[a])}，偶尔这样打没问题，但主要打法是 ${name(best)}（${pct(f[best])}）。不计入错题。`;
  return f[a] > 0
    ? `${name(a)} 只占 ${pct(f[a])}，太少了，应该 ${name(best)}（${pct(f[best])}）。已加入错题。`
    : `范围表里这手牌从不 ${name(a)}，应该 ${name(best)}（${pct(f[best])}）。已加入错题。`;
}
