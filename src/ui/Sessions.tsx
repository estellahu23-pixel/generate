import { useEffect, useMemo, useRef, useState } from 'react';
import {
  bbFromStakes, bbWon, CURRENCIES, Group, hoursFor, LiveSession, loadCur, loadLive, loadSessions, profit,
  saveCur, saveLive, saveSessions, Session, STATE_TAGS, stats, Stats,
} from '../live/sessions';

/*
 * 线下记账: log live sessions (or time one on the phone at the table) and see what they add up to.
 */

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const tagName = (id: string) => STATE_TAGS.find((t) => t.id === id)?.name ?? id;
const COMMON_STAKES = ['1/2', '1/3', '2/5', '5/10', '10/20', '25/50'];

function money(cur: string, x: number, sign = false) {
  const abs = Math.abs(Math.round(x)).toLocaleString('zh-CN');
  return `${x < 0 ? '−' : sign && x > 0 ? '+' : ''}${cur}${abs}`;
}
const num = (x: number, d = 1, sign = false) => `${x < 0 ? '−' : sign && x > 0 ? '+' : ''}${Math.abs(x).toFixed(d)}`;
const tone = (x: number) => (x > 0 ? 'pos' : x < 0 ? 'neg' : '');
const dateText = (t: number) => { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
const hoursText = (h: number) => `${+h.toFixed(2)} 小时`;
function localInput(t: number) {
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

export default function Sessions() {
  const [list, setList] = useState<Session[]>(loadSessions);
  const [live, setLive] = useState<LiveSession | null>(loadLive);
  const [cur, setCur] = useState(loadCur);
  const [editing, setEditing] = useState<Session | null>(null);
  const [starting, setStarting] = useState(false);
  const st = useMemo(() => stats(list), [list]);
  const venues = useMemo(() => [...new Set(list.map((s) => s.venue.trim()).filter(Boolean))], [list]);
  const stakesUsed = useMemo(() => [...new Set([...list.map((s) => s.stakes), ...COMMON_STAKES])], [list]);
  const last = list.length ? [...list].sort((a, b) => b.time - a.time)[0] : null;

  const commit = (next: Session[]) => { saveSessions(next); setList(loadSessions()); };
  const save = (s: Session) => {
    commit(list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [...list, s]);
    setEditing(null);
    if (live && s.time === live.start) { saveLive(null); setLive(null); }
  };
  const remove = (id: string) => { commit(list.filter((x) => x.id !== id)); setEditing(null); };
  const blank = (over: Partial<Session> = {}): Session => ({
    id: newId(), time: Date.now() - 4 * 3600000, hours: 4, stakes: last?.stakes ?? '1/2', bb: last?.bb ?? 2,
    venue: last?.venue ?? '', buyIn: last?.buyIn ?? 0, cashOut: 0, tags: [], note: '', ...over,
  });

  return (
    <div className="sessions">
      <section className="panel ses-head">
        <div>
          <h2>线下记账</h2>
          <p className="muted">每次线下打完记一笔：买入、带走多少、打了几小时。看你每小时赢多少、在哪个级别和哪家店打得好，以及状态差的时候输多少。开了同步的话，手机和电脑都能看到。</p>
        </div>
        <div className="ses-tools">
          <label className="ses-cur">
            <span className="muted">货币</span>
            <select value={cur} onChange={(e) => { setCur(e.target.value); saveCur(e.target.value); }}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          {!live && <button onClick={() => { setStarting(true); setEditing(null); }}>开始计时</button>}
          <button className="primary" onClick={() => { setEditing(blank()); setStarting(false); }}>记一场</button>
        </div>
      </section>

      {starting && !live && (
        <StartForm
          init={{ start: Date.now(), stakes: last?.stakes ?? '1/2', bb: last?.bb ?? 2, venue: last?.venue ?? '', buyIn: last?.buyIn ?? 0 }}
          cur={cur} venues={venues} stakes={stakesUsed}
          onStart={(l) => { saveLive(l); setLive(l); setStarting(false); }}
          onCancel={() => setStarting(false)}
        />
      )}
      {live && (
        <LiveCard
          live={live} cur={cur}
          onChange={(l) => { saveLive(l); setLive(l); }}
          onEnd={() => {
            const h = Math.max(0.25, Math.round(((Date.now() - live.start) / 3600000) * 4) / 4);
            setEditing(blank({ time: live.start, hours: h, stakes: live.stakes, bb: live.bb, venue: live.venue, buyIn: live.buyIn, cashOut: 0 }));
          }}
          onDiscard={() => { saveLive(null); setLive(null); }}
        />
      )}
      {editing && (
        <Editor
          key={editing.id} s={editing} cur={cur} venues={venues} stakes={stakesUsed}
          isNew={!list.some((x) => x.id === editing.id)}
          onSave={save} onCancel={() => setEditing(null)} onDelete={() => remove(editing.id)}
        />
      )}

      {list.length === 0 ? (
        <section className="panel"><p className="muted ses-empty">还没有记录。打完一场点「记一场」，或者到店坐下时点「开始计时」，走的时候结束，时长会自动算好。</p></section>
      ) : (
        <>
          <Tiles st={st} cur={cur} />
          <Chart st={st} cur={cur} />
          <Confidence st={st} />
          <div className="ses-groups">
            <GroupTable title="按级别" rows={st.byStakes} cur={cur} />
            <GroupTable title="按场地" rows={st.byVenue} cur={cur} />
            {st.byTag.length > 0 && <TagTable st={st} />}
          </div>
          <SessionList list={list} cur={cur} onEdit={(s) => { setEditing(s); setStarting(false); }} />
        </>
      )}
    </div>
  );
}

function Tiles({ st, cur }: { st: Stats; cur: string }) {
  const T = ({ label, value, hint, cls }: { label: string; value: string; hint?: string; cls?: string }) => (
    <div className="stat"><div className="stat-label">{label}</div><div className={`stat-value ${cls ?? ''}`}>{value}</div>{hint && <div className="stat-hint">{hint}</div>}</div>
  );
  return (
    <section className="stats ses-stats" aria-label="汇总">
      <T label="总盈亏" value={money(cur, st.profit, true)} cls={tone(st.profit)} hint={`${st.n} 场 · ${hoursText(st.hours)}`} />
      <T label="每小时" value={money(cur, st.perHour, true)} cls={tone(st.perHour)} hint="总盈亏 ÷ 总时长" />
      <T label="bb / 小时" value={num(st.bbPerHour, 1, true)} cls={tone(st.bbPerHour)} hint="按大盲算，不同级别可以比" />
      <T label="bb / 100 手" value={num(st.bb100, 1, true)} cls={tone(st.bb100)} hint={st.bb100Exact ? '按你记的手数' : '没记手数的场按每小时 30 手估'} />
      <T label="赢的场次" value={`${st.winning} / ${st.n}`} hint={st.n ? `${Math.round((st.winning / st.n) * 100)}%` : ''} />
      <T label="最大回撤" value={money(cur, -st.drawdown)} cls={st.drawdown ? 'neg' : ''} hint="从最高点最多回落多少" />
      <T label="单场最好" value={st.best ? money(cur, profit(st.best), true) : '—'} cls={st.best ? tone(profit(st.best)) : ''} hint={st.best ? `${dateText(st.best.time)} ${st.best.venue}` : ''} />
      <T label="单场最差" value={st.worst ? money(cur, profit(st.worst), true) : '—'} cls={st.worst ? tone(profit(st.worst)) : ''} hint={st.worst ? `${dateText(st.worst.time)} ${st.worst.venue}` : ''} />
    </section>
  );
}

/** Running total against hours played, one point per session, with a hover read-out. */
function Chart({ st, cur }: { st: Stats; cur: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 220, L = 64, R = 12, T = 12, B = 28;
  const pts = [{ hours: 0, total: 0 }, ...st.curve.map((c) => ({ hours: c.hours, total: c.total }))];
  const maxH = Math.max(1, pts[pts.length - 1].hours);
  const lo = Math.min(0, ...pts.map((p) => p.total)), hi = Math.max(0, ...pts.map((p) => p.total));
  const ticks = niceTicks(lo, hi, 4);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const x = (h: number) => L + (h / maxH) * (w - L - R);
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.hours).toFixed(1)},${y(p.total).toFixed(1)}`).join('');
  const xt = niceTicks(0, maxH, Math.min(5, Math.ceil(maxH)));
  const hv = hover !== null ? st.curve[hover] : null;

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left + L;
    let best = 0, d = Infinity;
    st.curve.forEach((c, i) => { const dd = Math.abs(x(c.hours) - px); if (dd < d) { d = dd; best = i; } });
    setHover(best);
  };

  return (
    <section className="panel ses-chart">
      <h3>累计盈亏（横轴：累计打牌小时）</h3>
      <div className="ses-plot" ref={box}>
        <svg width={w} height={H} role="img" aria-label={`累计盈亏，${st.n} 场后 ${money(cur, st.profit, true)}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={w - R} y1={y(t)} y2={y(t)} className={t === 0 ? 'ses-zero' : 'ses-grid'} />
              <text x={L - 8} y={y(t)} className="ses-axis" textAnchor="end" dominantBaseline="middle">{money(cur, t)}</text>
            </g>
          ))}
          {xt.map((t) => (
            <text key={t} x={x(t)} y={H - 8} className="ses-axis" textAnchor="middle">{+t.toFixed(1)}h</text>
          ))}
          <path d={path} className="ses-line" />
          {hv && (
            <>
              <line x1={x(hv.hours)} x2={x(hv.hours)} y1={T} y2={H - B} className="ses-cross" />
              <circle cx={x(hv.hours)} cy={y(hv.total)} r={5} className="ses-dot" />
            </>
          )}
          <rect x={L} y={T} width={Math.max(0, w - L - R)} height={H - T - B} fill="transparent"
            onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
        {hv && (
          <div className="ses-tip" style={{ left: Math.min(Math.max(x(hv.hours), 90), w - 90), top: Math.max(0, y(hv.total) - 76) }}>
            <b>{dateText(hv.s.time)} · {hv.s.venue || '未填场地'} · {hv.s.stakes}</b>
            <span>这场 <em className={tone(profit(hv.s))}>{money(cur, profit(hv.s), true)}</em>（{hoursText(hv.s.hours)}）</span>
            <span>累计 {money(cur, hv.total, true)}</span>
          </div>
        )}
      </div>
    </section>
  );
}

