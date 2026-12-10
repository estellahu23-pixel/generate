import { useEffect, useMemo, useState } from 'react';
import { Card } from '../engine/cards';
import { legalActions, PlayerAction, potSize, STREET_NAMES } from '../engine/game';
import {
  build, defaultSetup, fromChips, ManualDraft, ManualSetup, POSITION_NAMES, resize, seatOrder, toChips, toRecord,
} from '../manual/manual';
import { addHand } from '../storage';
import { learnFromHand } from '../train/record';
import { CardPicker, CardSlot } from './cardpick';
import { describeAction, fmtBB, fmtSigned, SeatView, TableView } from './common';

const DRAFT_KEY = 'poker.manualDraft.v1';
const STREET_LABEL = { flop: 'Flop 三张', turn: 'Turn', river: 'River' } as const;

function loadDraft(): ManualDraft {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (d && d.setup && Array.isArray(d.setup.seats) && Array.isArray(d.actions)) return d;
  } catch { /* fall through */ }
  return { setup: defaultSetup(), actions: [], winner: null };
}

type Slot = { seat: number; i: number } | { board: number };
const sameSlot = (a: Slot | null, b: Slot) =>
  !!a && ('board' in a ? 'board' in b && a.board === b.board : 'seat' in b && a.seat === b.seat && a.i === b.i);

