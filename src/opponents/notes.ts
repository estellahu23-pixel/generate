/*
 * Notes on the people you play with: a main style, some quick tags and free text.
 * Each style and tag carries the standard exploit for it, shown next to the note.
 */

export type Style = 'station' | 'nit' | 'maniac' | 'limper' | 'reg' | 'unknown';

export const STYLES: { id: Style; name: string; short: string; advice: string[] }[] = [
  {
    id: 'station', name: '跟注站', short: '有一点牌就跟，很少弃牌',
    advice: [
      '不要诈唬他：他不弃牌，诈唬就是送钱。',
      '有好牌就下大注：顶对以上 River 可以下满池甚至超池，他照样跟。',
      '中等牌也可以拿薄价值：第二对、弱顶对都能下注，他会用更差的牌跟。',
      '他突然加注或者领先下注大注时，基本就是真的强牌。',
    ],
  },
  {
    id: 'nit', name: '很紧的玩家（石头）', short: '只玩好牌，很少诈唬',
    advice: [
      '多偷他的盲注：他在盲注位弃牌很多，你 Open 范围可以更宽。',
      '他 3Bet 或者加注时相信他：范围基本只有 QQ+、AK，JJ、AQ 这类牌直接弃。',
      '他跟注后翻牌没中会很快放弃：多用持续下注（C-bet）拿下底池。',
      '他下注时你的中等牌要小心，别用第二对去抓他。',
    ],
  },
  {
    id: 'maniac', name: '疯狂玩家（松凶）', short: '加注、诈唬都很多',
    advice: [
      '让他来下注：拿强牌多跟注、少主动下注，River 再出手。',
      '用更宽的牌抓诈唬：顶对、甚至好的第二对都可以跟到底。',
      '翻前用强牌 3Bet 拿价值，不要用垃圾牌和他对着加注。',
      '少诈唬他：他不爱弃牌，而且会反过来加注。',
    ],
  },
  {
    id: 'limper', name: '被动鱼（爱 Limp）', short: '经常 Limp 进池，很少加注',
    advice: [
      '他 Limp 时用好牌 Iso Raise（4BB + 每多 1 个 Limper 加 1BB），把他隔离成单挑。',
      '翻牌后他 Check 就多下注：他没中就会弃，中了才跟。',
      '他突然加注（Limp 后再加注、翻牌后加注）时，通常是很强的牌。',
      '有位置时和他玩更多的牌，翻牌后从他身上赢钱。',
    ],
  },
  {
    id: 'reg', name: '常客（打得不错）', short: '范围合理、会调整',
    advice: [
      '按范围表打就好，别硬去剥削他。',
      '尽量坐在他左边（他后面行动），少和他打没位置的大底池。',
      '注意他会针对你：如果你一直很紧，他会多偷你的盲注。',
    ],
  },
  {
    id: 'unknown', name: '还不了解', short: '先观察',
    advice: [
      '先按范围表打，观察他摊牌时亮出来的牌和他怎么下注。',
      '重点看三件事：Limp 多不多、翻前加注多不多、摊牌时是不是常常用弱牌跟到底。',
    ],
  },
];

export const TAGS: { id: string; name: string; advice: string }[] = [
  { id: 'limps', name: '爱 Limp', advice: '他 Limp 后，你用好牌 Iso Raise。' },
  { id: 'no3bet', name: '很少 3Bet', advice: '他一旦 3Bet，范围很窄，JJ、AQ 也可以弃。' },
  { id: 'many3bet', name: '3Bet 很多', advice: '用更宽的强牌跟注或 4Bet，别被他挤出底池。' },
  { id: 'riverRaise', name: '河牌加注 = 坚果', advice: '他 River 加注时，除非你是很强的牌，否则弃。' },
  { id: 'bluffs', name: '会诈唬', advice: '抓诈唬可以宽一点，尤其是他在 River 下大注的时候。' },
  { id: 'callsDown', name: '跟到底', advice: '不要诈唬，价值下注下大一点。' },
  { id: 'foldsMuch', name: '弃牌太多', advice: '多 C-bet、多偷盲，用小注就能逼他弃牌。' },
  { id: 'tilts', name: '输了会上头', advice: '他刚输了大底池后打得更松更乱，好牌多跟他打。' },
  { id: 'bigStack', name: '筹码很深', advice: '小对子、同花连张对他更值钱（中了能赢大底池）。' },
];

export interface OppNote {
  id: string;
  name: string;
  style: Style;
  tags: string[];
  text: string;
  updated: number;
}

const KEY = 'poker.opponents.v1';

export function loadNotes(): OppNote[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveNotes(notes: OppNote[]) {
  localStorage.setItem(KEY, JSON.stringify(notes));
  window.dispatchEvent(new Event('poker-notes'));
}

export const NOTES_KEY = KEY;

/** Advice lines for a note: its style's advice, then one line per tag. */
export function adviceFor(n: Pick<OppNote, 'style' | 'tags'>): string[] {
  const s = STYLES.find((x) => x.id === n.style) ?? STYLES[STYLES.length - 1];
  return [...s.advice, ...n.tags.map((t) => TAGS.find((x) => x.id === t)?.advice).filter((x): x is string => !!x)];
}
