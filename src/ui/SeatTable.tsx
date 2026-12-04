import { groupOf, SEATS, TableSize } from '../position/seats';

/**
 * A small top-down poker table: seats clockwise from the button (at the bottom), tinted by group.
 * `names: false` hides every seat name except the player's own seat marker, for "which seat is this" questions.
 */
export function SeatTable({ n, names = true, you, active, legend = true }: {
  n: TableSize; names?: boolean; you?: string; active?: string[]; legend?: boolean;
}) {
  const seats = SEATS[n];
  const W = 380, H = 230, cx = W / 2, cy = H / 2, r = n === 6 ? 23 : 21;
  const at = (i: number, kx: number, ky: number) => {
    // Increasing angle runs clockwise on screen; the button sits at the bottom.
    const t = ((90 + (i * 360) / seats.length) * Math.PI) / 180;
    return [cx + kx * Math.cos(t), cy + ky * Math.sin(t)];
  };
  const [dx, dy] = at(0, 112, 54);
  const label = names
    ? `${n} 人桌座位：从庄位顺时针是 ${seats.join('、')}${you ? `；你在 ${you}` : ''}`
    : `${n} 人桌座位图：D 是庄位按钮，你的座位在按钮${(() => { const k = seats.indexOf(you ?? ''); return k <= seats.length / 2 ? `左边第 ${k} 个` : `右边第 ${seats.length - k} 个`; })()}`;
  return (
    <figure className="pos-diagram">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <ellipse className="pos-felt" cx={cx} cy={cy} rx={128} ry={66} />
        <text className="pos-arrow" x={cx} y={cy - 4} textAnchor="middle">顺时针行动 ↻</text>
        <text className="pos-arrow sub" x={cx} y={cy + 14} textAnchor="middle">按钮每手往左移一位</text>
        <g className="pos-dealer"><circle cx={dx} cy={dy} r={10} /><text x={dx} y={dy + 4} textAnchor="middle">D</text></g>
        {seats.map((x, i) => {
          const [sx, sy] = at(i, 160, 90);
          const isYou = x === you;
          const out = active && !active.includes(x);
          const cls = ['pos-seat', names ? `g-${groupOf(n, x)}` : 'g-plain', isYou && 'you', out && 'out'].filter(Boolean).join(' ');
          return (
            <g key={x} className={cls}>
              <circle cx={sx} cy={sy} r={r} />
              <text x={sx} y={sy + 4} textAnchor="middle">{names ? x : isYou ? '你' : ''}</text>
              {names && isYou && <text className="pos-you" x={sx} y={sy + r + 13} textAnchor="middle">你</text>}
            </g>
          );
        })}
      </svg>
      {legend && names && (
        <figcaption className="pos-legend">
          <span><i className="g-early" />前位</span>
          {n === 9 && <span><i className="g-mid" />中位</span>}
          <span><i className="g-late" />后位</span>
          <span><i className="g-blind" />盲注</span>
          {active && <span><i className="g-out" />已弃牌</span>}
        </figcaption>
      )}
    </figure>
  );
}
