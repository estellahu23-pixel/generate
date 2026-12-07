import { ReactNode, useCallback, useEffect, useState } from 'react';
import { SeatTable } from './SeatTable';
import { Card } from '../engine/cards';
import { Answer, grade, Question, situation, Verdict } from '../gto/drill';
import { whyLines } from '../gto/explain';
import { freqOf, SPOT_BY_ID } from '../gto/ranges';
import { PQuestion, PTYPES } from '../postflop/drills';
import { CLASSES, HClass } from '../postflop/board';
import type { Step } from '../postflop/readrange';
import { CardView } from './common';
import { describeFreq, FreqBar } from './Ranges';

/*
 * The two question cards, shared by the range drill, the postflop drill and the daily session.
 * Each card owns its answered state; give it a new `key` for every question.
 */

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Enter / Space / N go to the next question once answered; `keys` maps other keys to answers. */
function useKeys(answered: boolean, onAnswerKey: (k: string) => void, onNext: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, select, textarea')) return;
      const k = e.key.toLowerCase();
      if (!answered) onAnswerKey(k);
      else if (k === 'enter' || k === ' ' || k === 'n') {
        if (t.tagName === 'BUTTON' && k !== 'n') return; // the focused button handles it
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answered, onAnswerKey, onNext]);
}

function NextRow({ onNext, label, extra }: { onNext: () => void; label?: string; extra?: ReactNode }) {
  return (
    <div className="drill-next">
      <button className="primary" onClick={onNext} ref={(el) => el?.focus({ preventScroll: true })}>{label ?? '下一题'} <kbd>Enter</kbd></button>
      {extra}
    </div>
  );
}

// ---------------- Range question ----------------

const VERDICT_TEXT: Record<Verdict, string> = { correct: '正确', mixed: '可以，但不是主要打法', wrong: '不对' };

export function RangeQuestionCard({ q, onAnswer, onNext, nextLabel, extra, tag, learn }: {
  learn?: ReactNode;
  q: Question;
  onAnswer: (v: Verdict, a: Answer) => void;
  onNext: () => void;
  nextLabel?: string;
  extra?: ReactNode;
  tag?: ReactNode;
}) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const spot = SPOT_BY_ID.get(q.spotId)!;
  const f = freqOf(spot, q.hand);
  const verdict = answer ? grade(spot, q.hand, answer) : null;

  const submit = useCallback((a: Answer) => {
    if (answer) return;
    setAnswer(a);
    onAnswer(grade(spot, q.hand, a), a);
  }, [answer, spot, q.hand, onAnswer]);

  const onKey = useCallback((k: string) => {
    if (k === 'f') submit('fold');
    else if (k === 'c' && spot.call.size > 0) submit('call');
    else if (k === 'c' && spot.kind === 'callpush') submit('raise');
    else if (k === 'r') submit('raise');
  }, [submit, spot]);
  useKeys(!!answer, onKey, onNext);

  const btnClass = (a: Answer, base: string) => {
    if (!answer) return base;
    const v = grade(spot, q.hand, a);
    return `${base} ${a === answer ? 'picked' : ''} ${f[a] > 0 ? (v === 'correct' ? 'is-best' : v === 'mixed' ? 'is-mixed' : '') : ''}`;
  };

  return (
    <section className="panel drill-card">
      <div className="drill-meta">
        <span className="drill-tag">{tag}{spot.title}</span>
        <span className="muted">{spot.kind === 'rfi9' ? '9 人桌 · 100BB' : spot.kind === 'iso' ? '线下现金局 · 100BB' : spot.kind === 'bvb' ? '盲注对抗 · 100BB' : spot.stack ? `短筹码 · ${spot.stack}BB${spot.ante ? ' · 有前注' : ''}` : '6 人桌 · 100BB'}{learn && <> · {learn}</>}</span>
      </div>
      <p className="drill-situation">{situation(spot)}</p>
      <div className="drill-hand">
        <div className="drill-cards">{q.cards.map((c) => <CardView key={c} card={c} />)}</div>
        <div className="drill-hand-label">{q.hand}</div>
      </div>

      <div className="buttons drill-buttons">
        <button className={btnClass('fold', 'fold')} onClick={() => submit('fold')} disabled={!!answer}>Fold <kbd>F</kbd></button>
        {spot.call.size > 0 && (
          <button className={btnClass('call', 'call')} onClick={() => submit('call')} disabled={!!answer}>{spot.callLabel} <kbd>C</kbd></button>
        )}
        <button className={btnClass('raise', 'raise')} onClick={() => submit('raise')} disabled={!!answer}>{spot.raiseLabel} <kbd>{spot.kind === 'callpush' ? 'C' : 'R'}</kbd></button>
      </div>

      {answer && verdict && (
        <div className={`drill-result ${verdict}`} role="status">
          <div className="drill-verdict">
            <span className="verdict-mark" aria-hidden="true">{verdict === 'wrong' ? '×' : '✓'}</span>
            {VERDICT_TEXT[verdict]}
          </div>
          <FreqBar f={f} className="lg" />
          <div className="drill-freqs">{describeFreq(spot, f)}</div>
          <p className="drill-explain">{explainRange(verdict, answer, f, spot.raiseLabel, spot.callLabel)}</p>
          <WhyList lines={whyLines(spot, q.hand)} />
          <NextRow onNext={onNext} label={nextLabel} extra={extra} />
        </div>
      )}
    </section>
  );
}

