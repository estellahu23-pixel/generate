import { useEffect, useMemo, useState } from 'react';
import Drill from './Drill';
import { WhyList } from './questions';
import { whyLines } from '../gto/explain';
import { ALL_HANDS, combosOf, Freq, freqOf, gridLabel, Position, SPOT_BY_ID, Spot, SpotKind, SPOTS, spotTotals } from '../gto/ranges';

/** Open the ranges tab on a spot; drill=true opens the drill locked to that spot. */
export interface RangeFocus { spotId: string; hand?: string; drill?: boolean }

const KINDS: [SpotKind, string][] = [
  ['rfi', 'Open 开池'],
  ['vsOpen', '面对 Open'],
  ['vs3bet', '面对 3Bet'],
];

const pct = (x: number) => `${Math.round(x * 100)}%`;
const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;

/** Plain-language action for one hand. */
export function describeFreq(spot: Spot, f: Freq): string {
  const parts: string[] = [];
  if (f.raise > 0.001) parts.push(`${spot.raiseLabel} ${pct(f.raise)}`);
  if (f.call > 0.001) parts.push(`${spot.callLabel} ${pct(f.call)}`);
  if (f.fold > 0.001) parts.push(`Fold ${pct(f.fold)}`);
  return parts.join(' · ');
}

/** Horizontal split bar: raise | call | fold. */
export function FreqBar({ f, className = '' }: { f: Freq; className?: string }) {
  return (
    <div className={`freq-bar ${className}`} aria-hidden="true">
      {f.raise > 0 && <span className="seg raise" style={{ flexGrow: f.raise }} />}
      {f.call > 0 && <span className="seg call" style={{ flexGrow: f.call }} />}
      {f.fold > 0 && <span className="seg fold" style={{ flexGrow: f.fold }} />}
    </div>
  );
}

