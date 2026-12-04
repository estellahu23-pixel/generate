import { useCallback, useEffect, useRef, useState } from 'react';
import { loadPStats, nextPQuestion, PQuestion, PType, PTYPES, recordP, savePStats } from '../postflop/drills';
import { recordPost } from '../train/record';
import { CardView } from './common';
import { CardRow } from './questions';

/*
 * 限时速练: 60 seconds of quick reading questions. Answer and the next one appears at once;
 * the misses are explained at the end. Counts towards the normal drill stats and review.
 */

export const SPEED_TYPES: PType[] = ['handname', 'showdown', 'draw', 'outs', 'rule24', 'potodds'];
const SECONDS = 60;
const KEY = 'poker.speed.v1';

/** Only a record and a counter, so the sync merge can combine two devices (max and sum). */
export interface SpeedRecord { best: number; runs: number }
export function loadSpeed(): SpeedRecord {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s.best === 'number') return s;
  } catch { /* ignore */ }
  return { best: 0, runs: 0 };
}

interface Miss { q: PQuestion; picked: number }

export default function Speed() {
  const [rec, setRec] = useState<SpeedRecord>(loadSpeed);
  const [types, setTypes] = useState<PType[]>(SPEED_TYPES);
  const [phase, setPhase] = useState<'ready' | 'run' | 'done'>('ready');
  const [q, setQ] = useState<PQuestion | null>(null);
  const [qn, setQn] = useState(0);
  const [left, setLeft] = useState(SECONDS);
  const [score, setScore] = useState({ n: 0, ok: 0 });
  const [misses, setMisses] = useState<Miss[]>([]);
  const [flash, setFlash] = useState<'ok' | 'bad' | null>(null);
  const endAt = useRef(0);
  const scoreRef = useRef(score);
  scoreRef.current = score;

  const start = () => {
    setScore({ n: 0, ok: 0 });
    setMisses([]);
    setQ(nextPQuestion(types));
    setQn((n) => n + 1);
    endAt.current = Date.now() + SECONDS * 1000;
    setLeft(SECONDS);
    setPhase('run');
  };

  const finish = useCallback(() => {
    setPhase('done');
    const s = scoreRef.current;
    setRec((r) => {
      const n: SpeedRecord = { best: Math.max(r.best, s.ok), runs: r.runs + 1 };
      localStorage.setItem(KEY, JSON.stringify(n));
      return n;
    });
  }, []);

  useEffect(() => {
    if (phase !== 'run') return;
    const id = setInterval(() => {
      const l = Math.max(0, Math.ceil((endAt.current - Date.now()) / 1000));
      setLeft(l);
      if (l <= 0) { clearInterval(id); finish(); }
    }, 200);
    return () => clearInterval(id);
  }, [phase, finish]);

  const answer = useCallback((i: number) => {
    if (!q || phase !== 'run') return;
    const ok = i === q.answer || !!q.accept?.includes(i);
    setScore((s) => ({ n: s.n + 1, ok: s.ok + (ok ? 1 : 0) }));
    if (!ok) setMisses((m) => [...m, { q, picked: i }]);
    const st = recordP(loadPStats(), q.type, ok, 0);
    savePStats(st);
    recordPost(q, ok);
    setFlash(ok ? 'ok' : 'bad');
    setTimeout(() => setFlash(null), 250);
    setQ(nextPQuestion(types));
    setQn((n) => n + 1);
  }, [q, phase, types]);

  useEffect(() => {
    if (phase !== 'run' || !q) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= q.options.length) { e.preventDefault(); answer(n - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, q, answer]);

  const toggle = (t: PType) => setTypes((ts) => (ts.includes(t) ? (ts.length > 1 ? ts.filter((x) => x !== t) : ts) : [...ts, t]));
  const name = (t: PType) => PTYPES.find((p) => p.type === t)!.name;

  if (phase === 'ready' || phase === 'done') {
    const last = phase === 'done' ? score : null;
    return (
      <div className="speed">
        <section className="panel speed-intro">
          {last ? (
            <>
              <div className="speed-score">
                <div><b>{last.ok}</b><span>答对</span></div>
                <div><b>{last.n ? Math.round((last.ok / last.n) * 100) : 0}%</b><span>正确率（{last.ok}/{last.n}）</span></div>
                <div><b>{rec.best}</b><span>最好成绩{last.ok >= rec.best && last.ok > 0 ? ' · 新纪录' : ''}</span></div>
              </div>
            </>
          ) : (
            <>
              <h3>限时速练 · {SECONDS} 秒</h3>
              <p className="muted">牌桌上没有时间慢慢数。{SECONDS} 秒里尽量多答：认牌型、谁赢、认听牌、数 Outs、2/4 法则、Pot Odds。答完马上出下一题，错题最后一起讲。按数字键 1–4 作答更快。</p>
              {rec.runs > 0 && <p className="speed-best">最好成绩 <b>{rec.best}</b> 题 · 已练 {rec.runs} 轮</p>}
            </>
          )}
          <div className="picker">
            <span className="picker-label">题型</span>
            <div className="chips">
              {SPEED_TYPES.map((t) => (
                <button key={t} className={`chip ${types.includes(t) ? 'active' : ''}`} aria-pressed={types.includes(t)} onClick={() => toggle(t)}>{name(t)}</button>
              ))}
            </div>
          </div>
          <button className="primary big" onClick={start}>{last ? '再来一轮' : '开始'}</button>
        </section>

        {last && misses.length > 0 && (
          <section className="panel speed-misses">
            <h3>错了 {misses.length} 题</h3>
            <ol>
              {misses.map(({ q: m, picked }, i) => (
                <li key={i}>
                  <div className="speed-miss-head">
                    <span className="drill-tag">{name(m.type)}</span>
                    <span>{m.prompt}</span>
                  </div>
                  {(m.hero || m.board) && (
                    <div className="speed-miss-cards">
                      {m.hero && <span>你 {m.hero.map((c) => <CardView key={c} card={c} small />)}</span>}
                      {m.villain && <span>对手 {m.villain.map((c) => <CardView key={c} card={c} small />)}</span>}
                      {m.board && <span>公共牌 {m.board.map((c) => <CardView key={c} card={c} small />)}</span>}
                    </div>
                  )}
                  <div className="speed-miss-ans">你选 <s>{m.options[picked]}</s>，答案 <b>{m.options[m.answer]}</b></div>
                  <p className="muted">{m.explain}</p>
                </li>
              ))}
            </ol>
          </section>
        )}
        {last && last.n > 0 && misses.length === 0 && <section className="panel"><p>全对。错题会自动进入复习，这轮没有。</p></section>}
      </div>
    );
  }

  return (
    <div className="speed">
      <div className="speed-bar" role="timer" aria-live="off">
        <div className="speed-time"><b>{left}</b> 秒</div>
        <div className="speed-track"><div className="speed-fill" style={{ transform: `scaleX(${left / SECONDS})` }} /></div>
        <div className="speed-count">答对 <b>{score.ok}</b> / {score.n}</div>
        <button className="link" onClick={finish}>结束</button>
      </div>
      {q && (
        <section key={qn} className={`panel drill-card speed-card ${flash ? `flash-${flash}` : ''}`}>
          <div className="drill-meta"><span className="drill-tag">{name(q.type)}</span></div>
          <p className="drill-situation">{q.prompt}</p>
          {(q.hero || q.board) && (
            <div className="pf-table">
              {q.hero && <CardRow label="你" cards={q.hero} />}
              {q.villain && <CardRow label="对手" cards={q.villain} />}
              {q.board && <CardRow label="公共牌" cards={q.board} />}
            </div>
          )}
          {q.pot !== undefined && (
            <div className="pf-money">
              <div><span>底池</span><b>{q.pot}BB</b></div>
              {q.bet !== undefined && <div><span>对手下注</span><b>{q.bet}BB</b></div>}
            </div>
          )}
          <div className={`pf-options n${q.options.length}`}>
            {q.options.map((o, i) => (
              <button key={o} className="pf-option" onClick={() => answer(i)}><kbd>{i + 1}</kbd>{o}</button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
