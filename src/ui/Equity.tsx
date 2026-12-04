import { useEffect, useMemo, useRef, useState } from 'react';
import { CalcError, CalcResult, EquityCalc, marginOfError, PlayerSpec, rangeCombos } from '../engine/calc';
import { Card, makeCard, RANKS, rankOf, SUIT_SYMBOLS, suitOf } from '../engine/cards';
import { STARTING_HANDS } from '../engine/equity';
import { CATEGORY_NAMES } from '../engine/evaluator';
import { SPOTS } from '../gto/ranges';

export interface EquityPlayer { mode: 'cards' | 'range'; cards: (Card | null)[]; text: string }
export interface EquityPreset { players: EquityPlayer[]; board: (Card | null)[]; note?: string }

type Slot = { p: number; i: number } | { p: 'board'; i: number };

const emptyPlayer = (): EquityPlayer => ({ mode: 'cards', cards: [null, null], text: '' });
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const fmtInt = (n: number) => n.toLocaleString('en-US');
const STREET_SLOTS = ['Flop', 'Flop', 'Flop', 'Turn', 'River'];

function rangeText(m: Map<string, number>): string {
  return [...m].filter(([, w]) => w > 0).map(([h, w]) => (w < 1 ? `${h}:${w}` : h)).join(', ');
}
function topPercent(p: number): string {
  return STARTING_HANDS.filter((h) => h.rankPct <= p + 1e-9).map((h) => h.label).join(', ');
}
const PRESETS: { group: string; items: { label: string; text: string }[] }[] = [
  { group: '常用', items: [
    { label: '随机手牌（100%）', text: '' },
    ...[0.05, 0.1, 0.15, 0.2, 0.3, 0.5].map((p) => ({ label: `前 ${p * 100}% 的手牌`, text: topPercent(p) })),
  ] },
  { group: 'GTO 范围表', items: SPOTS.flatMap((s) => [
    { label: `${s.title} · ${s.raiseLabel}`, text: rangeText(s.raise) },
    ...(s.call.size ? [{ label: `${s.title} · Call`, text: rangeText(s.call) }] : []),
  ]) },
];

function CardSlot({ card, active, onClick, label }: { card: Card | null; active: boolean; onClick: () => void; label: string }) {
  const cls = `slot ${active ? 'active' : ''} ${card === null ? 'empty' : `filled suit-${suitOf(card)}`}`;
  return (
    <button className={cls} onClick={onClick} aria-label={card === null ? `${label}：空` : `${label}：${RANKS[rankOf(card)]}${SUIT_SYMBOLS[suitOf(card)]}，再点一次清除`} aria-pressed={active}>
      {card === null ? <span className="slot-hint">{label}</span> : (
        <>
          <span className="rank">{RANKS[rankOf(card)] === 'T' ? '10' : RANKS[rankOf(card)]}</span>
          <span className="suit">{SUIT_SYMBOLS[suitOf(card)]}</span>
        </>
      )}
    </button>
  );
}

