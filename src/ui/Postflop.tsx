import { useCallback, useEffect, useState } from 'react';
import { Card } from '../engine/cards';
import { emptyPStats, loadPStats, nextPQuestion, PQuestion, PStats, PType, PTYPES, recordP, savePStats } from '../postflop/drills';
import { CardView } from './common';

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

function CardRow({ label, cards, best }: { label: string; cards: Card[]; best?: Card[] }) {
  return (
    <div className="pf-row">
      <span className="pf-label">{label}</span>
      <div className="pf-cards">
        {cards.map((c) => <CardView key={c} card={c} highlight={!!best && best.includes(c)} dim={!!best && !best.includes(c)} />)}
      </div>
    </div>
  );
}

export default function Postflop() {
  const [types, setTypes] = useState<PType[]>(loadTypes);
  const [q, setQ] = useState<PQuestion>(() => nextPQuestion(types));
  const [picked, setPicked] = useState<number | null>(null);
  const [stats, setStats] = useState<PStats>(loadPStats);
  const [session, setSession] = useState({ n: 0, ok: 0, streak: 0 });

  useEffect(() => localStorage.setItem(TYPES_KEY, JSON.stringify(types)), [types]);
  const typesKey = types.join();
  useEffect(() => { setQ(nextPQuestion(types)); setPicked(null); }, [typesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = useCallback((i: number) => {
    if (picked !== null) return;
    const ok = i === q.answer;
    const streak = ok ? session.streak + 1 : 0;
    setPicked(i);
    setSession((s) => ({ n: s.n + 1, ok: s.ok + (ok ? 1 : 0), streak }));
    setStats((s) => { const n = recordP(s, q.type, ok, streak); savePStats(n); return n; });
  }, [picked, q, session.streak]);

  const next = useCallback(() => { setQ(nextPQuestion(types)); setPicked(null); }, [types]);

  // Keyboard: 1-4 to answer, Enter / Space / N for the next question.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, select, textarea')) return;
      const k = e.key.toLowerCase();
      if (picked === null) {
        const n = Number(k);
        if (n >= 1 && n <= q.options.length) submit(n - 1);
      } else if (k === 'enter' || k === ' ' || k === 'n') {
        if (t.tagName === 'BUTTON' && k !== 'n') return;
        e.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picked, q, submit, next]);

  const toggle = (t: PType) => setTypes((ts) => (ts.includes(t) ? (ts.length > 1 ? ts.filter((x) => x !== t) : ts) : [...ts, t]));
  const only = (t: PType) => setTypes([t]);
  const ok = picked !== null && picked === q.answer;
  const meta = PTYPES.find((t) => t.type === q.type)!;
  const reset = () => {
    if (!confirm('清空翻后训练的记录？')) return;
    const e = emptyPStats(); savePStats(e); setStats(e); setSession({ n: 0, ok: 0, streak: 0 });
  };
  const sd = q.shown;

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
        <section className="panel drill-card">
          <div className="drill-meta">
            <span className="drill-tag">{meta.group} · {meta.name}</span>
            <span className="muted">{meta.desc}</span>
          </div>
          <p className="drill-situation">{q.prompt}</p>

          {(q.hero || q.board) && (
            <div className="pf-table">
              {q.hero && <CardRow label="你" cards={q.hero} best={picked !== null ? sd?.[0].best : undefined} />}
              {q.villain && <CardRow label="对手" cards={q.villain} best={picked !== null ? sd?.[1].best : undefined} />}
              {q.board && <CardRow label="公共牌" cards={q.board} />}
            </div>
          )}
          {q.pot !== undefined && (
            <div className="pf-money">
              <div><span>底池</span><b>{q.pot}BB</b></div>
              <div><span>{q.type === 'bluff' ? '你下注' : '对手下注'}</span><b>{q.bet}BB</b></div>
            </div>
          )}

          <div className={`pf-options n${q.options.length}`}>
            {q.options.map((o, i) => (
              <button key={o} disabled={picked !== null}
                className={['pf-option', picked === i && 'picked', picked !== null && i === q.answer && 'is-best'].filter(Boolean).join(' ')}
                onClick={() => submit(i)}>
                <kbd>{i + 1}</kbd>{o}
              </button>
            ))}
          </div>

          {picked !== null && (
            <div className={`drill-result ${ok ? 'correct' : 'wrong'}`} role="status">
              <div className="drill-verdict">
                <span className="verdict-mark" aria-hidden="true">{ok ? '✓' : '×'}</span>
                {ok ? '正确' : `不对，答案是 ${q.options[q.answer]}`}
              </div>
              {q.formula && <div className="pf-formula">{q.formula}</div>}
              <p className="drill-explain">{q.explain}</p>
              {sd && (
                <div className="pf-shown">
                  {sd.map((s) => (
                    <div key={s.who}>
                      <span className="pf-label">{s.who}</span>
                      <div className="pf-best"><b>{s.name}</b><span className="pf-outs-cards">{s.best.map((c) => <CardView key={c} card={c} small />)}</span></div>
                    </div>
                  ))}
                </div>
              )}
              {q.outs && (
                <div className="pf-outs">
                  <span className="pf-label">Outs {q.outs.length}</span>
                  <div className="pf-outs-cards">{q.outs.map((o) => <CardView key={o.card} card={o.card} small />)}</div>
                  {!!q.ties?.length && (
                    <>
                      <span className="pf-label">平分 {q.ties.length}</span>
                      <div className="pf-outs-cards">{q.ties.map((c) => <CardView key={c} card={c} small dim />)}</div>
                    </>
                  )}
                </div>
              )}
              <div className="drill-next">
                <button className="primary" onClick={next} ref={(el) => el?.focus({ preventScroll: true })}>下一题 <kbd>Enter</kbd></button>
                {types.length > 1 && <button className="link" onClick={() => only(q.type)}>只练「{meta.name}」</button>}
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