/** 13x13 chart. Cells are buttons when onPick is given, otherwise static. */
export function RangeGrid({ spot, hand, onPick, compact }: { spot: Spot; hand: string | null; onPick?: (h: string) => void; compact?: boolean }) {
  return (
    <div className={`range-grid ${compact ? 'compact' : ''}`} role="grid" aria-label={`${spot.title} 范围表`}>
      {Array.from({ length: 13 }, (_, r) => (
        <div key={r} role="row" className="range-row">
          {Array.from({ length: 13 }, (_, c) => {
            const h = gridLabel(r, c);
            const f = freqOf(spot, h);
            const a = f.raise * 100, b = (f.raise + f.call) * 100;
            const Tag = onPick ? 'button' : 'div';
            return (
              <Tag
                key={h}
                role="gridcell"
                className={`rc ${f.raise >= 0.5 ? 'dark' : f.raise + f.call >= 0.5 ? 'mid-call' : ''} ${hand === h ? 'sel' : ''}`}
                style={{ backgroundImage: `linear-gradient(to right, var(--range-raise) ${a}%, var(--range-call) ${a}% ${b}%, var(--range-fold) ${b}%)` }}
                title={`${h}：${describeFreq(spot, f)}`}
                aria-label={`${h}，${describeFreq(spot, f)}`}
                aria-selected={hand === h}
                onClick={onPick ? () => onPick(h) : undefined}
              >
                {h}
              </Tag>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default function Ranges({ focus }: { focus: RangeFocus | null }) {
  const [mode, setMode] = useState<'chart' | 'drill'>('chart');
  const [drillSpot, setDrillSpot] = useState<string | undefined>();
  const [spotId, setSpotId] = useState('rfi-UTG');
  const [hand, setHand] = useState<string | null>(null);

  useEffect(() => {
    if (focus && SPOT_BY_ID.has(focus.spotId)) {
      setSpotId(focus.spotId);
      setHand(focus.hand ?? null);
      if (focus.drill) setDrillSpot(focus.spotId);
      setMode(focus.drill ? 'drill' : 'chart');
    }
  }, [focus]);

  const spot = SPOT_BY_ID.get(spotId)!;
  const totals = useMemo(() => spotTotals(spot), [spot]);
  const sameKind = SPOTS.filter((s) => s.kind === spot.kind);
  const heroes = [...new Set(sameKind.map((s) => s.hero))];
  const villains = spot.kind === 'vsOpen' ? sameKind.filter((s) => s.hero === spot.hero).map((s) => s.villain!) : [];

  const pick = (kind: SpotKind, hero?: Position, villain?: Position) => {
    const list = SPOTS.filter((s) => s.kind === kind);
    const h = hero && list.some((s) => s.hero === hero) ? hero : list[0].hero;
    const byHero = list.filter((s) => s.hero === h);
    const s = byHero.find((x) => x.villain === villain) ?? byHero[byHero.length - 1];
    setSpotId(s.id);
  };

  const selected = hand ? freqOf(spot, hand) : null;
  const playable = ALL_HANDS.filter((h) => freqOf(spot, h).fold < 1).length;

  const modeSwitch = (
    <div className="seg-group mode-switch" role="tablist" aria-label="模式">
      <button role="tab" aria-selected={mode === 'chart'} className={mode === 'chart' ? 'active' : ''} onClick={() => setMode('chart')}>范围表</button>
      <button role="tab" aria-selected={mode === 'drill'} className={mode === 'drill' ? 'active' : ''} onClick={() => setMode('drill')}>练习</button>
    </div>
  );

  if (mode === 'drill') {
    return (
      <div className="ranges">
        {modeSwitch}
        <Drill
          lockedSpot={drillSpot}
          onUnlock={() => setDrillSpot(undefined)}
          onLock={setDrillSpot}
          onOpenChart={(id, h) => { setSpotId(id); setHand(h); setMode('chart'); }}
        />
      </div>
    );
  }

  return (
    <div className="ranges">
      {modeSwitch}
      <section className="panel range-controls">
        <div className="seg-group" role="tablist" aria-label="场景">
          {KINDS.map(([k, name]) => (
            <button key={k} role="tab" aria-selected={spot.kind === k} className={spot.kind === k ? 'active' : ''} onClick={() => pick(k, spot.hero, spot.villain)}>
              {name}
            </button>
          ))}
        </div>
        <div className="range-pickers">
          <div className="picker">
            <span className="picker-label">{spot.kind === 'vs3bet' ? '你 Open 的位置' : '你的位置'}</span>
            <div className="chips">
              {heroes.map((p) => (
                <button key={p} className={`chip ${p === spot.hero ? 'active' : ''}`} aria-pressed={p === spot.hero} onClick={() => pick(spot.kind, p, spot.villain)}>{p}</button>
              ))}
            </div>
          </div>
          {spot.kind === 'vsOpen' && (
            <div className="picker">
              <span className="picker-label">谁 Open</span>
              <div className="chips">
                {villains.map((p) => (
                  <button key={p} className={`chip ${p === spot.villain ? 'active' : ''}`} aria-pressed={p === spot.villain} onClick={() => pick('vsOpen', spot.hero, p)}>{p}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="range-body">
        <section className="panel range-grid-panel">
          <RangeGrid spot={spot} hand={hand} onPick={(h) => setHand(hand === h ? null : h)} />
          <div className="range-legend">
            <span><i className="sw raise" />{spot.raiseLabel} {pct1(totals.raise)}</span>
            {totals.call > 0 && <span><i className="sw call" />{spot.callLabel} {pct1(totals.call)}</span>}
            <span><i className="sw fold" />Fold {pct1(totals.fold)}</span>
            <span className="muted">按组合数计算 · 共 {playable} 种手牌会继续</span>
          </div>
        </section>

        <aside className="range-side">
          <section className="panel">
            <h2 className="range-title">{spot.title}</h2>
            <p className="range-sizing">{spot.sizing}</p>
            <button className="link" onClick={() => { setDrillSpot(spot.id); setMode('drill'); }}>专门练这张表</button>
            {spot.note && <p className="hint-note">{spot.note}</p>}
            {selected && hand ? (
              <div className="range-hand">
                <div className="range-hand-head">
                  <span className="range-hand-label">{hand}</span>
                  <span className="muted">{combosOf(hand)} 种组合</span>
                </div>
                <FreqBar f={selected} className="lg" />
                <div className="range-hand-freqs">
                  <div><span>{spot.raiseLabel}</span><b>{pct(selected.raise)}</b></div>
                  {spot.call.size > 0 && <div><span>{spot.callLabel}</span><b>{pct(selected.call)}</b></div>}
                  <div><span>Fold</span><b>{pct(selected.fold)}</b></div>
                </div>
                <WhyList lines={whyLines(spot, hand)} />
              </div>
            ) : (
              <p className="muted">点表格里的任意一手牌，查看具体频率。</p>
            )}
          </section>
          <section className="panel range-help">
            <h3>怎么看这张表</h3>
            <ul>
              <li>右上半区是同花（s），左下半区是不同花（o），对角线是对子。</li>
              <li>深蓝 = {spot.raiseLabel}，浅蓝 = Call，灰色 = Fold。一格里有两种颜色，就是<b>混合策略</b>：同一手牌按比例有时这样打、有时那样打。</li>
              <li>刚开始学，可以把混合的手牌简化成占比更大的那个动作，损失很小。</li>
              <li>这些是 6 人桌、100BB 深度的近似 Solver 范围，已经四舍五入成好记的频率，不是精确解。对手明显很松或很紧时，应该相应调整。</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
