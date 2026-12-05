import { BOT_PROFILES, BotStyle } from '../ai/bot';
import { BlindRound, BlindStats, BOT_STYLES, gradeGuess } from '../opponents/blind';
import { af, Hud, MIN_HANDS, rate } from '../opponents/hud';
import { OPP_BY_TAG } from '../opponents/types';

/*
 * 盲猜对手: the HUD of each hidden opponent, a guess per seat, and the reveal.
 */

const typeOf = (st: BotStyle) => OPP_BY_TAG.get(BOT_PROFILES[st].label)!;
const MARK = { right: '✓', close: '≈', wrong: '✗', none: '–' } as const;
const pctText = (x: number | null) => (x === null ? '–' : `${x}%`);

export default function BlindPanel({ round, hud, names, positions, canStartNew, stats, onGuess, onReveal, onNew }: {
  round: BlindRound;
  hud: Hud;
  names: string[];
  positions: string[];
  canStartNew: boolean;
  stats: BlindStats;
  onGuess: (seat: number, v: BotStyle | '') => void;
  onReveal: () => void;
  onNew: () => void;
}) {
  const hands = hud[1]?.hands ?? 0;
  const guessed = [1, 2, 3, 4, 5].filter((s) => round.guesses[s]).length;
  const results = round.styles.map((st, k) => gradeGuess(round.guesses[k + 1], st));
  const reveal = () => {
    if (hands < MIN_HANDS && !confirm(`才打了 ${hands} 手，数据还不太准（建议至少 ${MIN_HANDS} 手）。现在就揭晓吗？`)) return;
    onReveal();
  };

  return (
    <div className="panel blind-panel">
      <h3>盲猜对手</h3>
      {!round.revealed && (
        <p className="blind-intro">
          5 个对手的类型已随机隐藏，可能有重复。看座位下的 VPIP/PFR 和他们怎么下注，给每个人选一个类型。打满 {MIN_HANDS} 手再揭晓更准。
        </p>
      )}
      <ul className="blind-list">
        {[1, 2, 3, 4, 5].map((seat) => {
          const s = hud[seat];
          const st = round.styles[seat - 1];
          const r = results[seat - 1];
          const t = typeOf(st);
          return (
            <li key={seat} className={round.revealed ? `is-${r}` : ''}>
              <div className="blind-who">
                <b>{names[seat]}</b> <span className="pos">{positions[seat]}</span>
                {round.revealed && <span className={`blind-mark ${r}`} aria-label={r}>{MARK[r]}</span>}
              </div>
              <div className="blind-stats">
                <span>VPIP <b>{pctText(s ? rate(s.vpip, s.hands) : null)}</b></span>
                <span>PFR <b>{pctText(s ? rate(s.pfr, s.hands) : null)}</b></span>
                <span title="面对一次加注时再加注的比例">3Bet <b>{pctText(s ? rate(s.tb, s.tbOpp) : null)}</b></span>
                <span title="翻后（下注 + 加注）÷ 跟注，越大越凶">AF <b>{s ? fmtAf(af(s)) : '–'}</b></span>
              </div>
              {round.revealed ? (
                <div className="blind-answer">
                  其实是 <b>{t.name}</b>
                  {round.guesses[seat] ? <>，你猜 {typeOf(round.guesses[seat] as BotStyle).name}</> : '，你没猜'}
                  {r === 'close' && <span className="muted">（都是松被动，打法一样，算大致对）</span>}
                  <div className="muted">典型数据 VPIP {t.vpip[0]}–{t.vpip[1]}%、PFR {t.pfr[0]}–{t.pfr[1]}%。{t.vs}</div>
                </div>
              ) : (
                <label className="blind-guess">
                  <span className="sr-only">{names[seat]} 是哪类</span>
                  <select value={round.guesses[seat] ?? ''} onChange={(e) => onGuess(seat, e.target.value as BotStyle | '')}>
                    <option value="">还没想好</option>
                    {BOT_STYLES.map((b) => <option key={b} value={b}>{typeOf(b).name}</option>)}
                  </select>
                </label>
              )}
            </li>
          );
        })}
      </ul>

      <div className="blind-foot">
        {round.revealed ? (
          <>
            <div className="blind-score">
              猜对 <b>{results.filter((r) => r === 'right').length}</b> · 大致对 <b>{results.filter((r) => r === 'close').length}</b> · 猜错 <b>{results.filter((r) => r === 'wrong').length}</b>
            </div>
            <button className="primary" onClick={onNew} disabled={!canStartNew}>开始新一轮</button>
            {!canStartNew && <div className="muted">这手打完后可以开始新一轮。</div>}
          </>
        ) : (
          <>
            <div className="blind-progress">
              <span>这一轮已打 <b>{hands}</b> 手{hands < MIN_HANDS ? `，建议至少 ${MIN_HANDS} 手` : ''}</span>
              <div className="speed-track"><div className="speed-fill" style={{ transform: `scaleX(${Math.min(1, hands / MIN_HANDS)})` }} /></div>
            </div>
            <button className="primary" onClick={reveal} disabled={!guessed}>揭晓（已猜 {guessed}/5）</button>
          </>
        )}
        {stats.rounds > 0 && (
          <div className="blind-total muted">
            累计 {stats.rounds} 轮：猜了 {stats.seats} 个人，猜对 {stats.right}，大致对 {stats.close}（{stats.seats ? Math.round(((stats.right + stats.close) / stats.seats) * 100) : 0}%）
          </div>
        )}
        <div className="hint-foot">读法：VPIP 看松紧，PFR 和 VPIP 差得越多越被动；AF 1.5 以上偏凶，1 以下爱跟注。详见「规则与术语 → 翻后基础 → 认识对手类型」。</div>
      </div>
    </div>
  );
}

const fmtAf = (x: number | null) => (x === null ? '–' : x === Infinity ? '∞' : String(x));
