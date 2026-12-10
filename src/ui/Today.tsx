import { useCallback, useEffect, useMemo, useState } from 'react';
import { analyze, buildReport, ctxFromRecord, rateTotal } from '../coach/coach';
import { loadNotes } from '../opponents/notes';
import { SPOT_BY_ID } from '../gto/ranges';
import { loadHands } from '../storage';
import { ask, buildDailyPlan, focusPlan, KEY_NAMES, loadSession, newSession, saveSession, Session, Slot } from '../train/daily';
import { addDays, byDay, dayKey, loadGoal, loadLog, saveGoal, streak } from '../train/log';
import { evaluatePath, focusKeys, PathCtx, Req, STAGES, unlockedKeys } from '../train/path';
import { cardSpots, recordMine, recordPost, recordRange } from '../train/record';
import { allDecisions, Choice, collectSpots } from '../coach/myhands';
import { cachedPostflop } from '../coach/cache';
import { SpotCard } from './MyHands';
import { dueItems, INTERVALS, loadReviews } from '../train/srs';
import { PostflopQuestionCard, RangeQuestionCard } from './questions';

export type GoTab = 'play' | 'history' | 'rules' | 'opponents';

const VISITED_KEY = 'poker.visited.v1';
export function markVisited(page: string) {
  const v = new Set<string>(JSON.parse(localStorage.getItem(VISITED_KEY) || '[]'));
  if (v.has(page)) return;
  v.add(page);
  localStorage.setItem(VISITED_KEY, JSON.stringify([...v]));
}
export const loadVisited = () => new Set<string>(JSON.parse(localStorage.getItem(VISITED_KEY) || '[]'));

const pct = (x: number) => `${Math.round(x * 100)}%`;
const WHY: Record<Slot['why'], string> = { review: '复习', focus: '当前阶段', leak: '你的漏洞', mix: '综合' };

/** The last `n` preflop decisions the coach graded, newest first. */
function recentCoach(n: number) {
  const hands = loadHands();
  let count = 0, ok = 0;
  for (let i = hands.length - 1; i >= 0 && count < n; i--) {
    for (const d of analyze(ctxFromRecord(hands[i]), false)) {
      if (count >= n) break;
      count++;
      if (d.verdict !== 'mistake') ok++;
    }
  }
  return { count, ok };
}