function niceTicks(lo: number, hi: number, n: number): number[] {
  if (hi - lo <= 0) return [lo - 1, lo, lo + 1];
  const raw = (hi - lo) / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let t = Math.floor(lo / step) * step; t <= hi + step * 1e-9; t += step) out.push(+t.toFixed(10));
  if (out[out.length - 1] < hi) out.push(out[out.length - 1] + step);
  return out;
}

function Confidence({ st }: { st: Stats }) {
  if (!st.range || st.sdHour === null) {
    return <p className="muted ses-conf">记满 3 场以后，这里会估计你真实的胜率大概在什么范围。</p>;
  }
  const [a, b] = st.range;
  const sure = a > 0 ? '已经可以比较有把握地说你是赢的。' : b < 0 ? '按现在的数据，你在这个级别大概率是输的。' : '这个范围跨过了 0：现在还说不准你是赢家还是输家，结果里运气占了很大一部分。';
  return (
    <section className="panel ses-conf">
      <p>按你这几场的输赢波动（每小时约 ±{st.sdHour.toFixed(0)} bb），你真实的胜率有 95% 的可能在 <b>{num(a, 1, true)}</b> 到 <b>{num(b, 1, true)}</b> bb/小时之间。{sure}</p>
      {b - a > 10 && <p className="muted">要把范围缩到 ±5 bb/小时，大约需要 {hoursFor(st.sdHour, 5).toLocaleString('zh-CN')} 小时。线下一年打几百小时也只能看出个大概，别因为几场输赢就改打法。</p>}
    </section>
  );
}

