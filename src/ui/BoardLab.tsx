import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, freshDeck, shuffle } from '../engine/cards';
import { CalcResult, marginOfError } from '../engine/calc';
import {
  adviceLines, Analysis, CLASS_NAMES, CLASSES, MATCHUP_BY_ID, MATCHUPS, PLAN_NAMES, planFor, startBoard,
} from '../postflop/board';
import { CardPicker, CardSlot } from './cardpick';

const KEY = 'poker.boardLab.v1';
const pct = (x: number) => `${Math.round(x * 100)}%`;

function load(): { id: string; board: (Card | null)[] } {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && MATCHUP_BY_ID.has(s.id) && Array.isArray(s.board) && s.board.length === 4) return s;
  } catch { /* ignore */ }
  return { id: 'srp-BTN-BB', board: [null, null, null, null] };
}

const SLOT_LABELS = ['Flop', 'Flop', 'Flop', 'Turn'];

export default function BoardLab() {
  const [id, setId] = useState(() => load().id);
  const [board, setBoard] = useState<(Card | null)[]>(() => load().board);
  const [active, setActive] = useState(0);
  const [eq, setEq] = useState<CalcResult | null>(null);
  const raf = useRef(0);
  useEffect(() => localStorage.setItem(KEY, JSON.stringify({ id, board })), [id, board]);

  const m = MATCHUP_BY_ID.get(id)!;
  // Only a full flop (and optionally the turn) in order counts.
  const known = board[0] !== null && board[1] !== null && board[2] !== null
    ? (board[3] !== null ? (board as Card[]) : (board.slice(0, 3) as Card[]))
    : null;
  const key = known ? `${id}|${known.join(',')}` : '';
  const base = useMemo(() => (known ? startBoard(m, known) : null), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    cancelAnimationFrame(raf.current);
    setEq(null);
    if (!base) return;
    const tick = () => {
      const r = base.calc.step(14);
      setEq(r);
      if (!r.done) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [base]);

  const used = new Set(board.filter((c): c is Card => c !== null));
  const pickCard = (c: Card) => {
    const b = [...board];
    b[active] = c;
    setBoard(b);
    const nextEmpty = b.findIndex((x) => x === null);
    setActive(nextEmpty >= 0 ? nextEmpty : active);
  };
  const clickSlot = (i: number) => {
    if (i === active && board[i] !== null) { const b = [...board]; b[i] = null; setBoard(b); }
    setActive(i);
  };
  const randomFlop = () => {
    const d = shuffle(freshDeck());
    setBoard([d[0], d[1], d[2], null]);
    setActive(3);
  };

  const a: Analysis | null = base && eq ? { m, board: known!, eqPfr: eq.equity[0], pfr: base.pfr, caller: base.caller, tex: base.tex, pfrIP: base.pfrIP } : null;
  const settled = !!eq && eq.samples >= 8000;
  const plan = a && settled ? planFor(a) : null;
  const sides = [
    { side: m.pfr, label: '翻前加注者', ip: base?.pfrIP ?? false, eq: a?.eqPfr, d: base?.pfr },
    { side: m.caller, label: '跟注者', ip: base ? !base.pfrIP : false, eq: a ? 1 - a.eqPfr : undefined, d: base?.caller },
  ];

  return (
    <div className="board-lab">
      <section className="panel lab-controls">
        <label className="picker">
          <span className="picker-label">翻前</span>
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <optgroup label="单一加注底池（Open + 跟注）">
              {MATCHUPS.filter((x) => x.kind === 'srp').map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </optgroup>
            <optgroup label="3Bet 底池">
              {MATCHUPS.filter((x) => x.kind === '3bp').map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </optgroup>
          </select>
        </label>
        <div className="lab-board">
          {board.map((c, i) => (
            <CardSlot key={i} card={c} active={active === i} label={SLOT_LABELS[i]} onClick={() => clickSlot(i)} />
          ))}
        </div>
        <div className="lab-actions">
          <button className="primary" onClick={randomFlop}>随机 Flop</button>
          <button onClick={() => { setBoard([null, null, null, null]); setActive(0); }} disabled={!used.size}>清空</button>
        </div>
        <CardPicker used={used} onPick={pickCard} />
      </section>

      {!known ? (
        <section className="panel muted lab-empty">
          选一个翻前场景，再选 3 张 Flop（或点「随机 Flop」）。会算出双方翻前范围在这个牌面上的整体胜率、各种成牌和听牌的比例，以及翻前加注者的 C-bet 思路。Turn 可以不填。
        </section>
      ) : (
        <>
          <div className="lab-sides">
            {sides.map((s, i) => (
              <section key={i} className={`panel lab-side ${i === 0 ? 'pfr' : 'caller'}`}>
                <div className="lab-side-head">
                  <b>{s.side.pos}</b>
                  <span>{s.label} · {s.side.role}</span>
                  <span className={`ip-tag ${s.ip ? 'ip' : 'oop'}`}>{s.ip ? '有位置' : '没位置'}</span>
                </div>
                <div className="lab-eq">{s.eq !== undefined ? pct(s.eq) : '…'}</div>
                <div className="muted lab-eq-label">范围整体胜率</div>
                <div className="lab-strong">两对以上 <b>{s.d ? pct(s.d.strong) : '…'}</b></div>
              </section>
            ))}
          </div>
          {a && (
            <div className="lab-split" aria-hidden="true">
              <div className="lab-split-fill" style={{ width: `${a.eqPfr * 100}%` }} />
            </div>
          )}
          {eq && <div className="muted lab-status">模拟 {eq.samples.toLocaleString()} 次 · 误差约 ±{(marginOfError(eq.equity[0], eq.samples) * 100).toFixed(1)}%</div>}

          <div className="lab-body">
            <section className="panel">
              <h3>双方范围在这个牌面上</h3>
              <table className="lab-dist">
                <thead><tr><th></th><th>{m.pfr.pos}</th><th>{m.caller.pos}</th></tr></thead>
                <tbody>
                  {CLASSES.map((k) => {
                    const x = base!.pfr[k], y = base!.caller[k];
                    return (
                      <tr key={k}>
                        <td>{CLASS_NAMES[k]}</td>
                        <td><Bar v={x} more={x - y >= 0.03} /></td>
                        <td><Bar v={y} more={y - x >= 0.03} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="muted lab-note">按组合数加权，已去掉和公共牌冲突的组合。混合频率的手牌按频率计入。</p>
            </section>

            <section className="panel lab-advice">
              <h3>思路</h3>
              <div className="tex-tags">{base!.tex.tags.map((t) => <span key={t} className="tex-tag">{t}</span>)}</div>
              {plan ? (
                <>
                  <div className="lab-plan">{m.pfr.pos} 的 C-bet：<b>{PLAN_NAMES[plan]}</b></div>
                  <ul className="lab-lines">{adviceLines(a!).map((l) => <li key={l}>{l}</li>)}</ul>
                </>
              ) : <p className="muted">计算中…</p>}
              <p className="muted lab-note">
                这是按「范围优势 + 坚果优势」得出的常用思路，和 Solver 的大方向一致，但不是精确解。双方范围来自 6 人桌 100BB 的翻前范围表；
                线下对手往往跟得更宽，实际范围会比这里更弱，可以更多地拿价值、少诈唬。
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Bar({ v, more }: { v: number; more: boolean }) {
  return (
    <div className={`dist-cell ${more ? 'more' : ''}`}>
      <span>{pct(v)}</span>
      <div className="dist-bar"><div style={{ width: `${Math.min(100, v * 100)}%` }} /></div>
    </div>
  );
}
