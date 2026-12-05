import type { ReactNode } from 'react';
import { Card, RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../engine/cards';
import { ACTION_NAMES, LoggedAction } from '../engine/game';

export const fmtBB = (chips: number, bb: number) => {
  const v = Math.round((chips / bb) * 10) / 10;
  return `${v}BB`;
};

export const fmtSigned = (chips: number, bb: number) => (chips > 0 ? '+' : '') + fmtBB(chips, bb);

export function describeAction(a: LoggedAction, bb: number): string {
  const base = ACTION_NAMES[a.type];
  let s = base;
  if (a.type === 'bet') s += ` ${fmtBB(a.to!, bb)}`;
  else if (a.type === 'raise') s = `Raise to ${fmtBB(a.to!, bb)}`;
  else if (a.type === 'call' || a.type === 'post') s += ` ${fmtBB(a.amount, bb)}`;
  if (a.allIn) s += ' (All-in)';
  return s;
}

export function CardView({ card, hidden, small, dim, highlight }: { card?: Card; hidden?: boolean; small?: boolean; dim?: boolean; highlight?: boolean }) {
  const cls = ['card', small && 'small', dim && 'dim', highlight && 'hl'].filter(Boolean).join(' ');
  if (hidden) return <div className={cls + ' back'} />;
  if (card === undefined) return <div className={cls + ' empty'} />;
  const s = suitOf(card);
  return (
    <div className={`${cls} suit-${s}`}>
      <span className="rank">{RANKS[rankOf(card)] === 'T' ? '10' : RANKS[rankOf(card)]}</span>
      <span className="suit">{SUIT_SYMBOLS[s]}</span>
    </div>
  );
}

export interface SeatView {
  name: string;
  tag?: string;
  /** HUD line under the stack, e.g. 「24/18 · 40 手」. */
  hud?: string;
  stack: string;
  cards: Card[];
  faceUp: boolean;
  folded: boolean;
  bet?: string;
  position: string;
  isButton: boolean;
  acting: boolean;
  winner: boolean;
  actionText?: string;
  handName?: string;
  bestCards?: Card[];
  isHero?: boolean;
}

// Clockwise from the bottom (hero) seat.
const SEAT_POS = [
  [50, 86], [10, 66], [12, 20], [50, 5], [88, 20], [90, 66],
];

/** Seat coordinates (percent) for n seats, hero at the bottom, then clockwise like the 6-max layout. */
function seatPositions(n: number, heroIndex: number): number[][] {
  const base = n === 6
    ? SEAT_POS
    : Array.from({ length: n }, (_, k) => {
        const t = Math.PI / 2 + (k * 2 * Math.PI) / n;
        return [50 + 40 * Math.cos(t), 45.5 + 40.5 * Math.sin(t)];
      });
  return Array.from({ length: n }, (_, i) => base[(i - heroIndex + n) % n]);
}

export function TableView({ seats, board, potText, center, heroIndex = 0 }: { seats: SeatView[]; board: Card[]; potText: string; center?: ReactNode; heroIndex?: number }) {
  const pos = seatPositions(seats.length, heroIndex);
  const best = new Set(seats.flatMap((s) => (s.winner && s.bestCards ? s.bestCards : [])));
  return (
    <div className="felt-wrap">
      <div className="felt">
        <div className="board">
          {Array.from({ length: 5 }, (_, i) => (
            <CardView key={i} card={board[i]} highlight={board[i] !== undefined && best.has(board[i])} />
          ))}
        </div>
        <div className="pot">{potText}</div>
        {center && <div className="center-msg">{center}</div>}
      </div>
      {seats.map((s, i) => {
        const [x, y] = pos[i];
        const bx = x + (50 - x) * 0.42, by = y + (47 - y) * 0.45;
        return (
          <div key={i}>
            <div className={`seat ${s.acting ? 'acting' : ''} ${s.folded ? 'folded' : ''} ${s.winner ? 'winner' : ''} ${s.isHero ? 'hero' : ''}`} style={{ left: `${x}%`, top: `${y}%` }}>
              <div className="seat-cards">
                {s.cards.length
                  ? s.cards.map((c, k) => <CardView key={k} card={c} hidden={!s.faceUp} small={!s.isHero} highlight={s.winner && best.has(c)} />)
                  : !s.folded && [0, 1].map((k) => <CardView key={k} hidden small={!s.isHero} />)}
              </div>
              <div className="seat-info">
                <div className="seat-name">
                  <span className="pos">{s.position}</span> {s.name}
                  {s.tag && <span className="tag">{s.tag}</span>}
                </div>
                <div className="seat-stack">{s.stack}</div>
                {s.hud && <div className="seat-hud" title="VPIP/PFR · 在这张桌上记录的手数">{s.hud}</div>}
                {s.handName && <div className="seat-hand">{s.handName}</div>}
              </div>
              {s.actionText && <div className="bubble">{s.actionText}</div>}
            </div>
            {s.isButton && <div className="dealer" style={{ left: `${x + (x < 50 ? 7 : x > 50 ? -7 : 9)}%`, top: `${y + (y > 50 ? -9 : 9)}%` }}>D</div>}
            {s.bet && <div className="chip-bet" style={{ left: `${bx}%`, top: `${by}%` }}>{s.bet}</div>}
          </div>
        );
      })}
    </div>
  );
}
