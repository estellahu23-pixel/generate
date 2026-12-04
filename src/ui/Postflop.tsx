import { useCallback, useEffect, useState } from 'react';
import { emptyPStats, loadPStats, nextPQuestion, PQuestion, PStats, PType, PTYPES, recordP, savePStats } from '../postflop/drills';
import { guideLinkFor } from '../learn/preflop-guide';
import { recordPost } from '../train/record';
import BoardLab from './BoardLab';
import Speed from './Speed';
import { PostflopQuestionCard } from './questions';

const TYPES_KEY = 'poker.postDrillTypes.v1';
const GROUPS = [...new Set(PTYPES.map((t) => t.group))];
const pct = (x: number) => `${Math.round(x * 100)}%`;

function loadTypes(): PType[] {
  try {
    const t = JSON.parse(localStorage.getItem(TYPES_KEY) || 'null');
    if (Array.isArray(t) && t.length && t.every((x) => PTYPES.some((p) => p.type === x))) return t;
  } catch { /* ignore */ }
  return PTYPES.map((t) => t.type);
}

const MODE_KEY = 'poker.postflopMode.v1';
type Mode = 'drill' | 'speed' | 'lab';

/** Open the drill on the next visit with only these question types selected. */
export function focusPostflop(types: PType[]) {
  localStorage.setItem(TYPES_KEY, JSON.stringify(types));
  localStorage.setItem(MODE_KEY, 'drill');
}

export default function Postflop({ onLearn }: { onLearn: (id: string) => void }) {
  const [mode, setModeState] = useState<Mode>(() => { const m = localStorage.getItem(MODE_KEY); return m === 'lab' || m === 'speed' ? m : 'drill'; });
  const setMode = (m: Mode) => { localStorage.setItem(MODE_KEY, m); setModeState(m); };
  const sw = (
    <div className="seg-group mode-switch" role="tablist" aria-label="模式">
      <button role="tab" aria-selected={mode === 'drill'} className={mode === 'drill' ? 'active' : ''} onClick={() => setMode('drill')}>练习</button>
      <button role="tab" aria-selected={mode === 'speed'} className={mode === 'speed' ? 'active' : ''} onClick={() => setMode('speed')}>限时速练</button>
      <button role="tab" aria-selected={mode === 'lab'} className={mode === 'lab' ? 'active' : ''} onClick={() => setMode('lab')}>牌面分析器</button>
    </div>
  );
  return <>{sw}{mode === 'lab' ? <BoardLab /> : mode === 'speed' ? <Speed /> : <PostflopDrill onLearn={onLearn} />}</>;
}

function PostflopDrill({ onLearn }: { onLearn: (id: string) => void }) {
  const [types, setTypes] = useState<PType[]>(loadTypes);
  const [q, setQ] = useState<PQuestion>(() => nextPQuestion(types));
  const [qn, setQn] = useState(0);
  const [stats, setStats] = useState<PStats>(loadPStats);
  const [session, setSession] = useState({ n: 0, ok: 0, streak: 0 });

  useEffect(() => localStorage.setItem(TYPES_KEY, JSON.stringify(types)), [types]);
  const typesKey = types.join();
  useEffect(() => { setQ(nextPQuestion(types)); setQn((n) => n + 1); }, [typesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const onAnswer = useCallback((ok: boolean) => {
    const streak = ok ? session.streak + 1 : 0;
    setSession((s) => ({ n: s.n + 1, ok: s.ok + (ok ? 1 : 0), streak }));
    setStats((s) => { const n = recordP(s, q.type, ok, streak); savePStats(n); return n; });
    recordPost(q, ok);
  }, [q, session.streak]);

  const next = useCallback(() => { setQ(nextPQuestion(types)); setQn((n) => n + 1); }, [types]);

  const toggle = (t: PType) => setTypes((ts) => (ts.includes(t) ? (ts.length > 1 ? ts.filter((x) => x !== t) : ts) : [...ts, t]));
  const only = (t: PType) => setTypes([t]);
  const meta = PTYPES.find((t) => t.type === q.type)!;
  const ch = guideLinkFor(q.type);
  const reset = () => {
    if (!confirm('清空翻后训练的记录？')) return;
    const e = emptyPStats(); savePStats(e); setStats(e); setSession({ n: 0, ok: 0, streak: 0 });
  };

  return (
    <div className="drill postflop">
      <section className="panel drill-controls">
        {GROUPS.map((g) => (
          <div className="picker" key={g}>
            <span className="picker-label">{g}</span>
            <div className="chips">
              {PTYPES.filter((t) => t.group === g).map((t) => (
                <button key={t.type} className={`chip ${types.includes(t.type) ? 'active' : ''}`} aria-pressed={types.includes(t.type)}
                  title={t.desc} onClick={() => toggle(t.type)}>{t.name}</button>
              ))}
            </div>
          </div>
        ))}
      </section>

      <div className="drill-body">
        <PostflopQuestionCard
          key={qn}
          q={q}
          onAnswer={onAnswer}
          onNext={next}
          learn={ch && <button className="link learn-link" onClick={() => onLearn(ch.id)}>看不懂？先看讲解</button>}
          extra={<>
            {types.length > 1 && <button className="link" onClick={() => only(q.type)}>只练「{meta.name}」</button>}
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

          <section className="panel drill-weak">
            <h3>各题型正确率</h3>
            <ul className="pf-type-stats">
              {PTYPES.map((t) => {
                const s = stats.byType[t.type];
                const r = s && s.n ? s.ok / s.n : null;
                return (
                  <li key={t.type}>
                    <span>{t.name}</span>
                    <span className={`weak-rate ${r !== null && r < 0.7 && s!.n >= 5 ? '' : 'fine'}`}>{r === null ? '还没练' : `${pct(r)} · ${s!.n} 题`}</span>
                    <button className="link" onClick={() => only(t.type)}>专练</button>
                  </li>
                );
              })}
            </ul>
            {stats.total > 0 && <button className="link danger-link" onClick={reset}>清空练习记录</button>}
          </section>

          <section className="panel pf-cheat">
            <h3>公式卡</h3>
            <dl>
              <dt>Pot Odds（跟注需要的胜率）</dt><dd>跟注额 ÷（底池 + 对手下注 + 跟注额）</dd>
              <dt>MDF（最少防守）</dt><dd>底池 ÷（底池 + 下注）</dd>
              <dt>诈唬比例（River）</dt><dd>下注 ÷（底池 + 2 × 下注）</dd>
              <dt>2/4 法则</dt><dd>一张牌：Outs × 2；两张牌：Outs × 4</dd>
            </dl>
            <table className="pf-sizes">
              <thead><tr><th>下注</th><th>需要胜率</th><th>MDF</th></tr></thead>
              <tbody>
                {[[1 / 3, '1/3'], [1 / 2, '1/2'], [2 / 3, '2/3'], [3 / 4, '3/4'], [1, 'Pot']].map(([f, l]) => (
                  <tr key={l as string}><td>{l === 'Pot' ? 'Pot' : `${l} Pot`}</td><td>{pct((f as number) / (1 + 2 * (f as number)))}</td><td>{pct(1 / (1 + (f as number)))}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="pf-outs-table">
              常见 Outs：同花听牌 9 · 两头顺 8 · 卡顺 4 · 同花 + 两头顺 15 · 两张高牌 6
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