export default function Equity({ preset }: { preset: EquityPreset | null }) {
  const [players, setPlayers] = useState<EquityPlayer[]>(() => [emptyPlayer(), { ...emptyPlayer(), mode: 'range' }]);
  const [board, setBoard] = useState<(Card | null)[]>([null, null, null, null, null]);
  const [active, setActive] = useState<Slot | null>({ p: 0, i: 0 });
  const [note, setNote] = useState<string | undefined>();
  const [result, setResult] = useState<CalcResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const raf = useRef(0);

  useEffect(() => {
    if (!preset) return;
    setPlayers(preset.players.map((p) => ({ ...p, cards: [...p.cards] })));
    setBoard([...preset.board, null, null, null, null, null].slice(0, 5));
    setNote(preset.note);
    setActive(null);
  }, [preset]);

  // Every card already placed somewhere.
  const used = useMemo(() => {
    const s = new Set<Card>();
    for (const p of players) if (p.mode === 'cards') for (const c of p.cards) if (c !== null) s.add(c);
    for (const c of board) if (c !== null) s.add(c);
    return s;
  }, [players, board]);

  const slotCard = (s: Slot): Card | null => (s.p === 'board' ? board[s.i] : players[s.p].cards[s.i]);
  const sameSlot = (a: Slot | null, b: Slot) => !!a && a.p === b.p && a.i === b.i;

  /** Next empty card slot after `s`, players first, then the board. */
  const nextEmpty = (after: Slot, ps: EquityPlayer[], bd: (Card | null)[]): Slot | null => {
    const order: Slot[] = [];
    ps.forEach((p, pi) => p.mode === 'cards' && [0, 1].forEach((i) => order.push({ p: pi, i })));
    bd.forEach((_, i) => order.push({ p: 'board', i }));
    const start = order.findIndex((x) => x.p === after.p && x.i === after.i);
    for (let k = 1; k <= order.length; k++) {
      const x = order[(start + k) % order.length];
      if ((x.p === 'board' ? bd[x.i] : ps[x.p].cards[x.i]) === null) return x;
    }
    return null;
  };

  const place = (card: Card) => {
    if (!active) return;
    let ps = players, bd = board;
    if (active.p === 'board') {
      bd = board.slice();
      bd[active.i] = card;
      setBoard(bd);
    } else {
      const pi = active.p;
      ps = players.map((p, i) => (i === pi ? { ...p, cards: p.cards.map((c, j) => (j === active.i ? card : c)) } : p));
      setPlayers(ps);
    }
    setActive(nextEmpty(active, ps, bd));
  };

  const clickSlot = (s: Slot) => {
    if (sameSlot(active, s) && slotCard(s) !== null) {
      if (s.p === 'board') setBoard(board.map((c, i) => (i === s.i ? null : c)));
      else setPlayers(players.map((p, i) => (i === s.p ? { ...p, cards: p.cards.map((c, j) => (j === s.i ? null : c)) } : p)));
      return;
    }
    setActive(s);
  };

  const update = (pi: number, patch: Partial<EquityPlayer>) => setPlayers(players.map((p, i) => (i === pi ? { ...p, ...patch } : p)));

  // Recalculate on any change: build specs, then step the calculator once per animation frame.
  const boardCards = board.filter((c): c is Card => c !== null);
  const inputKey = JSON.stringify([players, board]);
  useEffect(() => {
    cancelAnimationFrame(raf.current);
    setError(null);
    const t = setTimeout(() => {
      const specs: PlayerSpec[] = players.map((p) =>
        p.mode === 'cards' ? { kind: 'cards', cards: p.cards.filter((c): c is Card => c !== null) } : { kind: 'range', text: p.text },
      );
      if (board.slice(0, boardCards.length).some((c) => c === null)) {
        setError('公共牌请从左往右按顺序填。');
        setResult(null);
        return;
      }
      let calc: EquityCalc;
      try {
        calc = new EquityCalc(specs, boardCards);
      } catch (e) {
        setError(e instanceof CalcError ? e.message : String(e));
        setResult(null);
        return;
      }
      setRunning(true);
      const tick = () => {
        const r = calc.step(14);
        setResult(r);
        if (r.done) setRunning(false);
        else raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
    }, 150);
    return () => { clearTimeout(t); cancelAnimationFrame(raf.current); };
  }, [inputKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = result
    ? result.exact
      ? `精确计算：枚举全部 ${fmtInt(result.space ?? 0)} 种发牌${result.done ? '' : '…'}`
      : `模拟 ${fmtInt(result.samples)} 次 · 误差约 ±${(marginOfError(Math.max(...result.equity), result.samples) * 100).toFixed(1)}%`
    : '';
  const hero = players[0];
  const heroKnown = hero.mode === 'cards' && hero.cards.every((c) => c !== null);

  const clearAll = () => {
    setPlayers([emptyPlayer(), { ...emptyPlayer(), mode: 'range' }]);
    setBoard([null, null, null, null, null]);
    setActive({ p: 0, i: 0 });
    setNote(undefined);
  };

  return (
    <div className="equity">
      <div className="equity-main">
        {note && <p className="hint-note equity-note">{note}</p>}
        <section className="panel equity-players">
          {players.map((p, pi) => {
            const eq = result?.equity[pi];
            let combos: number | null = null;
            if (p.mode === 'range') {
              try { combos = rangeCombos(p.text).length; } catch { combos = null; }
            }
            return (
              <div key={pi} className={`eq-player ${pi === 0 ? 'hero' : ''}`}>
                <div className="eq-player-head">
                  <span className="eq-name">{pi === 0 ? '玩家 1（你）' : `玩家 ${pi + 1}`}</span>
                  <div className="seg-group small">
                    <button className={p.mode === 'cards' ? 'active' : ''} aria-pressed={p.mode === 'cards'} onClick={() => update(pi, { mode: 'cards' })}>手牌</button>
                    <button className={p.mode === 'range' ? 'active' : ''} aria-pressed={p.mode === 'range'} onClick={() => { update(pi, { mode: 'range' }); if (active?.p === pi) setActive(null); }}>范围</button>
                  </div>
                  {players.length > 2 && (
                    <button className="link remove" onClick={() => { setPlayers(players.filter((_, i) => i !== pi)); setActive(null); }} aria-label={`移除玩家 ${pi + 1}`}>移除</button>
                  )}
                </div>
                <div className="eq-player-body">
                  {p.mode === 'cards' ? (
                    <div className="eq-cards">
                      {[0, 1].map((i) => (
                        <CardSlot key={i} card={p.cards[i]} active={sameSlot(active, { p: pi, i })} onClick={() => clickSlot({ p: pi, i })} label={`第${i + 1}张`} />
                      ))}
                      {p.cards.every((c) => c === null) && <span className="muted eq-random">留空 = 随机手牌</span>}
                    </div>
                  ) : (
                    <div className="eq-range">
                      <select
                        aria-label="范围预设"
                        value=""
                        onChange={(e) => { if (e.target.value !== '') update(pi, { text: e.target.value === '__random' ? '' : e.target.value }); }}
                      >
                        <option value="">选择预设范围…</option>
                        {PRESETS.map((g) => (
                          <optgroup key={g.group} label={g.group}>
                            {g.items.map((it) => <option key={it.label} value={it.text === '' ? '__random' : it.text}>{it.label}</option>)}
                          </optgroup>
                        ))}
                      </select>
                      <textarea
                        aria-label={`玩家 ${pi + 1} 的范围`}
                        value={p.text}
                        placeholder="留空 = 随机手牌。写法：QQ+, AKs, A5s:0.5, KQo, T9s-65s"
                        onChange={(e) => update(pi, { text: e.target.value })}
                        rows={2}
                        spellCheck={false}
                      />
                      <span className="muted eq-combos">{combos === null ? '范围写法有误' : `${fmtInt(combos)} 种组合 · 占全部手牌 ${pct(combos / 1326)}`}</span>
                    </div>
                  )}
                </div>
                <div className="eq-result" aria-live="polite">
                  <div className="eq-number">{eq === undefined ? '–' : pct(eq)}</div>
                  <div className="eq-bar"><span style={{ width: `${(eq ?? 0) * 100}%` }} /></div>
                  {result && <div className="eq-sub">Win {pct(result.win[pi])} · Tie {pct(result.tie[pi])}</div>}
                </div>
              </div>
            );
          })}
          <div className="eq-actions">
            {players.length < 6 && <button onClick={() => setPlayers([...players, emptyPlayer()])}>+ 添加玩家</button>}
            <button onClick={clearAll}>全部清空</button>
            <span className={`eq-status ${error ? 'neg' : 'muted'}`}>{error ?? (running ? `${status}（计算中）` : status)}</span>
          </div>
        </section>

        <section className="panel equity-board">
          <h3>公共牌</h3>
          <div className="eq-board">
            {board.map((c, i) => (
              <div key={i} className={`eq-board-slot ${i === 3 ? 'gap' : ''}`}>
                <CardSlot card={c} active={sameSlot(active, { p: 'board', i })} onClick={() => clickSlot({ p: 'board', i })} label={STREET_SLOTS[i]} />
              </div>
            ))}
            {board.some((c) => c !== null) && <button className="link" onClick={() => setBoard([null, null, null, null, null])}>清空公共牌</button>}
          </div>
        </section>

        <section className="panel picker-panel">
          <div className="picker-head">
            <h3>选牌</h3>
            <span className="muted">{active ? `正在填：${active.p === 'board' ? `公共牌 ${STREET_SLOTS[active.i]}` : `玩家 ${active.p + 1} 第 ${active.i + 1} 张`}` : '先点上面的空位，再点牌'}</span>
          </div>
          <div className="card-picker" role="grid" aria-label="选牌">
            {[0, 1, 2, 3].map((s) => (
              <div key={s} className="cp-row" role="row">
                {Array.from({ length: 13 }, (_, k) => {
                  const card = makeCard(12 - k, s);
                  const taken = used.has(card);
                  return (
                    <button
                      key={card}
                      role="gridcell"
                      className={`cp-card suit-${s}`}
                      disabled={taken || !active}
                      onClick={() => place(card)}
                      aria-label={`${RANKS[12 - k]}${SUIT_SYMBOLS[s]}`}
                    >
                      <span className="rank">{RANKS[12 - k] === 'T' ? '10' : RANKS[12 - k]}</span>
                      <span className="suit">{SUIT_SYMBOLS[s]}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </section>
      </div>

      <aside className="equity-side">
        <section className="panel">
          <h3>你最后成牌的概率</h3>
          {result && result.samples > 0 && heroKnown ? (
            <ul className="cat-list">
              {result.heroCategories.map((x, i) => ({ x, i })).reverse().filter(({ x }) => x > 0.0005).map(({ x, i }) => (
                <li key={i}>
                  <span>{CATEGORY_NAMES[i]}</span>
                  <span className="cat-bar"><span style={{ width: `${Math.min(100, x * 100)}%` }} /></span>
                  <b>{pct(x)}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">填好你的两张牌后，这里会显示发完五张公共牌时你成各种牌型的概率。</p>
          )}
        </section>
        <section className="panel range-help">
          <h3>怎么用</h3>
          <ul>
            <li>点一个空位，再点下面的牌填进去；填好的牌再点一次就清除。</li>
            <li>对手不知道底牌时，切换到「范围」，可以选 GTO 范围表里的范围，或者自己写。</li>
            <li>Equity 是把牌发完时你平均能分到的底池比例。和 Pot Odds（需要 Call 的钱 ÷ Call 之后的底池）比较：Equity 更高时 Call 长期赚钱。</li>
            <li>翻牌后所有底牌都已知时会精确计算；其他情况用模拟，结果有很小的误差。</li>
          </ul>
        </section>
      </aside>
    </div>
  );
}
