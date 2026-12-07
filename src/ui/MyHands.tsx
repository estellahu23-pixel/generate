import { useCallback, useEffect, useMemo, useState } from 'react';
import { analyze, ctxFromRecord, Decision } from '../coach/coach';
import { Choice, collectSpots, isFixed, loadProgress, MySpot, saveProgress, SpotProgress } from '../coach/myhands';
import type { HandRecord } from '../storage';
import { logAnswer } from '../train/log';
import { usePostflop } from './Coach';
import { CardRow } from './questions';

/*
 * 错题重练: the coach's mistakes from your own hands, asked again at the moment you made them.
 */

const SN = { preflop: '翻前', flop: 'Flop', turn: 'Turn', river: 'River' } as const;
const bbs = (chips: number, bb: number) => `${+(chips / bb).toFixed(1)}BB`;

export default function MyHands({ hands, onOpenHand }: { hands: HandRecord[]; onOpenHand: (id: string) => void }) {
  const post = usePostflop(hands);
  const computing = post.done < hands.length;
  const spots = useMemo(
    () => collectSpots(hands, (h) => [...analyze(ctxFromRecord(h), false), ...(post.map.get(h.id) ?? [])].sort((a: Decision, b: Decision) => a.index - b.index)),
    [hands, post.map],
  );
  const [progress, setProgress] = useState<Record<string, SpotProgress>>(loadProgress);
  const [showFixed, setShowFixed] = useState(false);
  const todo = spots.filter((s) => !isFixed(progress[s.id]));
  const fixed = spots.length - todo.length;
  const pool = showFixed ? spots : todo;
  const [curId, setCurId] = useState<string | null>(null);
  const cur = pool.find((s) => s.id === curId) ?? pool[0] ?? null;
  const [picked, setPicked] = useState<Choice | null>(null);
  useEffect(() => { setPicked(null); }, [cur?.id]);

  const answer = useCallback((c: Choice) => {
    if (!cur || picked) return;
    setPicked(c);
    const ok = cur.correct.includes(c) || cur.accept.includes(c);
    logAnswer('mine', ok);
    setProgress((p) => {
      const o = p[cur.id] ?? { right: 0, wrong: 0, lastOk: false };
      const n = { ...p, [cur.id]: { right: o.right + (ok ? 1 : 0), wrong: o.wrong + (ok ? 0 : 1), lastOk: ok } };
      saveProgress(n);
      return n;
    });
  }, [cur, picked]);

  const next = useCallback(() => {
    if (!cur) return;
    // Move on to the next one in the list; one that was just fixed drops out by itself.
    const i = pool.findIndex((s) => s.id === cur.id);
    const after = pool.slice(i + 1).concat(pool.slice(0, i)).find((s) => showFixed || !isFixed(progress[s.id]));
    setCurId(after?.id ?? null);
    setPicked(null);
  }, [cur, pool, progress, showFixed]);

  useEffect(() => {
    if (!cur) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, select, textarea')) return;
      if (!picked) {
        const n = Number(e.key);
        if (n >= 1 && n <= cur.options.length) answer(cur.options[n - 1].key);
      } else if (e.key === 'Enter' || e.key === 'n') { e.preventDefault(); next(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cur, picked, answer, next]);

  const pre = spots.filter((s) => s.street === 'preflop').length;
  const head = (
    <section className="panel my-head">
      <div>
        <h3>用你自己的手牌出题</h3>
        <p className="muted">教练在你的手牌里标了「有问题」的决定，会停在当时那一步让你重新选。答对两次就算改掉了。</p>
      </div>
      <div className="my-progress">
        <div><b>{todo.length}</b><span>待重练</span></div>
        <div><b>{fixed}</b><span>已改掉</span></div>
        <div><b>{spots.length}</b><span>共发现（翻前 {pre} · 翻后 {spots.length - pre}）</span></div>
      </div>
      {computing && <div className="muted my-computing">正在分析翻后决定：{post.done} / {hands.length} 手…</div>}
      {fixed > 0 && (
        <label className="my-toggle"><input type="checkbox" checked={showFixed} onChange={(e) => setShowFixed(e.target.checked)} /> 已改掉的也出</label>
      )}
    </section>
  );

  if (!spots.length) {
    return (
      <div className="my-hands">
        {head}
        <section className="panel"><p>{hands.length ? '教练还没在你的手牌里找到明显的错误。多打几手、或者录入几手线下的牌再来看看。' : '还没有手牌记录。去「牌桌」打几手，或者点「+ 录入实战手牌」记下线下的牌。'}</p></section>
      </div>
    );
  }
  if (!cur) {
    return (
      <div className="my-hands">
        {head}
        <section className="panel"><p>全部改掉了。新打的手牌里如果再出现问题，会自动出现在这里。</p></section>
      </div>
    );
  }
  return (
    <div className="my-hands">
      {head}
      <SpotCard key={cur.id} s={cur} picked={picked} progress={progress[cur.id]} onAnswer={answer} onNext={next} onOpenHand={onOpenHand} />
    </div>
  );
}

function SpotCard({ s, picked, progress, onAnswer, onNext, onOpenHand }: {
  s: MySpot; picked: Choice | null; progress?: SpotProgress;
  onAnswer: (c: Choice) => void; onNext: () => void; onOpenHand: (id: string) => void;
}) {
  const h = s.hand;
  const ok = picked !== null && (s.correct.includes(picked) || s.accept.includes(picked));
  const label = (c: Choice) => s.options.find((o) => o.key === c)?.label ?? c;
  return (
    <section className="panel drill-card my-card">
      <div className="drill-meta">
        <span className="drill-tag">{h.source === 'manual' ? '实战' : '模拟牌桌'} · {SN[s.street]}</span>
        <span className="muted">{new Date(h.time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {h.players.length} 人桌 · 你在 {s.pos}{progress ? ` · 重练过 ${progress.right + progress.wrong} 次` : ''}</span>
      </div>
      <ul className="my-context">
        {s.context.length ? s.context.map((l) => <li key={l}>{l}</li>) : <li>翻前：你第一个行动</li>}
      </ul>
      <div className="pf-table">
        <CardRow label="你" cards={s.hole} />
        {s.board.length > 0 && <CardRow label="公共牌" cards={s.board} />}
      </div>
      <div className="pf-money">
        <div><span>底池</span><b>{bbs(s.pot, h.bb)}</b></div>
        {s.toCall > 0 && <div><span>要跟</span><b>{bbs(s.toCall, h.bb)}</b></div>}
      </div>
      <p className="drill-situation">轮到你了，这次你怎么打？</p>
      <div className={`pf-options n${s.options.length}`}>
        {s.options.map((o, i) => (
          <button key={o.key} disabled={picked !== null} onClick={() => onAnswer(o.key)}
            className={['pf-option', picked === o.key && 'picked', picked !== null && s.correct.includes(o.key) && 'is-best', picked !== null && s.accept.includes(o.key) && 'is-mixed'].filter(Boolean).join(' ')}>
            <kbd>{i + 1}</kbd>{o.label}
          </button>
        ))}
      </div>
      {picked !== null && (
        <div className={`drill-result ${ok ? 'correct' : 'wrong'}`} role="status">
          <div className="drill-verdict">
            <span className="verdict-mark" aria-hidden="true">{ok ? '✓' : '×'}</span>
            {ok ? (s.correct.includes(picked) ? '这次对了' : '可以，接近最好的打法') : `还是不对，应该 ${s.correct.map(label).join(' 或 ')}`}
          </div>
          <div className="pf-formula">当时你选了 {label(s.actual)}，教练标了「有问题」{s.street !== 'preflop' && s.d.equity !== undefined && s.d.need !== undefined ? `：胜率 ${Math.round(s.d.equity * 100)}%，需要 ${Math.round(s.d.need * 100)}%` : ''}。</div>
          <ul className="why-list">{s.explain.map((l) => <li key={l}>{l}</li>)}</ul>
          <div className="drill-next">
            <button className="primary" onClick={onNext} ref={(el) => el?.focus({ preventScroll: true })}>下一题 <kbd>Enter</kbd></button>
            <button className="link" onClick={() => onOpenHand(h.id)}>看这手牌的完整回放</button>
          </div>
        </div>
      )}
    </section>
  );
}
