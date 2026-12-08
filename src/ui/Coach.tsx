import { useEffect, useMemo, useState } from 'react';
import { analyzePostflop, buildReport, Decision, LEAKS, Report } from '../coach/coach';
import { SPOT_BY_ID } from '../gto/ranges';
import type { HandRecord } from '../storage';
import type { RangeFocus } from './Ranges';

const VERDICT: Record<Decision['verdict'], { mark: string; label: string }> = {
  good: { mark: '✓', label: '好' },
  ok: { mark: '~', label: '可以' },
  mistake: { mark: '!', label: '有问题' },
};

const STREET: Record<Decision['street'], string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

export function VerdictMark({ v }: { v: Decision['verdict'] }) {
  return <span className={`coach-mark ${v}`} aria-label={VERDICT[v].label}>{VERDICT[v].mark}</span>;
}

/** One graded decision: verdict, what you did, why, and a way to practise the spot. */
export function DecisionItem({ d, onOpenRange, onPick, active }: {
  d: Decision;
  onOpenRange?: (f: RangeFocus) => void;
  onPick?: () => void;
  active?: boolean;
}) {
  return (
    <li className={`coach-item ${d.verdict}${active ? ' active' : ''}`}>
      <VerdictMark v={d.verdict} />
      <div className="coach-body">
        <div className="coach-title">
          <span className="coach-street">{STREET[d.street]}</span>
          {onPick ? <button className="link coach-jump" onClick={onPick}>{d.title}</button> : <b>{d.title}</b>}
        </div>
        <div className="coach-detail">{d.detail}</div>
        {d.leak && <div className="coach-leak">{LEAKS[d.leak].title}</div>}
        {onOpenRange && d.spotId && d.verdict !== 'good' && (
          <div className="coach-links">
            <button className="link" onClick={() => onOpenRange({ spotId: d.spotId!, hand: d.hand })}>看范围表</button>
            <button className="link" onClick={() => onOpenRange({ spotId: d.spotId!, drill: true })}>专练这个场景</button>
          </div>
        )}
      </div>
    </li>
  );
}

export function DecisionList({ decisions, onOpenRange, onPick, active }: {
  decisions: Decision[];
  onOpenRange?: (f: RangeFocus) => void;
  onPick?: (d: Decision) => void;
  active?: number;
}) {
  return (
    <ul className="coach-list">
      {decisions.map((d) => (
        <DecisionItem key={d.index} d={d} onOpenRange={onOpenRange} onPick={onPick && (() => onPick(d))} active={active === d.index} />
      ))}
    </ul>
  );
}

export function CoachSummary({ decisions }: { decisions: Decision[] }) {
  const m = decisions.filter((d) => d.verdict === 'mistake').length;
  const g = decisions.filter((d) => d.verdict === 'good').length;
  if (!decisions.length) return <div className="muted coach-sum">这手牌没有可点评的决定（比如没人加注的底池，或翻牌后是多人底池）。</div>;
  return (
    <div className="coach-sum">
      {m ? <b className="neg">{m} 个问题</b> : <b className="pos">没发现明显问题</b>}
      <span className="muted">，{decisions.length} 个决定里 {g} 个打得好</span>
    </div>
  );
}

// ---------------- Postflop cache ----------------
// Postflop grading runs an equity simulation per decision, so the results are kept per hand id.

const CACHE_KEY = 'poker.coach.v2';
type Cache = Record<string, Decision[]>;
function loadCache(): Cache {
  localStorage.removeItem('poker.coach.v1'); // graded before bets and checks were
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch { return {}; }
}
function saveCache(c: Cache, ids: Set<string>) {
  // Drop entries for hands that were deleted.
  const kept: Cache = {};
  for (const id of Object.keys(c)) if (ids.has(id)) kept[id] = c[id];
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(kept)); } catch { /* full: fine, it is only a cache */ }
}

/** Postflop decisions for a single hand, from the cache or computed now. */
export function postflopFor(h: HandRecord): Decision[] {
  const c = loadCache();
  if (c[h.id]) return c[h.id];
  const ds = analyzePostflop(h);
  c[h.id] = ds;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* ignore */ }
  return ds;
}

/** Computes the postflop cache for every hand in small slices so the page stays responsive. */
export function usePostflop(hands: HandRecord[]) {
  const [state, setState] = useState<{ map: Map<string, Decision[]>; done: number }>(() => ({ map: new Map(), done: 0 }));
  useEffect(() => {
    let cancelled = false;
    const cache = loadCache();
    const ids = new Set(hands.map((h) => h.id));
    const todo = hands.filter((h) => !cache[h.id]);
    const sawFlop = (h: HandRecord) => h.board.length > 0;
    let k = 0;
    const publish = () => setState({ map: new Map(Object.entries(cache)), done: hands.length - (todo.length - k) });
    publish();
    const tick = () => {
      if (cancelled) return;
      const t0 = performance.now();
      while (k < todo.length && performance.now() - t0 < 30) {
        const h = todo[k++];
        cache[h.id] = sawFlop(h) ? analyzePostflop(h, 1500) : [];
      }
      publish();
      if (k < todo.length) setTimeout(tick, 0);
      else saveCache(cache, ids);
    };
    if (todo.length) setTimeout(tick, 0); else saveCache(cache, ids);
    return () => { cancelled = true; };
  }, [hands]);
  return state;
}

