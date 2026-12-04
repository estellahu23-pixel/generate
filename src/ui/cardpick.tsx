import { Card, makeCard, RANKS, rankOf, SUIT_SYMBOLS, suitOf } from '../engine/cards';

const rankText = (r: number) => (RANKS[r] === 'T' ? '10' : RANKS[r]);

/** An empty or filled card position. Click once to select, click a selected filled slot to clear it. */
export function CardSlot({ card, active, onClick, label, size }: { card: Card | null; active: boolean; onClick: () => void; label: string; size?: 'sm' }) {
  const cls = `slot ${size ?? ''} ${active ? 'active' : ''} ${card === null ? 'empty' : `filled suit-${suitOf(card)}`}`;
  return (
    <button
      type="button"
      className={cls}
      onClick={onClick}
      aria-label={card === null ? `${label}：空` : `${label}：${RANKS[rankOf(card)]}${SUIT_SYMBOLS[suitOf(card)]}，再点一次清除`}
      aria-pressed={active}
    >
      {card === null ? <span className="slot-hint">{label}</span> : (
        <>
          <span className="rank">{rankText(rankOf(card))}</span>
          <span className="suit">{SUIT_SYMBOLS[suitOf(card)]}</span>
        </>
      )}
    </button>
  );
}

/** 4 x 13 deck. Cards in `used` are disabled. */
export function CardPicker({ used, onPick, disabled }: { used: Set<Card>; onPick: (c: Card) => void; disabled?: boolean }) {
  return (
    <div className="card-picker" role="grid" aria-label="选牌">
      {[0, 1, 2, 3].map((s) => (
        <div key={s} className="cp-row" role="row">
          {Array.from({ length: 13 }, (_, k) => {
            const card = makeCard(12 - k, s);
            return (
              <button
                key={card}
                type="button"
                role="gridcell"
                className={`cp-card suit-${s}`}
                disabled={used.has(card) || disabled}
                onClick={() => onPick(card)}
                aria-label={`${RANKS[12 - k]}${SUIT_SYMBOLS[s]}`}
              >
                <span className="rank">{rankText(12 - k)}</span>
                <span className="suit">{SUIT_SYMBOLS[s]}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