export function WhyList({ lines }: { lines: string[] }) {
  return (
    <div className="why">
      <div className="why-title">为什么</div>
      <ul>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </div>
  );
}

function explainRange(v: Verdict, a: Answer, f: { raise: number; call: number; fold: number }, raiseLabel: string, callLabel: string): string {
  const name = (x: Answer) => (x === 'raise' ? raiseLabel : x === 'call' ? callLabel : 'Fold');
  const best = (['raise', 'call', 'fold'] as Answer[]).reduce((m, x) => (f[x] > f[m] ? x : m), 'raise');
  if (v === 'correct') {
    return f[a] >= 0.999 ? `这手牌在这个场景总是 ${name(a)}。` : `这是混合手牌，${name(a)} 占 ${pct(f[a])}，你的选择是主要打法。`;
  }
  if (v === 'mixed') return `${name(a)} 只占 ${pct(f[a])}，偶尔这样打没问题，但主要打法是 ${name(best)}（${pct(f[best])}）。不计入错题。`;
  return f[a] > 0
    ? `${name(a)} 只占 ${pct(f[a])}，太少了，应该 ${name(best)}（${pct(f[best])}）。已加入复习。`
    : `范围表里这手牌从不 ${name(a)}，应该 ${name(best)}（${pct(f[best])}）。已加入复习。`;
}

// ---------------- Postflop question ----------------

export function CardRow({ label, cards, best }: { label: string; cards: Card[]; best?: Card[] }) {
  return (
    <div className="pf-row">
      <span className="pf-label">{label}</span>
      <div className="pf-cards">
        {cards.map((c) => <CardView key={c} card={c} highlight={!!best && best.includes(c)} dim={!!best && !best.includes(c)} />)}
      </div>
    </div>
  );
}