export default function Today({ onGo, onLearn }: { onGo: (t: GoTab) => void; onLearn: (id: string) => void }) {
  const [session, setSessionState] = useState<Session | null>(loadSession);
  const [goal, setGoal] = useState(loadGoal);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((t) => t + 1);
    window.addEventListener('poker-train', on);
    return () => window.removeEventListener('poker-train', on);
  }, []);
  const setSession = useCallback((s: Session | null) => { saveSession(s); setSessionState(s); }, []);
  // Mistakes in your own hands that are not in the review deck yet (hands saved before this existed, or
  // synced from another device). Preflop is cheap; postflop only where the coach already graded the hand.
  useEffect(() => {
    const t = setTimeout(() => {
      if (cardSpots(collectSpots(loadHands().slice(-500), (h) => allDecisions(h, cachedPostflop(h))))) setTick((x) => x + 1);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const log = useMemo(loadLog, [tick, session]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hands = useMemo(loadHands, [tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const coach = useMemo(() => recentCoach(100), [tick]);
  const report = useMemo(() => buildReport(hands.slice(-300), new Map()), [hands]);
  const ctx: PathCtx = {
    log, hands: hands.length, coach, visited: loadVisited(),
    rates: { open: rateTotal(report, 'open'), defend: rateTotal(report, 'defend') },
    manual: hands.filter((h) => h.source === 'manual').length,
    notes: loadNotes().length,
  };
  const path = evaluatePath(ctx);
  const reviews = useMemo(loadReviews, [tick, session]); // eslint-disable-line react-hooks/exhaustive-deps
  const due = dueItems(reviews);
  const days = byDay(log);
  const today = dayKey();
  const todayN = days.get(today)?.n ?? 0;
  const st = streak(days, goal);
  const leak = useMemo(() => report.leaks.find((x) => x.spotId && x.count >= 2)?.spotId, [report]);

  const plan = useMemo(
    () => buildDailyPlan({ goal, due, focus: focusKeys(path), leakSpot: leak, pool: unlockedKeys(path) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goal, due.length, path.current, leak, tick],
  );
  const mix = { review: 0, focus: 0, leak: 0, mix: 0 };
  for (const s of plan) mix[s.why]++;
  const mine = plan.filter((s) => s.why === 'review' && s.item.kind === 'mine').length;

  const startDaily = () => setSession(newSession('今日训练', plan, true));
  const startFocus = (label: string, keys: string[]) => setSession(newSession(`专练：${label}`, focusPlan(keys, 20), false));
  const startReview = () => setSession(newSession('复习到期的题', due.slice(0, 50).map((item) => ({ why: 'review' as const, item })), false));

  if (session) return <Runner s={session} setS={setSession} streakNow={st} goal={goal} todayN={todayN} />;

  const cur = path.stages[path.current];
  const boxes = INTERVALS.map((_, b) => reviews.filter((r) => r.box === b).length);
  const goTo = (r: Req) => {
    if (r.kind === 'acc') startFocus(r.label.replace('范围练习：', ''), r.keys);
    else if (r.kind === 'hands' || r.kind === 'coach' || r.kind === 'rate') onGo('play');
    else if (r.kind === 'manual') onGo('history');
    else if (r.kind === 'notes') onGo('opponents');
    else if (r.kind === 'read') onLearn(r.chapters.find((id) => !loadVisited().has(`guide:${id}`)) ?? r.chapters[0]);
    else onLearn('r-rank');
  };

  return (
    <div className="today">
      <div className="today-top">
        <section className="panel today-daily">
          <div className="today-head">
            <div>
              <h2>今日训练</h2>
              <p className="muted">{cur ? `当前阶段：${cur.stage.title}` : '学习路径已全部完成，每日训练会综合出题。'}</p>
            </div>
            <div className="streak" title={`连续 ${st} 天完成每日目标`}>
              <b>{st}</b><span>天连续</span>
            </div>
          </div>
          <div className="goal">
            <div className="goal-row">
              <span>今天 <b>{todayN}</b> / {goal} 题</span>
              {todayN >= goal && <span className="pos goal-done">✓ 今日目标完成</span>}
            </div>
            <div className="meter"><div className="meter-fill" style={{ width: `${Math.min(100, (todayN / goal) * 100)}%` }} /></div>
          </div>
          <ul className="plan-mix">
            {mix.review > 0 && <li><b>{mix.review}</b> 道复习（到期的错题{mine > 0 ? `，其中 ${mine} 道来自你自己的手牌` : ''}）</li>}
            {mix.leak > 0 && <li><b>{mix.leak}</b> 道你的漏洞：{SPOT_BY_ID.get(leak!)?.title}</li>}
            {mix.focus > 0 && <li><b>{mix.focus}</b> 道当前阶段：{[...new Set(focusKeys(path))].map((k) => KEY_NAMES[k]).join('、')}</li>}
            {mix.mix > 0 && <li><b>{mix.mix}</b> 道综合（已学过的内容）</li>}
          </ul>
          <div className="today-actions">
            <button className="primary big" onClick={startDaily}>{todayN >= goal ? `再练一组（${plan.length} 题）` : `开始今日训练（${plan.length} 题）`}</button>
            <div className="seg-group" role="radiogroup" aria-label="每日目标">
              {[10, 20, 30, 50].map((g) => (
                <button key={g} role="radio" aria-checked={goal === g} className={goal === g ? 'active' : ''} onClick={() => { setGoal(g); saveGoal(g); }}>{g} 题</button>
              ))}
            </div>
          </div>
          <p className="muted today-note">所有练习（范围练习、翻后训练）答的题都算进今天的数量。</p>
        </section>

        <section className="panel today-review">
          <h3>复习卡</h3>
          <div className="review-big">
            <div><b>{due.length}</b><span>今天到期</span></div>
            <div><b>{reviews.length}</b><span>总共</span></div>
          </div>
          <div className="boxes" aria-label="各阶段复习卡数量">
            {boxes.map((n, b) => (
              <div key={b} className="box">
                <div className="box-bar"><div className="box-fill" style={{ height: `${reviews.length ? Math.max(n ? 8 : 0, (n / Math.max(...boxes, 1)) * 100) : 0}%` }} /></div>
                <b>{n}</b>
                <span>{INTERVALS[b]} 天</span>
              </div>
            ))}
          </div>
          <p className="muted review-note">
            答错的题，以及教练在你自己手牌里（模拟牌桌和实战录入）标了「有问题」的决定，都会进复习卡，第二天再出。答对一次就隔得更久：1 → 3 → 7 → 14 → 30 天，最后一次答对就算学会了；中间答错会回到 1 天。
          </p>
          {due.length > 0 && <button onClick={startReview}>只复习到期的 {Math.min(due.length, 50)} 题</button>}
        </section>
      </div>

      <Heatmap days={days} goal={goal} today={today} />

      <section className="panel path">
        <h3>学习路径</h3>
        <ol className="stages">
          {path.stages.map((s, i) => {
            const state = s.done ? 'done' : i === path.current ? 'current' : 'todo';
            const tag = s.done ? '已完成' : i === path.current ? '进行中' : s.stage.optional ? '可选' : '未开始';
            return (
              <li key={s.stage.id} className={`stage ${state}`}>
                <div className="stage-num" aria-hidden="true">{s.done ? '✓' : i + 1}</div>
                <div className="stage-body">
                  <div className="stage-head">
                    <b>{s.stage.title}</b>
                    <span className={`stage-tag ${state}`}>{tag}</span>
                  </div>
                  <p className="muted stage-why">{s.stage.why}</p>
                  <ul className="reqs">
                    {s.reqs.map((r) => (
                      <li key={r.req.label} className={r.done ? 'done' : ''}>
                        <div className="req-main">
                          <span className="req-label">{r.done ? '✓ ' : ''}{r.req.label}</span>
                          <span className="req-text muted">{r.text}</span>
                        </div>
                        <div className="meter sm"><div className="meter-fill" style={{ width: `${r.frac * 100}%` }} /></div>
                        {!r.done && <button className="link" onClick={() => goTo(r.req)}>{r.req.kind === 'acc' ? '去练' : r.req.kind === 'visit' || r.req.kind === 'read' ? '去读' : r.req.kind === 'manual' ? '去录入' : r.req.kind === 'notes' ? '去记' : '去打'}</button>}
                      </li>
                    ))}
                  </ul>
                </div>
              </li>
            );
          })}
        </ol>
        <p className="muted path-note">「最近 N 题」只看最新的答题记录，所以早期答错的题不会一直拖后腿。阶段不会锁住，可以跳着练；每日训练会优先出当前阶段的题。</p>
      </section>
    </div>
  );
}

// ---------------- Heatmap ----------------

function Heatmap({ days, goal, today }: { days: Map<string, { n: number; ok: number }>; goal: number; today: string }) {
  const WEEKS = 16;
  // Columns are weeks (Monday first), the last column is the current week.
  const dow = (new Date().getDay() + 6) % 7;
  const start = addDays(today, -dow - (WEEKS - 1) * 7);
  const cells = Array.from({ length: WEEKS * 7 }, (_, i) => addDays(start, i));
  const active = cells.filter((d) => (days.get(d)?.n ?? 0) > 0 && d <= today).length;
  const total = cells.reduce((s, d) => s + (days.get(d)?.n ?? 0), 0);
  const level = (n: number) => (n === 0 ? 0 : n < goal / 2 ? 1 : n < goal ? 2 : 3);
  let all = 0, allOk = 0, week = 0, best = 0, run = 0;
  for (const v of days.values()) { all += v.n; allOk += v.ok; }
  for (let i = 0; i < 7; i++) week += days.get(addDays(today, -i))?.n ?? 0;
  const sorted = [...days.keys()].sort();
  if (sorted.length) {
    for (let d = sorted[0]; d <= today; d = addDays(d, 1)) {
      run = (days.get(d)?.n ?? 0) >= goal ? run + 1 : 0;
      best = Math.max(best, run);
    }
  }
  return (
    <section className="panel heat">
      <div className="heat-head">
        <h3>最近 {WEEKS} 周</h3>
        <span className="muted">练习了 {active} 天 · {total} 题</span>
      </div>
      <div className="heat-body">
      <div className="heat-grid" role="img" aria-label={`最近 ${WEEKS} 周练习了 ${active} 天`}>
        {cells.map((d) => {
          const v = days.get(d);
          const future = d > today;
          return (
            <div key={d} className={`heat-cell l${future ? 'x' : level(v?.n ?? 0)}${d === today ? ' today' : ''}`}
              title={future ? '' : `${d}：${v?.n ?? 0} 题${v?.n ? `，正确率 ${pct(v.ok / v.n)}` : ''}`} />
          );
        })}
      </div>
      <dl className="heat-stats">
        <div><dt>累计答题</dt><dd>{all}</dd></div>
        <div><dt>总体正确率</dt><dd>{all ? pct(allOk / all) : '–'}</dd></div>
        <div><dt>最近 7 天</dt><dd>{week} 题</dd></div>
        <div><dt>最长连续</dt><dd>{best} 天</dd></div>
      </dl>
      </div>
      <div className="heat-legend muted">
        <span>少</span>
        {[0, 1, 2, 3].map((l) => <div key={l} className={`heat-cell l${l}`} />)}
        <span>达到目标</span>
      </div>
    </section>
  );
}

// ---------------- Session runner ----------------

function Runner({ s, setS, streakNow, goal, todayN }: {
  s: Session; setS: (s: Session | null) => void; streakNow: number; goal: number; todayN: number;
}) {
  const finished = s.i >= s.slots.length;
  // Make sure the current slot has a concrete question (kept in the session so a reload shows the same one).
  useEffect(() => {
    // Reloaded after answering but before "next": move on rather than ask the same question twice.
    if (s.answered) setS({ ...s, i: s.i + 1, current: null, answered: false });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!finished && !s.current && !s.answered) setS({ ...s, current: ask(s.slots[s.i]) });
  }, [s, finished, setS]);

  const onRange = useCallback((v: Parameters<typeof recordRange>[1]) => {
    if (!s.current || s.current.kind !== 'range') return;
    const added = recordRange(s.current.q, v, s.current.reviewId);
    setS({ ...s, ok: s.ok + (v !== 'wrong' ? 1 : 0), added: s.added + (added ? 1 : 0), answered: true, current: s.current });
  }, [s, setS]);
  const onPost = useCallback((ok: boolean) => {
    if (!s.current || s.current.kind !== 'post') return;
    const added = recordPost(s.current.q, ok, s.current.reviewId);
    setS({ ...s, ok: s.ok + (ok ? 1 : 0), added: s.added + (added ? 1 : 0), answered: true, current: s.current });
  }, [s, setS]);
  const onMine = useCallback((c: Choice) => {
    if (!s.current || s.current.kind !== 'mine') return;
    const r = recordMine(s.current.spot, c, s.current.reviewId);
    setS({ ...s, ok: s.ok + (r.ok ? 1 : 0), added: s.added + (r.added ? 1 : 0), answered: true, current: s.current, picked: c });
  }, [s, setS]);
  const next = useCallback(() => setS({ ...s, i: s.i + 1, current: null, answered: false, picked: undefined }), [s, setS]);

  const n = s.slots.length;
  const bar = (
    <div className="session-bar">
      <div className="session-title">
        <b>{s.title}</b>
        <span className="muted">{Math.min(s.i + 1, n)} / {n}</span>
      </div>
      <div className="meter"><div className="meter-fill" style={{ width: `${((s.i + (s.answered ? 1 : 0)) / n) * 100}%` }} /></div>
      {!finished && <button onClick={() => setS({ ...s, paused: true })}>暂停</button>}
    </div>
  );

  if (s.paused) {
    return (
      <div className="today">
        {bar}
        <section className="panel session-paused">
          <p>已暂停，进度会保存（{s.daily ? '今天之内' : '随时'}都可以继续）。</p>
          <div className="today-actions">
            <button className="primary big" onClick={() => setS({ ...s, paused: false })}>继续</button>
            <button onClick={() => setS(null)}>放弃这一组</button>
          </div>
        </section>
      </div>
    );
  }

  if (finished) {
    const acc = n ? s.ok / n : 0;
    return (
      <div className="today">
        {bar}
        <section className="panel session-done">
          <h2>{s.title} 完成</h2>
          <div className="done-stats">
            <div><b className={acc >= 0.85 ? 'pos' : acc < 0.6 ? 'neg' : ''}>{pct(acc)}</b><span>正确率（{s.ok}/{n}）</span></div>
            <div><b>{s.added}</b><span>道新题加入复习</span></div>
            <div><b>{todayN >= goal ? Math.max(streakNow, 1) : streakNow}</b><span>天连续{todayN >= goal ? '' : `（今天还差 ${goal - todayN} 题）`}</span></div>
          </div>
          <p className="muted">{acc >= 0.85 ? '很稳。明天的复习卡会比今天少。' : acc >= 0.6 ? '有几道没把握，错题已经放进复习卡，明天会再出。' : '错得比较多，建议先去对应的练习页把这类题集中练一会儿。'}</p>
          <div className="today-actions">
            <button className="primary big" onClick={() => setS(null)}>回到今日</button>
          </div>
        </section>
      </div>
    );
  }

  const cur = s.current;
  const slot = s.slots[s.i];
  const tag = <span className={`why-chip why-${slot.why}`}>{slot.why === 'review' && slot.item.kind === 'mine' ? '复习 · 你的牌' : WHY[slot.why]}</span>;
  const last = s.i === n - 1;
  return (
    <div className="today">
      {bar}
      <div className="session-card">
        {cur?.kind === 'range' && (
          <RangeQuestionCard key={`${s.i}`} q={cur.q} tag={tag} onAnswer={onRange} onNext={next} nextLabel={last ? '完成' : '下一题'} />
        )}
        {cur?.kind === 'mine' && (
          <SpotCard key={`${s.i}`} s={cur.spot} picked={(s.picked as Choice | undefined) ?? null} onAnswer={onMine} onNext={next}
            tag={<>{tag} </>} nextLabel={last ? '完成' : '下一题'} />
        )}
        {cur?.kind === 'post' && (
          <PostflopQuestionCard key={`${s.i}`} q={cur.q} tag={tag} onAnswer={onPost} onNext={next} nextLabel={last ? '完成' : '下一题'} />
        )}
      </div>
    </div>
  );
}