function GroupTable({ title, rows, cur }: { title: string; rows: Group[]; cur: string }) {
  return (
    <section className="panel ses-group">
      <h3>{title}</h3>
      <table className="ses-table">
        <thead><tr><th></th><th className="num">场</th><th className="num">小时</th><th className="num">盈亏</th><th className="num">bb/小时</th></tr></thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.key}>
              <td>{g.key}</td>
              <td className="num">{g.n}</td>
              <td className="num">{+g.hours.toFixed(1)}</td>
              <td className={`num ${tone(g.profit)}`}>{money(cur, g.profit, true)}</td>
              <td className={`num ${tone(g.bbWon)}`}>{g.hours ? num(g.bbWon / g.hours, 1, true) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function TagTable({ st }: { st: Stats }) {
  return (
    <section className="panel ses-group">
      <h3>按状态</h3>
      <table className="ses-table">
        <thead><tr><th></th><th className="num">场</th><th className="num">有这个状态</th><th className="num">其他场</th></tr></thead>
        <tbody>
          {st.byTag.map((t) => (
            <tr key={t.tag}>
              <td>{tagName(t.tag)}</td>
              <td className="num">{t.n}</td>
              <td className={`num ${tone(t.withRate)}`}>{num(t.withRate, 1, true)}</td>
              <td className={`num ${tone(t.withoutRate ?? 0)}`}>{t.withoutRate === null ? '—' : num(t.withoutRate, 1, true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted ses-note">单位 bb/小时。场次少的时候差距多半是运气，但如果「上头了」「累 / 困」长期明显更差，就该给自己定个止损或时间上限。</p>
    </section>
  );
}

function SessionList({ list, cur, onEdit }: { list: Session[]; cur: string; onEdit: (s: Session) => void }) {
  const rows = [...list].sort((a, b) => b.time - a.time);
  return (
    <section className="panel ses-list">
      <h3>全部记录</h3>
      <div className="ses-scroll">
        <table className="ses-table">
          <thead><tr><th>日期</th><th>场地</th><th>级别</th><th className="num">小时</th><th className="num">买入</th><th className="num">带走</th><th className="num">盈亏</th><th className="num">bb</th><th></th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td>{dateText(s.time)}</td>
                <td>{s.venue || '—'}{s.tags.length > 0 && <span className="ses-tags">{s.tags.map(tagName).join('、')}</span>}</td>
                <td>{s.stakes}</td>
                <td className="num">{+s.hours.toFixed(2)}</td>
                <td className="num">{money(cur, s.buyIn)}</td>
                <td className="num">{money(cur, s.cashOut)}</td>
                <td className={`num ${tone(profit(s))}`}>{money(cur, profit(s), true)}</td>
                <td className={`num ${tone(bbWon(s))}`}>{num(bbWon(s), 0, true)}</td>
                <td><button className="link" onClick={() => onEdit(s)}>编辑</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StakesFields({ stakes, bb, all, onChange }: { stakes: string; bb: number; all: string[]; onChange: (stakes: string, bb: number) => void }) {
  return (
    <div className="ses-row">
      <label className="opp-field">
        <span>级别（小盲/大盲）</span>
        <input value={stakes} list="ses-stakes" onChange={(e) => onChange(e.target.value, bbFromStakes(e.target.value) ?? bb)} placeholder="1/2" required />
        <datalist id="ses-stakes">{all.map((s) => <option key={s} value={s} />)}</datalist>
      </label>
      <label className="opp-field">
        <span>大盲是多少钱</span>
        <input type="number" inputMode="decimal" min={0} step="any" value={bb || ''} onChange={(e) => onChange(stakes, Number(e.target.value))} required />
      </label>
    </div>
  );
}

function VenueField({ value, venues, onChange }: { value: string; venues: string[]; onChange: (v: string) => void }) {
  return (
    <label className="opp-field">
      <span>场地</span>
      <input value={value} list="ses-venues" onChange={(e) => onChange(e.target.value)} placeholder="比如：某某俱乐部、朋友家局" maxLength={40} />
      <datalist id="ses-venues">{venues.map((v) => <option key={v} value={v} />)}</datalist>
    </label>
  );
}

function StartForm({ init, cur, venues, stakes, onStart, onCancel }: {
  init: LiveSession; cur: string; venues: string[]; stakes: string[];
  onStart: (l: LiveSession) => void; onCancel: () => void;
}) {
  const [l, setL] = useState(init);
  return (
    <form className="panel ses-form" onSubmit={(e) => { e.preventDefault(); onStart({ ...l, start: Date.now() }); }}>
      <h3>开始计时</h3>
      <p className="muted">坐下时点开始，走的时候点结束，时长自动算。页面关了也没关系，计时存在这台设备上。</p>
      <StakesFields stakes={l.stakes} bb={l.bb} all={stakes} onChange={(s, b) => setL({ ...l, stakes: s, bb: b })} />
      <div className="ses-row">
        <VenueField value={l.venue} venues={venues} onChange={(v) => setL({ ...l, venue: v })} />
        <label className="opp-field">
          <span>买入（{cur}）</span>
          <input type="number" inputMode="decimal" min={0} step="any" value={l.buyIn || ''} onChange={(e) => setL({ ...l, buyIn: Number(e.target.value) })} />
        </label>
      </div>
      <div className="opp-actions">
        <button className="primary" type="submit" disabled={!l.bb}>开始</button>
        <button type="button" onClick={onCancel}>取消</button>
      </div>
    </form>
  );
}

function LiveCard({ live, cur, onChange, onEnd, onDiscard }: {
  live: LiveSession; cur: string; onChange: (l: LiveSession) => void; onEnd: () => void; onDiscard: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [add, setAdd] = useState('');
  const [ask, setAsk] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const mins = Math.max(0, Math.floor((now - live.start) / 60000));
  return (
    <section className="panel ses-live" aria-live="polite">
      <div className="ses-live-head">
        <span className="ses-live-dot" aria-hidden="true" />
        <b>正在打</b>
        <span className="muted">{live.venue || '未填场地'} · {live.stakes} · 已经 {Math.floor(mins / 60)} 小时 {mins % 60} 分</span>
      </div>
      <div className="ses-live-buy">买入合计 <b>{money(cur, live.buyIn)}</b></div>
      <form className="ses-live-actions" onSubmit={(e) => {
        e.preventDefault();
        const v = Number(add);
        if (v > 0) { onChange({ ...live, buyIn: live.buyIn + v }); setAdd(''); }
      }}>
        <input type="number" inputMode="decimal" min={0} step="any" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="加买金额" aria-label="加买金额" />
        <button type="submit" disabled={!(Number(add) > 0)}>加买</button>
        <button type="button" className="primary" onClick={onEnd}>结束这场</button>
        {ask ? (
          <span className="opp-confirm">不记这场？<button type="button" className="link danger-link" onClick={onDiscard}>放弃</button><button type="button" className="link" onClick={() => setAsk(false)}>取消</button></span>
        ) : <button type="button" className="link danger-link" onClick={() => setAsk(true)}>放弃</button>}
      </form>
    </section>
  );
}

function Editor({ s: init, cur, venues, stakes, isNew, onSave, onCancel, onDelete }: {
  s: Session; cur: string; venues: string[]; stakes: string[]; isNew: boolean;
  onSave: (s: Session) => void; onCancel: () => void; onDelete: () => void;
}) {
  const [s, setS] = useState(init);
  const [ask, setAsk] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, []);
  const toggle = (t: string) => setS({ ...s, tags: s.tags.includes(t) ? s.tags.filter((x) => x !== t) : [...s.tags, t] });
  const p = s.cashOut - s.buyIn;
  const ok = s.hours > 0 && s.bb > 0 && s.stakes.trim() !== '';
  return (
    <form ref={ref} className="panel ses-form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave({ ...s, stakes: s.stakes.trim(), venue: s.venue.trim(), note: s.note.trim() }); }}>
      <h3>{isNew ? '记一场' : '编辑这场'}</h3>
      <div className="ses-row">
        <label className="opp-field">
          <span>开始时间</span>
          <input type="datetime-local" value={localInput(s.time)} onChange={(e) => { const t = new Date(e.target.value).getTime(); if (Number.isFinite(t)) setS({ ...s, time: t }); }} required />
        </label>
        <label className="opp-field">
          <span>打了几小时</span>
          <input type="number" inputMode="decimal" min={0.25} step={0.25} value={s.hours || ''} onChange={(e) => setS({ ...s, hours: Number(e.target.value) })} required />
        </label>
      </div>
      <StakesFields stakes={s.stakes} bb={s.bb} all={stakes} onChange={(st, b) => setS({ ...s, stakes: st, bb: b })} />
      <VenueField value={s.venue} venues={venues} onChange={(v) => setS({ ...s, venue: v })} />
      <div className="ses-row">
        <label className="opp-field">
          <span>买入合计（{cur}，含加买）</span>
          <input type="number" inputMode="decimal" min={0} step="any" value={s.buyIn || ''} onChange={(e) => setS({ ...s, buyIn: Number(e.target.value) })} />
        </label>
        <label className="opp-field">
          <span>带走（{cur}）</span>
          <input type="number" inputMode="decimal" min={0} step="any" value={Number.isFinite(s.cashOut) ? String(s.cashOut) : ''} onChange={(e) => setS({ ...s, cashOut: Number(e.target.value) })} />
        </label>
      </div>
      <div className={`ses-result ${tone(p)}`}>这场 {money(cur, p, true)}{s.bb > 0 && <>（{num(p / s.bb, 0, true)} bb）</>}</div>
      <label className="opp-field">
        <span>手数（可不填，不填按每小时 30 手估）</span>
        <input type="number" inputMode="numeric" min={0} step={1} value={s.hands ?? ''} onChange={(e) => setS({ ...s, hands: e.target.value === '' ? undefined : Number(e.target.value) })} />
      </label>
      <fieldset className="opp-field">
        <legend>状态（可多选）</legend>
        <div className="chips">
          {STATE_TAGS.map((t) => (
            <button type="button" key={t.id} className={`chip ${s.tags.includes(t.id) ? 'active' : ''}`} aria-pressed={s.tags.includes(t.id)} onClick={() => toggle(t.id)}>{t.name}</button>
          ))}
        </div>
      </fieldset>
      <label className="opp-field">
        <span>备注</span>
        <textarea value={s.note} onChange={(e) => setS({ ...s, note: e.target.value })} rows={2} maxLength={500} placeholder="比如：桌上两个跟注站；AA 被 72o 打爆" />
      </label>
      <div className="opp-actions">
        <button className="primary" type="submit" disabled={!ok}>保存</button>
        <button type="button" onClick={onCancel}>取消</button>
        {!isNew && (ask ? (
          <span className="opp-confirm">删除这场？<button type="button" className="link danger-link" onClick={onDelete}>删除</button><button type="button" className="link" onClick={() => setAsk(false)}>取消</button></span>
        ) : <button type="button" className="link danger-link" onClick={() => setAsk(true)}>删除</button>)}
      </div>
    </form>
  );
}
