import { useEffect, useMemo, useRef, useState } from 'react';
import { BOT_PROFILES, BotStyle } from '../ai/bot';
import { analyze, ctxFromRecord, Decision } from '../coach/coach';
import { STREET_NAMES } from '../engine/game';
import {
  BACKUP_EVERY, buildReplay, clearHands, deleteHand, exportHands, HandRecord, heroStats, importHands, lastExport, loadHands, updateNote,
} from '../storage';
import { CoachReport, CoachSummary, DecisionList, postflopFor } from './Coach';
import type { EquityPreset } from './Equity';
import type { RangeFocus } from './Ranges';
import ManualEntry from './ManualEntry';
import MyHands from './MyHands';
import { CardView, describeAction, fmtBB, fmtSigned, SeatView, TableView } from './common';

export default function History({ version, onChange, onOpenEquity, onOpenRange }: {
  version: number; onChange: () => void; onOpenEquity: (p: EquityPreset) => void; onOpenRange: (f: RangeFocus) => void;
}) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hands = useMemo(() => loadHands(), [version]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'won' | 'lost' | 'showdown' | 'noted' | 'mistakes'>('all');
  const [view, setView] = useState<'list' | 'coach' | 'mine'>('list');
  const [source, setSource] = useState<'all' | 'sim' | 'manual'>('all');
  const [entering, setEntering] = useState(false);
  useEffect(() => { window.scrollTo(0, 0); }, [openId, entering]);
  const fileRef = useRef<HTMLInputElement>(null);
  const pool = useMemo(() => (source === 'all' ? hands : hands.filter((h) => (h.source ?? 'sim') === source)), [hands, source]);
  const stats = useMemo(() => heroStats(pool), [pool]);
  // Preflop mistakes per hand: cheap (chart lookups only), so computed for the whole list.
  const preMistakes = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of pool) m.set(h.id, analyze(ctxFromRecord(h), false).filter((d) => d.verdict === 'mistake').length);
    return m;
  }, [pool]);
  const open = hands.find((h) => h.id === openId);

  const shown = pool
    .filter((h) => {
      const n = h.net[h.heroSeat];
      if (filter === 'won') return n > 0;
      if (filter === 'lost') return n < 0;
      if (filter === 'showdown') return h.showdown && !h.actions.some((a) => a.seat === h.heroSeat && a.type === 'fold');
      if (filter === 'noted') return !!h.note;
      if (filter === 'mistakes') return (preMistakes.get(h.id) ?? 0) > 0;
      return true;
    })
    .slice()
    .reverse();

  const doExport = () => {
    const blob = new Blob([exportHands()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `poker-hands-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    onChange();
  };
  const exported = lastExport();
  const unsaved = hands.length - (exported?.count ?? 0);
  const needBackup = unsaved >= BACKUP_EVERY;
  const doImport = async (f: File) => {
    try {
      const n = importHands(await f.text());
      alert(`导入成功：新增 ${n} 手牌`);
      onChange();
    } catch (e) {
      alert('导入失败：' + (e as Error).message);
    }
  };

  if (entering) {
    return <ManualEntry onCancel={() => setEntering(false)} onSaved={(id) => { setEntering(false); onChange(); setOpenId(id); }} />;
  }
  if (open) {
    return <Replay hand={open} onBack={() => setOpenId(null)} onChange={onChange} onOpenEquity={onOpenEquity} onOpenRange={onOpenRange} />;
  }

  const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
  return (
    <div className="history">
      {needBackup && (
        <div className="backup-banner">
          <span>
            {exported
              ? `距上次备份（${new Date(exported.time).toLocaleDateString('zh-CN')}）已新增 ${unsaved} 手牌。`
              : `你已经有 ${hands.length} 手牌，还没备份过。`}
            记录只存在这个浏览器里，清除浏览器数据就会丢失。
          </span>
          <button className="primary" onClick={doExport}>立即导出备份</button>
        </div>
      )}
      <div className="history-head">
        <div className="seg-group" role="tablist" aria-label="来源">
          {([['all', '全部'], ['sim', '模拟牌桌'], ['manual', '实战录入']] as const).map(([k, name]) => (
            <button key={k} role="tab" aria-selected={source === k} className={source === k ? 'active' : ''} onClick={() => setSource(k)}>{name}</button>
          ))}
        </div>
        <div className="seg-group" role="tablist" aria-label="视图">
          {([['list', '手牌列表'], ['coach', '教练报告'], ['mine', '错题重练']] as const).map(([k, name]) => (
            <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'active' : ''} onClick={() => setView(k)}>{name}</button>
          ))}
        </div>
        <button className="primary" onClick={() => setEntering(true)}>+ 录入实战手牌</button>
      </div>
      {view === 'mine' ? <MyHands hands={pool} onOpenHand={setOpenId} /> : view === 'coach' ? <CoachReport hands={pool} onOpenHand={setOpenId} onOpenRange={onOpenRange} /> : <>
      <div className="stats">
        <Stat label="总手数" value={String(stats.hands)} />
        <Stat label="总盈亏" value={`${stats.netBB >= 0 ? '+' : ''}${stats.netBB.toFixed(1)}BB`} tone={stats.netBB >= 0 ? 'pos' : 'neg'} />
        <Stat label="BB/100 手" value={stats.bbPer100.toFixed(1)} tone={stats.bbPer100 >= 0 ? 'pos' : 'neg'} />
        <Stat label="VPIP" value={pct(stats.vpip)} hint="主动入池的比例，6 人桌常见 22–28%" />
        <Stat label="PFR" value={pct(stats.pfr)} hint="Preflop Raise 的比例，一般比 VPIP 低 3–6 个点" />
        <Stat label="3Bet" value={pct(stats.threeBet)} hint="面对一次 Raise 时再 Raise 的比例，常见 6–10%" />
        <Stat label="WTSD" value={pct(stats.wtsd)} hint="看到 Flop 后打到 Showdown 的比例，常见 25–32%" />
        <Stat label="W$SD" value={pct(stats.wsd)} hint="Showdown 时赢的比例，50% 以上比较健康" />
      </div>

      {stats.hands > 0 && (
        <div className="by-pos">
          {[...['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], ...Object.keys(stats.byPosition).filter((p) => !['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].includes(p))].map((p) => {
            const d = stats.byPosition[p];
            return (
              <div key={p} className="by-pos-cell">
                <div className="pos">{p}</div>
                <div className={d && d.netBB >= 0 ? 'pos' : 'neg'}>{d ? `${d.netBB >= 0 ? '+' : ''}${d.netBB.toFixed(1)}BB` : '—'}</div>
                <div className="muted">{d?.hands ?? 0} 手</div>
              </div>
            );
          })}
        </div>
      )}

      <div className="toolbar">
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">全部</option>
          <option value="won">赢的</option>
          <option value="lost">输的</option>
          <option value="showdown">我 Showdown 的</option>
          <option value="noted">有备注的</option>
          <option value="mistakes">翻前有错误的</option>
        </select>
        <button onClick={doExport} disabled={!hands.length}>导出</button>
        <button onClick={() => fileRef.current?.click()}>导入</button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
        <button
          className="danger"
          disabled={!hands.length}
          onClick={() => {
            if (confirm('确定删除全部手牌记录？建议先导出备份。')) { clearHands(); onChange(); }
          }}
        >
          清空
        </button>
      </div>

      {!shown.length ? (
        <div className="muted empty-list">{source === 'manual' ? '还没有录入实战手牌。点右上角「+ 录入实战手牌」，把线下打的牌记下来。' : '还没有手牌记录。去「牌桌」打几手，每手牌都会自动保存到这里；线下打的牌可以点「+ 录入实战手牌」。'}</div>
      ) : (
        <div className="hand-list-wrap">
        <table className="hand-list">
          <thead>
            <tr><th>时间</th><th>位置</th><th>手牌</th><th>公共牌</th><th>结果</th><th></th></tr>
          </thead>
          <tbody>
            {shown.slice(0, 500).map((h) => {
              const hero = h.players[h.heroSeat];
              const n = h.net[h.heroSeat];
              return (
                <tr key={h.id} onClick={() => setOpenId(h.id)}>
                  <td className="muted">{new Date(h.time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{hero.position}{h.source === 'manual' && <span className="src-tag">实战</span>}</td>
                  <td><div className="cards-cell">{hero.hole.map((c) => <CardView key={c} card={c} small />)}</div></td>
                  <td><div className="cards-cell">{h.board.map((c) => <CardView key={c} card={c} small />)}</div></td>
                  <td className={n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted'}>{fmtSigned(n, h.bb)}</td>
                  <td className="flags">
                    {(preMistakes.get(h.id) ?? 0) > 0 && <span className="mistake-flag" title="翻前有不符合范围表的决定">翻前 ✗{preMistakes.get(h.id)! > 1 ? preMistakes.get(h.id) : ''}</span>}
                    {h.note ? <span className="note-flag">备注</span> : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
      </>}
    </div>
  );
}

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="stat" title={hint}>
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${tone ?? ''}`}>{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

function Replay({ hand, onBack, onChange, onOpenEquity, onOpenRange }: {
  hand: HandRecord; onBack: () => void; onChange: () => void; onOpenEquity: (p: EquityPreset) => void; onOpenRange: (f: RangeFocus) => void;
}) {
  const steps = useMemo(() => buildReplay(hand), [hand]);
  const [i, setI] = useState(0);
  const decisions: Decision[] = useMemo(
    () => [...analyze(ctxFromRecord(hand), false), ...postflopFor(hand)].sort((a, b) => a.index - b.index),
    [hand],
  );
  const stepOf = (d: Decision) => steps.findIndex((s) => s.action === hand.actions[d.index]);
  const activeDecision = decisions.find((d) => stepOf(d) === i)?.index;
  const [note, setNote] = useState(hand.note ?? '');
  const step = steps[i];
  const isEnd = step.street === 'result';
  const bb = hand.bb;

  const seats: SeatView[] = hand.players.map((p) => {
    const a = step.action?.seat === p.seat ? step.action : undefined;
    const shown = hand.shown[p.seat];
    const winner = isEnd && hand.pots.some((pot) => pot.winners.includes(p.seat));
    return {
      name: p.name,
      tag: p.style === 'hero' ? undefined : BOT_PROFILES[p.style as BotStyle]?.label,
      stack: fmtBB(step.stacks[p.seat], bb),
      cards: p.hole,
      faceUp: p.seat === hand.heroSeat || (isEnd && !!shown),
      folded: step.folded[p.seat],
      bet: step.bets[p.seat] > 0 ? fmtBB(step.bets[p.seat], bb) : undefined,
      position: p.position,
      isButton: hand.button === p.seat,
      acting: !!a,
      winner,
      actionText: isEnd ? (hand.net[p.seat] !== 0 ? fmtSigned(hand.net[p.seat], bb) : undefined) : a ? describeAction(a, bb) : undefined,
      handName: isEnd ? shown?.name : undefined,
      bestCards: shown?.best,
      isHero: p.seat === hand.heroSeat,
    };
  });
  // Hero vs everyone still in at this step. Cards the opponent showed at showdown are used as-is;
  // hands that were never shown stay random, since you could not have known them.
  const equityAt = (): EquityPreset => {
    const live = hand.players.filter((p) => !step.folded[p.seat]);
    const ordered = [hand.players[hand.heroSeat], ...live.filter((p) => p.seat !== hand.heroSeat)];
    const hidden = ordered.slice(1).filter((p) => !hand.shown[p.seat]).map((p) => p.name || p.position);
    return {
      players: ordered.slice(0, 6).map((p) => ({
        mode: 'cards',
        cards: p.seat === hand.heroSeat || hand.shown[p.seat] ? [...p.hole] : [null, null],
        text: '',
      })),
      board: hand.board.slice(0, step.boardCount),
      note: `来自手牌记录：${hand.players[hand.heroSeat].position} 的 ${({ 0: 'Preflop', 3: 'Flop', 4: 'Turn', 5: 'River' } as Record<number, string>)[step.boardCount]}。`
        + (hidden.length ? `${hidden.join('、')} 没有亮牌，按随机手牌计算；可以把他们切换成「范围」更准确。` : '对手的牌是结算时亮出来的。'),
    };
  };
  const potNow = step.pot + step.bets.reduce((x, y) => x + y, 0);
  const totalPot = hand.pots.reduce((x, p) => x + p.amount, 0);

  return (
    <div className="replay">
      <div className="toolbar">
        <button onClick={onBack}>← 返回列表</button>
        <span className="muted">{new Date(hand.time).toLocaleString('zh-CN')}</span>
        <span>结果：<b className={hand.net[hand.heroSeat] >= 0 ? 'pos' : 'neg'}>{fmtSigned(hand.net[hand.heroSeat], bb)}</b></span>
        <button
          className="danger"
          onClick={() => {
            if (confirm('删除这手牌？')) { deleteHand(hand.id); onChange(); onBack(); }
          }}
        >
          删除
        </button>
      </div>
      <TableView
        seats={seats}
        board={hand.board.slice(0, step.boardCount)}
        potText={`Pot ${fmtBB(isEnd ? totalPot : potNow, bb)}`}
        heroIndex={hand.heroSeat}
        center={
          <div className="replay-step">
            {isEnd ? '结算' : step.action ? `${STREET_NAMES[step.street as keyof typeof STREET_NAMES]}：${hand.players[step.action.seat].name} ${describeAction(step.action, bb)}` : STREET_NAMES[step.street as keyof typeof STREET_NAMES]}
          </div>
        }
      />
      <div className="replay-controls">
        <button onClick={() => setI(0)} disabled={i === 0} aria-label="回到开头">⏮</button>
        <button onClick={() => setI(i - 1)} disabled={i === 0}>◀ 上一步</button>
        <span className="muted">{i + 1} / {steps.length}</span>
        <button className="primary" onClick={() => setI(i + 1)} disabled={i === steps.length - 1}>下一步 ▶</button>
        <button onClick={() => setI(steps.length - 1)} disabled={i === steps.length - 1} aria-label="跳到结算">⏭</button>
        <button className="replay-equity" onClick={() => onOpenEquity(equityAt())} disabled={step.folded[hand.heroSeat]}>算这一刻的胜率</button>
      </div>
      <div className="panel coach-panel">
        <h3>教练点评</h3>
        <CoachSummary decisions={decisions} />
        <DecisionList decisions={decisions} onOpenRange={onOpenRange} onPick={(d) => setI(Math.max(0, stepOf(d)))} active={activeDecision} />
      </div>
      <div className="panel">
        <h3>备注 / 复盘</h3>
        <textarea
          value={note}
          placeholder="这手牌哪里打得好或不好？比如：River 应该 Fold，对手松凶但这条线很强…"
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => { updateNote(hand.id, note); onChange(); }}
        />
      </div>
    </div>
  );
}