export function PostflopQuestionCard({ q, onAnswer, onNext, nextLabel, extra, tag, learn }: {
  q: PQuestion;
  onAnswer: (ok: boolean, picked: number) => void;
  onNext: () => void;
  nextLabel?: string;
  extra?: ReactNode;
  learn?: ReactNode;
  tag?: ReactNode;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const submit = useCallback((i: number) => {
    if (picked !== null) return;
    setPicked(i);
    onAnswer(i === q.answer || !!q.accept?.includes(i), i);
  }, [picked, q.answer, q.accept, onAnswer]);
  const onKey = useCallback((k: string) => {
    const n = Number(k);
    if (n >= 1 && n <= q.options.length) submit(n - 1);
  }, [submit, q.options.length]);
  useKeys(picked !== null, onKey, onNext);

  const ok = picked !== null && (picked === q.answer || !!q.accept?.includes(picked));
  const close = ok && picked !== q.answer;
  const meta = PTYPES.find((t) => t.type === q.type)!;
  const sd = q.shown;

  return (
    <section className="panel drill-card">
      <div className="drill-meta">
        <span className="drill-tag">{tag}{meta.group} · {meta.name}</span>
        <span className="muted">{meta.desc}{learn && <> · {learn}</>}</span>
      </div>
      <p className="drill-situation">{q.prompt}</p>

      {q.seats && <SeatTable n={q.seats.n} names={q.seats.names} you={q.seats.you} active={q.seats.active} />}
      {(q.hero || q.board) && (
        <div className="pf-table">
          {q.hero && <CardRow label="你" cards={q.hero} best={picked !== null ? sd?.[0].best : undefined} />}
          {q.villain && <CardRow label="对手" cards={q.villain} best={picked !== null ? sd?.[1].best : undefined} />}
          {q.board && <CardRow label="公共牌" cards={q.board} />}
        </div>
      )}
      {q.pot !== undefined && (
        <div className="pf-money">
          <div><span>底池</span><b>{q.pot}BB</b></div>
          {q.bet !== undefined && <div><span>{q.type === 'bluff' ? '你下注' : '对手下注'}</span><b>{q.bet}BB</b></div>}
        </div>
      )}

      <div className={`pf-options n${q.options.length}`}>
        {q.options.map((o, i) => (
          <button key={o} disabled={picked !== null}
            className={['pf-option', picked === i && 'picked', picked !== null && i === q.answer && 'is-best', picked !== null && i !== q.answer && q.accept?.includes(i) && 'is-mixed'].filter(Boolean).join(' ')}
            onClick={() => submit(i)}>
            <kbd>{i + 1}</kbd>{o}
          </button>
        ))}
      </div>

      {picked !== null && (
        <div className={`drill-result ${ok ? 'correct' : 'wrong'}`} role="status">
          <div className="drill-verdict">
            <span className="verdict-mark" aria-hidden="true">{ok ? '✓' : '×'}</span>
            {close ? `可以，和最好的 ${q.options[q.answer]} 差不多` : ok ? '正确' : `不对，答案是 ${q.options[q.answer]}`}
          </div>
          {q.formula && <div className="pf-formula">{q.formula}</div>}
          {q.steps && <RangeSteps steps={q.steps} />}
          <p className="drill-explain">{q.explain}{ok ? '' : ' 已加入复习。'}</p>
          {sd && (
            <div className="pf-shown">
              {sd.map((s) => (
                <div key={s.who}>
                  <span className="pf-label">{s.who}</span>
                  <div className="pf-best"><b>{s.name}</b><span className="pf-outs-cards">{s.best.map((c) => <CardView key={c} card={c} small />)}</span></div>
                </div>
              ))}
            </div>
          )}
          {q.outs && (
            <div className="pf-outs">
              <span className="pf-label">Outs {q.outs.length}</span>
              <div className="pf-outs-cards">{q.outs.map((o) => <CardView key={o.card} card={o.card} small />)}</div>
              {!!q.ties?.length && (
                <>
                  <span className="pf-label">平分 {q.ties.length}</span>
                  <div className="pf-outs-cards">{q.ties.map((c) => <CardView key={c} card={c} small dim />)}</div>
                </>
              )}
            </div>
          )}
          <NextRow onNext={onNext} label={nextLabel} extra={extra} />
        </div>
      )}
    </section>
  );
}

// ---------------- Range story (读范围) ----------------

export const CLASS_SHORT: Record<HClass, string> = { strong: '强牌', top: '顶对/超对', mid: '中低对子', draw: '强听牌', weakdraw: '弱听牌/高张', air: '空气' };

/** One stacked bar of the six hand classes. */
export function ClassBar({ dist, className }: { dist: Record<HClass, number>; className?: string }) {
  return (
    <div className={`class-bar ${className ?? ''}`} role="img" aria-label={CLASSES.filter((k) => dist[k] >= 0.005).map((k) => `${CLASS_SHORT[k]} ${Math.round(dist[k] * 100)}%`).join('，')}>
      {CLASSES.map((k) => dist[k] > 0.004 && (
        <span key={k} className={`rc-${k}`} style={{ flexGrow: dist[k] }}>{dist[k] >= 0.12 ? `${Math.round(dist[k] * 100)}%` : ''}</span>
      ))}
    </div>
  );
}

export function ClassLegend() {
  return (
    <div className="class-legend">
      {CLASSES.map((k) => <span key={k}><i className={`rc-${k}`} />{CLASS_SHORT[k]}</span>)}
    </div>
  );
}

/** How a range narrowed, one bar per action. */
export function RangeSteps({ steps }: { steps: Step[] }) {
  return (
    <div className="range-steps">
      <div className="range-steps-title">他的范围一步步变窄</div>
      {steps.map((st, i) => (
        <div key={i} className="range-step">
          <div className="range-step-head"><span>{st.label}</span><span className="muted">{st.combos} 个组合</span></div>
          <ClassBar dist={st.dist} />
        </div>
      ))}
      <ClassLegend />
    </div>
  );
}
