import { Card, freshDeck, shuffle } from '../engine/cards';
import { evaluate, HandCategory } from '../engine/evaluator';
import type { PQuestion } from './drills';
import { CAT_SHORT, DRAW_NAMES, DRAW_OUTS, DrawKind, drawsOf, drawText, madeHand } from './hand';

/*
 * Reading your own hand: name the made hand, and name the draw with its outs.
 * These are the two things to know before any maths at the table.
 */

type Rng = () => number;

const label = (k: DrawKind) => (k === 'none' ? DRAW_NAMES.none : `${DRAW_NAMES[k]}：${DRAW_OUTS[k]} 张`);

/** 认牌型: what is your best five-card hand? Skews towards the categories people mix up. */
export function handNameQuestion(rng: Rng): PQuestion {
  const want = shuffle([
    HandCategory.OnePair, HandCategory.TwoPair, HandCategory.TwoPair, HandCategory.Trips, HandCategory.Straight,
    HandCategory.Straight, HandCategory.Flush, HandCategory.Flush, HandCategory.FullHouse, HandCategory.HighCard,
  ], rng)[0];
  let hole: Card[] = [], board: Card[] = [];
  for (let t = 0; t < 4000; t++) {
    const d = shuffle(freshDeck(), rng);
    hole = d.slice(0, 2);
    board = d.slice(2, 2 + (rng() < 0.3 ? 4 : 5));
    if (evaluate([...hole, ...board]).category === want) break;
  }
  const e = evaluate([...hole, ...board]);
  const m = madeHand(hole, board);
  const near = [e.category - 1, e.category + 1, e.category - 2, e.category + 2, e.category + 3]
    .filter((c) => c >= HandCategory.HighCard && c <= HandCategory.StraightFlush && c !== e.category);
  const picks = [e.category, ...near.slice(0, 3)].sort((a, b) => a - b);
  const options = picks.map((c) => CAT_SHORT[c]);
  return {
    type: 'handname',
    prompt: `${board.length === 4 ? 'Turn' : 'River'}。用你的两张牌加公共牌，最好的五张是什么牌型？`,
    hero: hole, board,
    options, answer: picks.indexOf(e.category),
    explain: `${m.text}。` + tip(e.category),
    shown: [{ who: '你', hole, best: e.best, name: CAT_SHORT[e.category] }],
  };
}

function tip(cat: HandCategory): string {
  switch (cat) {
    case HandCategory.Straight: return '顺子是五张连续的牌，花色不用一样；A 可以当最大也可以当最小（A2345）。';
    case HandCategory.Flush: return '同花是五张同一花色，不用连着；同花比顺子大。';
    case HandCategory.FullHouse: return 'Full House 是三条加一对，比同花大。';
    case HandCategory.TwoPair: return '注意公共牌上的对子也算在你的两对里。只比最好的五张。';
    case HandCategory.Trips: return '三条：三张一样的牌。';
    default: return '';
  }
}

/** 认听牌: what are you drawing to, and how many outs is that? */
export function drawQuestion(rng: Rng): PQuestion {
  const target = shuffle(['flush', 'flush', 'oesd', 'oesd', 'gutshot', 'gutshot', 'flush+oesd', 'flush+gutshot', 'none'] as DrawKind[], rng)[0];
  for (let t = 0; ; t++) {
    const d = shuffle(freshDeck(), rng);
    const hole = d.slice(0, 2);
    const board = d.slice(2, 2 + (rng() < 0.7 ? 3 : 4));
    const dr = drawsOf(hole, board);
    if (evaluate([...hole, ...board]).category >= HandCategory.Straight) continue;
    if (dr.kind !== target && t < 20000) continue;
    // Keep the textbook counts so the options stay clean.
    if (dr.outs.length !== DRAW_OUTS[dr.kind]) continue;
    const all: DrawKind[] = ['none', 'gutshot', 'oesd', 'flush', 'flush+gutshot', 'flush+oesd'];
    const others = shuffle(all.filter((k) => k !== dr.kind), rng).slice(0, 3);
    const picks = [dr.kind, ...others].sort((a, b) => all.indexOf(a) - all.indexOf(b));
    const m = madeHand(hole, board);
    return {
      type: 'draw',
      prompt: `${board.length === 3 ? 'Flop' : 'Turn'}。你现在是什么听牌，下一张有几张 Outs？（只算顺子和同花）`,
      hero: hole, board,
      options: picks.map(label), answer: picks.indexOf(dr.kind),
      explain: `${dr.kind === 'none' ? '没有顺子或同花听牌。' : `${drawText(dr)}。`}现在的牌：${m.text}。`
        + (dr.kind === 'flush+oesd' ? '同花和顺子重叠的牌只算一次：9 + 8 − 2 = 15。' : '')
        + (dr.kind === 'flush+gutshot' ? '同花和顺子重叠的牌只算一次：9 + 4 − 1 = 12。' : '')
        + (dr.kind === 'oesd' && !dr.openEnded ? '这是双卡顺：中间缺两张不同的牌，和两头顺一样是 8 张 Outs。' : ''),
      outs: dr.outs.map((card) => ({ card, makes: '' })),
    };
  }
}