const units = (chips: number) => {
  const u = fromChips(chips);
  return Number.isInteger(u) ? String(u) : u.toFixed(2).replace(/0$/, '');
};
const localInput = (t: number) => {
  const d = new Date(t);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export default function ManualEntry({ onCancel, onSaved }: { onCancel: () => void; onSaved: (id: string) => void }) {
  const [draft, setDraft] = useState<ManualDraft>(loadDraft);
  const [active, setActive] = useState<Slot | null>(() => ({ seat: loadDraft().setup.heroSeat, i: 0 }));
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { setup, actions } = draft;
  const names = POSITION_NAMES[setup.n];
  const built = useMemo(() => build(draft), [draft]);
  const g = built.game;
  const bbChips = toChips(setup.bb);

  useEffect(() => localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)), [draft]);

  // A setup change can make later actions impossible (e.g. a smaller stack): drop them and say so.
  useEffect(() => {
    if (built.applied < actions.length && !built.need) {
      setDraft((d) => ({ ...d, actions: d.actions.slice(0, built.applied) }));
      setNotice(`修改设置后，最后 ${actions.length - built.applied} 步行动不再成立，已删除。`);
    }
  }, [built.applied, actions.length, built.need]);

  const setSetup = (f: (s: ManualSetup) => ManualSetup) => setDraft((d) => ({ ...d, setup: f(d.setup) }));
  const setSeat = (i: number, patch: Partial<ManualSetup['seats'][number]>) =>
    setSetup((s) => ({ ...s, seats: s.seats.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));

  const used = useMemo(() => {
    const u = new Set<Card>();
    for (const s of setup.seats) for (const c of s.cards) if (c !== null) u.add(c);
    for (const c of setup.board) if (c !== null) u.add(c);
    return u;
  }, [setup]);

  const slotCard = (s: Slot) => ('board' in s ? setup.board[s.board] : setup.seats[s.seat].cards[s.i]);
  const writeSlot = (s: Slot, c: Card | null) =>
    setSetup((st) => ('board' in s
      ? { ...st, board: st.board.map((x, k) => (k === s.board ? c : x)) }
      : { ...st, seats: st.seats.map((x, k) => (k === s.seat ? { ...x, cards: x.cards.map((y, j) => (j === s.i ? c : y)) } : x)) }));

  const clickSlot = (s: Slot) => {
    if (sameSlot(active, s) && slotCard(s) !== null) writeSlot(s, null);
    else setActive(s);
  };
  const place = (c: Card) => {
    if (!active) return;
    writeSlot(active, c);
    // Advance: hero's second card, then the next empty board slot.
    if ('seat' in active && active.i === 0 && setup.seats[active.seat].cards[1] === null) setActive({ seat: active.seat, i: 1 });
    else if ('board' in active && active.board < 2 && setup.board[active.board + 1] === null) setActive({ board: active.board + 1 });
    else setActive(null);
  };

  const act = (a: PlayerAction) => {
    setNotice(null);
    setDraft((d) => ({ ...d, actions: [...d.actions, a], winner: null }));
  };
  const undo = () => setDraft((d) => ({ ...d, actions: d.actions.slice(0, -1), winner: null }));

  // When a street needs board cards, point the picker at the first empty one.
  const needKey = built.need?.kind === 'board' ? built.need.street : '';
  useEffect(() => {
    if (built.need?.kind === 'board') setActive({ board: built.need.slots[0] });
  }, [needKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    setError(null);
    try {
      const rec = toRecord(draft, built);
      addHand(rec);
      setTimeout(() => learnFromHand(rec), 0);
      localStorage.removeItem(DRAFT_KEY);
      onSaved(rec.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const restart = () => {
    if (!confirm('清空这手牌，重新开始录入？')) return;
    const fresh = defaultSetup(setup.n, setup.heroSeat);
    fresh.sb = setup.sb; fresh.bb = setup.bb;
    fresh.seats = fresh.seats.map((s, i) => ({ ...s, name: setup.seats[i]?.name ?? '', stack: setup.seats[i]?.stack ?? s.stack }));
    setDraft({ setup: fresh, actions: [], winner: null });
    setActive({ seat: fresh.heroSeat, i: 0 });
    setNotice(null);
  };

  // ---- Table preview ----
  const lastAction = g.actions[g.actions.length - 1];
  const seats: SeatView[] = g.players.map((p) => {
    const card = setup.seats[p.seat].cards;
    const knownCards = card.every((c) => c !== null);
    const net = built.result?.net[p.seat];
    return {
      name: p.seat === setup.heroSeat ? '你' : setup.seats[p.seat].name || '',
      stack: fmtBB(p.stack, bbChips),
      cards: knownCards ? (card as Card[]) : [],
      faceUp: knownCards,
      folded: p.folded,
      bet: p.bet > 0 && !built.result ? fmtBB(p.bet, bbChips) : undefined,
      position: names[p.seat],
      isButton: p.seat === 0,
      acting: g.toAct === p.seat && !built.need,
      winner: !!built.result?.pots.some((pot) => pot.winners.includes(p.seat)),
      actionText: built.result ? (net ? fmtSigned(net, bbChips) : undefined) : lastAction?.seat === p.seat ? describeAction(lastAction, bbChips) : undefined,
      handName: built.result?.shown[p.seat]?.name,
      bestCards: built.result?.shown[p.seat]?.best,
      isHero: p.seat === setup.heroSeat,
    };
  });

  const n = setup.n;
  const orderedSeats = seatOrder(n);

  return (
    <div className="manual">
      <div className="toolbar">
        <button onClick={onCancel}>← 返回列表</button>
        <span className="muted">录入一手线下打的牌。草稿会自动保存，刷新也不会丢。</span>
        <button className="danger" onClick={restart}>重新开始</button>
      </div>

      <div className="manual-body">
        <div className="manual-left">
          <section className="panel">
            <h3>牌局</h3>
            <div className="form-grid">
              <label>人数
                <select value={n} onChange={(e) => {
                  const k = Number(e.target.value);
                  if (actions.length && !confirm('改人数会清空已录入的行动，继续吗？')) return;
                  setDraft((d) => ({ ...d, setup: resize(d.setup, k), actions: [], winner: null }));
                }}>
                  {[2, 3, 4, 5, 6, 7, 8, 9].map((k) => <option key={k} value={k}>{k} 人</option>)}
                </select>
              </label>
              <label>小盲
                <input type="number" inputMode="decimal" min="0" step="any" value={setup.sb} onChange={(e) => setSetup((s) => ({ ...s, sb: Math.max(0, Number(e.target.value)) }))} />
              </label>
              <label>大盲
                <input type="number" inputMode="decimal" min="0.01" step="any" value={setup.bb} onChange={(e) => setSetup((s) => ({ ...s, bb: Math.max(0.01, Number(e.target.value)) }))} />
              </label>
              <label className="wide">时间
                <input type="datetime-local" value={localInput(setup.time)} onChange={(e) => e.target.value && setSetup((s) => ({ ...s, time: new Date(e.target.value).getTime() }))} />
              </label>
            </div>
            <p className="form-hint">金额按你们桌上的实际数字填（比如 1/2 的桌子，大盲填 2），记录里会自动换算成 BB。</p>
            <div className="picker">
              <span className="picker-label">你的位置</span>
              <div className="chips">
                {names.map((p, i) => (
                  <button key={p} type="button" className={`chip ${setup.heroSeat === i ? 'active' : ''}`} aria-pressed={setup.heroSeat === i}
                    onClick={() => {
                      if (setup.heroSeat === i) return;
                      if (actions.length && !confirm('改位置会清空已录入的行动，继续吗？')) return;
                      setDraft((d) => {
                        const seats = d.setup.seats.map((s) => ({ ...s }));
                        // Move the hero's cards with the hero.
                        const heroCards = seats[d.setup.heroSeat].cards;
                        seats[d.setup.heroSeat].cards = seats[i].cards;
                        seats[i].cards = heroCards;
                        return { ...d, setup: { ...d.setup, heroSeat: i, seats }, actions: [], winner: null };
                      });
                      setActive({ seat: i, i: 0 });
                    }}>{p}</button>
                ))}
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>玩家</h3>
              <button type="button" className="link" onClick={() => setSetup((s) => ({ ...s, seats: s.seats.map((x) => ({ ...x, stack: s.seats[s.heroSeat].stack })) }))}>
                所有人筹码和你一样
              </button>
            </div>
            <div className="seat-rows">
              {orderedSeats.map((i) => {
                const hero = i === setup.heroSeat;
                return (
                  <div key={i} className={`seat-row ${hero ? 'hero' : ''}`}>
                    <span className="seat-pos">{names[i]}</span>
                    <input className="seat-name-input" aria-label={`${names[i]} 名字`} placeholder={hero ? '你' : '名字（可选）'} value={hero ? '' : setup.seats[i].name}
                      disabled={hero} onChange={(e) => setSeat(i, { name: e.target.value })} />
                    <label className="stack-input">
                      <input type="number" inputMode="decimal" min="0" step="any" aria-label={`${names[i]} 起始筹码`} value={setup.seats[i].stack}
                        onChange={(e) => setSeat(i, { stack: Math.max(0, Number(e.target.value)) })} />
                      <span className="muted">{(setup.seats[i].stack / setup.bb).toFixed(0)}BB</span>
                    </label>
                    <div className="seat-cards-input">
                      {[0, 1].map((k) => (
                        <CardSlot key={k} size="sm" card={setup.seats[i].cards[k]} active={sameSlot(active, { seat: i, i: k })} onClick={() => clickSlot({ seat: i, i: k })} label={hero ? '手牌' : '亮牌'} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="form-hint">对手的牌只在他亮牌时填，不知道就空着。</p>
          </section>

          <section className="panel">
            <h3>公共牌</h3>
            <div className="eq-board">
              {setup.board.map((c, i) => (
                <div key={i} className={`eq-board-slot ${i === 3 ? 'gap' : ''}`}>
                  <CardSlot card={c} active={sameSlot(active, { board: i })} onClick={() => clickSlot({ board: i })} label={['Flop', 'Flop', 'Flop', 'Turn', 'River'][i]} />
                </div>
              ))}
            </div>
          </section>

          <section className="panel picker-panel">
            <div className="picker-head">
              <h3>选牌</h3>
              <span className="muted">
                {active ? `正在填：${'board' in active ? `公共牌 ${['Flop', 'Flop', 'Flop', 'Turn', 'River'][active.board]}` : `${names[active.seat]}${active.seat === setup.heroSeat ? '（你）' : ''} 第 ${active.i + 1} 张`}` : '先点上面的空位，再点牌'}
              </span>
            </div>
            <CardPicker used={used} onPick={place} disabled={!active} />
          </section>
        </div>

        <div className="manual-right">
          <section className="panel manual-table">
            <TableView
              seats={seats}
              board={g.board}
              potText={`Pot ${fmtBB(potSize(g), bbChips)}`}
              heroIndex={setup.heroSeat}
            />
          </section>
          <ActionPanel draft={draft} built={built} act={act} undo={undo} names={names} notice={notice}
            onPickBoard={(slot) => setActive({ board: slot })}
            setWinner={(w) => setDraft((d) => ({ ...d, winner: w }))} />
          {built.result && (
            <section className="panel">
              <h3>保存</h3>
              <textarea value={setup.note} placeholder="复盘备注（可选）：这手牌哪里打得好或不好？" onChange={(e) => setSetup((s) => ({ ...s, note: e.target.value }))} />
              {error && <p className="neg">{error}</p>}
              <div className="save-row">
                <button className="primary big" onClick={save}>保存到手牌记录</button>
                {setup.seats[setup.heroSeat].cards.some((c) => c === null) && <span className="neg">还没填你的手牌</span>}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function ActionPanel({ draft, built, act, undo, names, notice, onPickBoard, setWinner }: {
  draft: ManualDraft;
  built: ReturnType<typeof build>;
  act: (a: PlayerAction) => void;
  undo: () => void;
  names: string[];
  notice: string | null;
  onPickBoard: (slot: number) => void;
  setWinner: (w: ManualDraft['winner']) => void;
}) {
  const g = built.game;
  const s = draft.setup;
  const bbChips = toChips(s.bb);
  const legal = !built.need && g.toAct !== null ? legalActions(g) : null;
  const [amount, setAmount] = useState('');
  const key = `${g.actions.length}-${g.toAct}`;
  useEffect(() => {
    if (legal) setAmount(units(legal.minTo));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const who = (seat: number) => `${names[seat]}${seat === s.heroSeat ? '（你）' : s.seats[seat].name ? ` ${s.seats[seat].name}` : ''}`;
  const pot = potSize(g);

  let presets: [string, number][] = [];
  if (legal?.canRaise) {
    const facing = g.currentBet;
    presets = g.street === 'preflop'
      ? facing <= g.bb ? [['2.5BB', 2.5 * g.bb], ['3BB', 3 * g.bb], ['4BB', 4 * g.bb]] : [['3x', facing * 3], ['4x', facing * 4]]
      : [['1/3', facing + (pot + legal.callAmount) / 3], ['1/2', facing + (pot + legal.callAmount) / 2], ['2/3', facing + ((pot + legal.callAmount) * 2) / 3], ['Pot', facing + pot + legal.callAmount]];
  }
  const toChipsClamped = () => {
    if (!legal) return 0;
    const v = toChips(Number(amount) || 0);
    return Math.max(legal.minTo, Math.min(legal.maxTo, v));
  };
  const raiseTo = toChipsClamped();
  const isBet = g.currentBet === 0;

  // Group the log by street.
  const log: { street: string; items: string[] }[] = [];
  for (const a of g.actions) {
    if (a.type === 'post') continue;
    const st = STREET_NAMES[a.street];
    if (!log.length || log[log.length - 1].street !== st) log.push({ street: st, items: [] });
    log[log.length - 1].items.push(`${who(a.seat)} ${describeAction(a, bbChips)}`);
  }

  return (
    <section className="panel action-entry">
      <div className="panel-head">
        <h3>行动</h3>
        <button type="button" className="link" onClick={undo} disabled={!draft.actions.length}>撤销上一步</button>
      </div>
      {notice && <p className="hint-note">{notice}</p>}

      {built.need?.kind === 'board' && (
        <div className="need">
          <p>行动来到 {STREET_NAMES[built.need.street]}，请先在左边填 <b>{STREET_LABEL[built.need.street]}</b> 公共牌。</p>
          <button type="button" onClick={() => { const nd = built.need; onPickBoard(nd?.kind === 'board' ? nd.slots[0] : 0); }}>去填公共牌</button>
        </div>
      )}

      {legal && g.toAct !== null && (
        <div className="turn">
          <p className="turn-who">
            {STREET_NAMES[g.street]} · 轮到 <b>{who(g.toAct)}</b>
            <span className="muted">剩余 {units(g.players[g.toAct].stack)}（{fmtBB(g.players[g.toAct].stack, bbChips)}）</span>
          </p>
          <div className="buttons">
            {legal.canFold && <button className="fold" onClick={() => act({ type: 'fold' })}>Fold</button>}
            {legal.canCheck
              ? <button className="call" onClick={() => act({ type: 'check' })}>Check</button>
              : <button className="call" onClick={() => act({ type: 'call' })}>Call {units(legal.callAmount)}</button>}
          </div>
          {legal.canRaise && (
            <div className="raise-entry">
              <div className="sizing">
                {presets.map(([label, v]) => (
                  <button key={label} type="button" className="preset" onClick={() => setAmount(units(Math.max(legal.minTo, Math.min(legal.maxTo, Math.round(v / g.sb) * g.sb))))}>{label}</button>
                ))}
                <button type="button" className="preset" onClick={() => setAmount(units(legal.maxTo))}>All-in</button>
              </div>
              <div className="raise-row">
                <label className="amount">{isBet ? 'Bet' : 'Raise 到'}
                  <input type="number" inputMode="decimal" step="any" value={amount} onChange={(e) => setAmount(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') act({ type: 'raise', to: raiseTo }); }} />
                </label>
                <button className="primary" onClick={() => act({ type: 'raise', to: raiseTo })}>
                  {raiseTo >= legal.maxTo ? 'All-in' : isBet ? 'Bet' : 'Raise to'} {units(raiseTo)}
                </button>
              </div>
              <p className="form-hint">最少 {units(legal.minTo)}，最多 {units(legal.maxTo)}（All-in）。{fmtBB(raiseTo, bbChips)}</p>
            </div>
          )}
        </div>
      )}

      {built.need?.kind === 'winner' && (() => { const live = built.need.live; return (
        <div className="need">
          <p>到了 Showdown，但有人没填亮牌。谁赢了底池？（也可以去左边补上他的牌，自动判断）</p>
          <div className="chips">
            {live.map((seat) => (
              <button key={seat} type="button" className={`chip ${draft.winner === seat ? 'active' : ''}`} onClick={() => setWinner(seat)}>{who(seat)}</button>
            ))}
            <button type="button" className={`chip ${draft.winner === 'split' ? 'active' : ''}`} onClick={() => setWinner('split')}>平分</button>
          </div>
        </div>
      ); })()}

      {built.result && (
        <div className="manual-result">
          {built.result.pots.map((p, i) => (
            <p key={i}>{built.result!.pots.length > 1 ? (i === 0 ? 'Main Pot' : `Side Pot ${i}`) : 'Pot'} {units(p.amount)}（{fmtBB(p.amount, bbChips)}）→ {p.winners.map(who).join('、')}</p>
          ))}
          <p className={built.result.net[s.heroSeat] >= 0 ? 'pos' : 'neg'}>
            你这手：{built.result.net[s.heroSeat] >= 0 ? '+' : ''}{units(built.result.net[s.heroSeat])}（{fmtSigned(built.result.net[s.heroSeat], bbChips)}）
          </p>
        </div>
      )}

      <div className="entry-log">
        {log.length ? log.map((l) => (
          <div key={l.street} className="entry-street">
            <div className="entry-street-name">{l.street}</div>
            {l.items.map((t, i) => <div key={i}>{t}</div>)}
          </div>
        )) : <p className="muted">按实际顺序点按钮记录每个人的行动。盲注已经自动下好。</p>}
      </div>
    </section>
  );
}