// ---------------- Report ----------------

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function CoachReport({ hands, onOpenHand, onOpenRange }: {
  hands: HandRecord[];
  onOpenHand: (id: string) => void;
  onOpenRange: (f: RangeFocus) => void;
}) {
  const post = usePostflop(hands);
  const report: Report = useMemo(() => buildReport(hands, post.map), [hands, post.map]);
  const computing = post.done < hands.length;

  if (!hands.length) {
    return <div className="muted empty-list">还没有手牌。去「牌桌」打一些，或录入实战手牌，教练会在这里找出你最常犯的错误。</div>;
  }
  const acc = report.graded ? (report.good + report.ok) / report.graded : 0;
  const few = report.graded < 30;
  return (
    <div className="coach-report">
      <div className="stats coach-stats">
        <div className="stat"><div className="stat-label">分析手数</div><div className="stat-value">{report.hands}</div></div>
        <div className="stat"><div className="stat-label">点评的决定</div><div className="stat-value">{report.graded}</div></div>
        <div className="stat" title="打得好 + 可以 的比例">
          <div className="stat-label">决定正确率</div>
          <div className={`stat-value ${acc >= 0.85 ? 'pos' : acc < 0.7 ? 'neg' : ''}`}>{report.graded ? pct(acc) : '—'}</div>
          <div className="stat-hint">好 {report.good} · 可以 {report.ok} · 问题 {report.mistakes}</div>
        </div>
      </div>
      {computing && <div className="muted coach-progress">正在分析翻牌后的决定… {post.done} / {hands.length}</div>}
      {few && <div className="hint-note">样本还少（{report.graded} 个决定），下面的结论只是初步的。打到 100 手以上会更可靠。</div>}

      <section className="panel">
        <h3>你最常犯的错误</h3>
        {!report.leaks.length ? (
          <div className="muted">{report.graded ? '目前没发现重复出现的错误，继续保持。' : '还没有可点评的决定。'}</div>
        ) : (
          <ol className="leak-list">
            {report.leaks.slice(0, 5).map((l) => (
              <li key={l.tag} className="leak">
                <div className="leak-head">
                  <b>{LEAKS[l.tag].title}</b>
                  <span className="leak-count">{l.count} 次</span>
                </div>
                <p className="leak-advice">{LEAKS[l.tag].advice}</p>
                <div className="leak-examples">
                  {l.examples.map((e) => (
                    <button key={e.handId + e.decision.index} className="chip" onClick={() => onOpenHand(e.handId)}>
                      {e.decision.title}
                    </button>
                  ))}
                </div>
                {l.spotId && (
                  <button className="primary leak-drill" onClick={() => onOpenRange({ spotId: l.spotId!, drill: true })}>
                    专练：{SPOT_BY_ID.get(l.spotId)?.title}
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="panel">
        <h3>翻前频率 vs 范围表</h3>
        <p className="muted rate-intro">「范围表」一栏是：如果你拿到的这些牌都按范围表打，这个比例应该是多少。差距大的地方就是漏洞。</p>
        <div className="rate-groups">
          {report.rates.filter((g) => g.rows.length).map((g) => (
            <div key={g.title} className="rate-group">
              <div className="rate-title">{g.title}</div>
              <div className="rate-hint muted">{g.hint}</div>
              <table className="rate-table">
                <thead><tr><th>位置</th><th>样本</th><th>你</th><th>范围表</th><th>差</th></tr></thead>
                <tbody>
                  {g.rows.map((r) => {
                    const you = r.actual / r.n, exp = r.expected / r.n, diff = you - exp;
                    const big = r.n >= 5 && Math.abs(diff) >= 0.1;
                    return (
                      <tr key={r.key}>
                        <td>{r.label}</td>
                        <td className="muted">{r.n}</td>
                        <td>{pct(you)}</td>
                        <td>{pct(exp)}</td>
                        <td className={big ? 'neg' : 'muted'}>{diff >= 0 ? '+' : ''}{Math.round(diff * 100)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
          {!report.rates.some((g) => g.rows.length) && <div className="muted">只统计 6 人桌的手牌。</div>}
        </div>
      </section>
      <p className="muted coach-foot">
        翻前按 6 人桌 100BB 的近似 GTO 范围评分。翻牌后只点评「面对下注时跟注还是弃牌」，用 Pot Odds 对比你对对手翻前范围的胜率；
        它不知道对手翻牌后的下注让范围变得多强，所以只能抓出明显的价格错误，不能代替 Solver。
      </p>
    </div>
  );
}
