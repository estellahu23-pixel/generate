import { useEffect, useMemo, useState } from 'react';
import Drill from './Drill';
import { WhyList } from './questions';
import { whyLines } from '../gto/explain';
import { ALL_HANDS, combosOf, Freq, freqOf, gridLabel, DEPTH_KINDS, LIVE_KINDS, Position, PUSH_STACKS, SHORT_KINDS, SPOT_BY_ID, Spot, SpotKind, SPOTS, spotTotals } from '../gto/ranges';

/** Open the ranges tab on a spot; drill=true opens the drill locked to that spot. */
/** practice: open the drill unlocked (the chart kinds to use were stored with focusDrillKinds). */
export interface RangeFocus { spotId: string; hand?: string; drill?: boolean; practice?: boolean }

const KIND_GROUPS: { label: string; kinds: [SpotKind, string][] }[] = [
  { label: '6 人桌', kinds: [['rfi', 'Open 开池'], ['vsOpen', '面对 Open'], ['vs3bet', '面对 3Bet'], ['bvb', '盲注对抗']] },
  { label: '线下现金局', kinds: [['rfi9', '9 人桌 Open'], ['iso', '面对 Limp']] },
  { label: '短筹码', kinds: [['push', '全下或弃牌'], ['callpush', '面对全下']] },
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

export default function Ranges({ focus, onLearn }: { focus: RangeFocus | null; onLearn: (id: string) => void }) {
  const [mode, setMode] = useState<'chart' | 'drill'>('chart');
  const [drillSpot, setDrillSpot] = useState<string | undefined>();
  const [spotId, setSpotId] = useState('rfi-UTG');
  const [hand, setHand] = useState<string | null>(null);

  useEffect(() => {
    if (focus && SPOT_BY_ID.has(focus.spotId)) {
      setSpotId(focus.spotId);
      setHand(focus.hand ?? null);
      setDrillSpot(focus.drill ? focus.spotId : undefined);
      setMode(focus.drill || focus.practice ? 'drill' : 'chart');
    }
  }, [focus]);

  const spot = SPOT_BY_ID.get(spotId)!;
  const totals = useMemo(() => spotTotals(spot), [spot]);
  const sameKind = SPOTS.filter((s) => s.kind === spot.kind && s.depth === spot.depth);
  const heroes = [...new Set(sameKind.map((s) => s.hero))];
  const villains = spot.kind === 'vsOpen' || spot.kind === 'callpush'
    ? [...new Set(sameKind.filter((s) => s.hero === spot.hero).map((s) => s.villain!))] : [];
  const short = spot.stack !== undefined;

  /** Switch chart, keeping whatever of the current choice still applies (position, opener, stack, ante). */
  const pick = (kind: SpotKind, hero?: Position, villain?: Position, stack = spot.stack, ante = spot.ante, depth = spot.depth) => {
    let list = SPOTS.filter((s) => s.kind === kind && (!DEPTH_KINDS.includes(kind) || s.depth === depth));
    if (list[0].stack !== undefined) {
      const st = stack ?? 10;
      list = list.filter((s) => s.stack === st && !!s.ante === !!ante);
    }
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
          onLearn={onLearn}
        />
      </div>
    );
  }

  return (
    <div className="ranges">
      {modeSwitch}
      <section className="panel range-controls">
        <div className="kind-groups">
          {KIND_GROUPS.map((g) => (
            <div key={g.label} className="picker">
              <span className="picker-label">{g.label}</span>
              <div className="seg-group" role="tablist" aria-label={g.label}>
                {g.kinds.map(([k, name]) => (
                  <button key={k} role="tab" aria-selected={spot.kind === k} className={spot.kind === k ? 'active' : ''} onClick={() => pick(k, spot.hero, spot.villain)}>
                    {name}
                  </button>
                ))}
              </div>
            </div>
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
          {villains.length > 0 && (
            <div className="picker">
              <span className="picker-label">{spot.kind === 'callpush' ? '谁全下' : '谁 Open'}</span>
              <div className="chips">
                {villains.map((p) => (
                  <button key={p} className={`chip ${p === spot.villain ? 'active' : ''}`} aria-pressed={p === spot.villain} onClick={() => pick(spot.kind, spot.hero, p)}>{p}</button>
                ))}
              </div>
            </div>
          )}
          {DEPTH_KINDS.includes(spot.kind) && (
            <div className="picker">
              <span className="picker-label">筹码深度</span>
              <div className="chips">
                {([40, undefined, 200] as const).map((d) => (
                  <button key={d ?? 100} className={`chip ${d === spot.depth ? 'active' : ''}`} aria-pressed={d === spot.depth} onClick={() => pick(spot.kind, spot.hero, spot.villain, undefined, undefined, d)}>{d ?? 100}BB</button>
                ))}
              </div>
            </div>
          )}
          {short && (
            <>
              <div className="picker">
                <span className="picker-label">有效筹码</span>
                <div className="chips">
                  {PUSH_STACKS.map((b) => (
                    <button key={b} className={`chip ${b === spot.stack ? 'active' : ''}`} aria-pressed={b === spot.stack} onClick={() => pick(spot.kind, spot.hero, spot.villain, b)}>{b}BB</button>
                  ))}
                </div>
              </div>
              <div className="picker">
                <span className="picker-label">前注</span>
                <div className="chips">
                  {([[false, '没有（现金局）'], [true, '有 BB 前注（锦标赛）']] as const).map(([a, l]) => (
                    <button key={l} className={`chip ${!!spot.ante === a ? 'active' : ''}`} aria-pressed={!!spot.ante === a} onClick={() => pick(spot.kind, spot.hero, spot.villain, spot.stack, a)}>{l}</button>
                  ))}
                </div>
              </div>
            </>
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
              {short ? (
                <li>深蓝 = {spot.raiseLabel}，灰色 = Fold。点一手牌可以看到它全下（或跟注）的期望值是怎么算出来的。</li>
              ) : (
                <>
                  <li>深蓝 = {spot.raiseLabel}，浅蓝 = {spot.callLabel}，灰色 = Fold。一格里有两种颜色，就是<b>混合策略</b>：同一手牌按比例有时这样打、有时那样打。</li>
                  <li>刚开始学，可以把混合的手牌简化成占比更大的那个动作，损失很小。</li>
                </>
              )}
              {spot.kind === 'bvb' && <li>盲注对抗只剩 SB 和 BB 两个人，所以 6 人桌和 9 人桌、线上和线下都用同一张表。</li>}
              {short
                ? <li>这些表是用纳什均衡（Nash）算出来的：所有人筹码一样、按筹码计算（不考虑锦标赛奖金分配），只考虑第一个跟注的人。</li>
                : LIVE_KINDS.includes(spot.kind)
                ? <li>线下表按 100BB、对手偏松偏被动来调整，不是 Solver 解；目的是在线下牌桌上好用、好记。</li>
                : spot.depth
                ? <li>{spot.depth}BB 的表是从 100BB 的表按常见的筹码深度调整推出来的（见上面的说明），不是单独解出来的 Solver 结果；用来理解「筹码深浅怎么改变打法」，频率比 100BB 的表更粗略。</li>
                : <li>这些是{spot.kind === 'bvb' ? '' : ' 6 人桌、'}100BB 深度的近似 Solver 范围，已经四舍五入成好记的频率，不是精确解。对手明显很松或很紧时，应该相应调整。</li>}
            </ul>
          </section>
          {SHORT_KINDS.includes(spot.kind) && (
            <section className="panel range-help">
              <h3>短筹码怎么用</h3>
              <ul>
                <li><b>什么时候用</b>：你（或对手）的筹码只剩 20BB 以下时。按你和对手里<b>较少</b>的那个筹码看表。</li>
                <li><b>位置</b>：按满桌叫法，6 人桌的 UTG 看 LJ 这张；人越少，前面的位置越接近 BTN。</li>
                <li><b>前注</b>：锦标赛中后期一般有 BB 前注，底池更大，全下和跟注都更宽。</li>
                <li><b>别太紧</b>：10BB 时 SB 全下超过一半的牌。等好牌的代价是盲注一圈圈被吃掉，最后只能用更少的筹码全下。</li>
                <li><b>锦标赛快进钱圈时</b>：输掉会出局，跟注要比表更紧；全下可以基本照表。</li>
                <li><b>不在盲注位、面对全下</b>：跟注范围比 SB 那张表还要再紧一点。</li>
              </ul>
            </section>
          )}
          {LIVE_KINDS.includes(spot.kind) && (
            <section className="panel range-help">
              <h3>线下现金局的调整</h3>
              <ul>
                <li><b>尺寸</b>：没人入池时 Open 到 3BB；前面有 Limper 时 Iso Raise 到 4BB，每多 1 个 Limper 再加 1BB，没有位置时再加 1BB。</li>
                <li><b>对手跟得多、诈唬少</b>：拿到好牌多下注、下大一点；少用纯诈唬；对手在河牌突然加注，通常就是真的强。</li>
                <li><b>很少 3Bet 的人 3Bet 了</b>：他的范围基本只有 QQ+、AK，JJ、AQ 这类牌不要硬拼。</li>
                <li><b>筹码深（200BB+）</b>：小对子、同花连张这类能做成大牌的牌更值钱；AJo、KQo 这类容易被压制的牌要更小心。</li>
                <li><b>多人底池</b>：前面人越多，越需要真正的好牌；顶对弱踢脚在多人底池里价值下降。</li>
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
