import type { SpotKind } from '../gto/ranges';
import type { PType } from '../postflop/drills';
import { chapterFor, GuideBlock } from './postflop-guide';

/*
 * Preflop basics, in the order the GTO 范围 charts build on each other.
 * Range sizes quoted here are the totals of the app's own charts (share of all 1326 combos).
 */

export interface PreChapter {
  id: string;
  title: string;
  lead: string;
  /** Chart kinds to practise after the chapter. */
  kinds: SpotKind[];
  /** Postflop-drill question types to practise after the chapter. */
  ptypes?: PType[];
  /** A chart to open from the chapter. */
  chart?: string;
  blocks: GuideBlock[];
}

export const PRE_GUIDE: PreChapter[] = [
  {
    id: 'p-basics',
    title: '起手牌和范围表怎么看',
    lead: '翻前只有两张牌，决定却最多：玩不玩、加注还是跟注。先认识起手牌和范围表。',
    kinds: [],
    blocks: [
      {
        h: '169 种起手牌',
        p: [
          '不算花色，两张底牌一共 169 种：13 种对子（AA、KK…22）、78 种同花（写成 AKs，s = suited）、78 种不同花（写成 AKo，o = offsuit）。',
          '算上花色就是 1326 种具体组合。每种牌的组合数不一样：对子 6 种，同花 4 种，不同花 12 种。所以 AKo 出现的次数是 AKs 的 3 倍，这在估对手范围时很重要。',
        ],
      },
      {
        h: '范围表的格子',
        list: [
          '13 × 13 的格子，对角线是对子，左上角 AA，右下角 22。',
          '对角线右上方是同花牌（AKs、T9s），左下方是不同花牌（AKo、T9o）。',
          '越靠左上，牌越大。范围表上一圈一圈往外扩，就是从紧到松。',
          '深蓝是加注，浅蓝是跟注，灰色是弃牌。一格里两种颜色是「混合策略」：同一手牌按比例有时这样打、有时那样打。刚开始学，把混合的牌按占比大的动作打就行，损失很小。',
        ],
      },
      {
        h: '什么样的起手牌好',
        table: {
          head: ['特点', '为什么好', '例子'],
          rows: [
            ['高张', '中了顶对踢脚也大，不容易被压制', 'AK、AQ、KQ'],
            ['对子', '本身就是一对；中三条（约 12%）能赢大底池', 'TT、66'],
            ['同花', '比不同花多约 3% 胜率，还能做同花', 'A5s 比 A5o 好很多'],
            ['连张', '容易做成顺子，牌面变化时能继续', 'JTs、98s'],
          ],
        },
        after: ['不同花、不连、又不大的牌（K7o、Q5o、J4o）是最常见的「看着还行、其实亏钱」的牌。'],
      },
      {
        h: '为什么要 Raise，不 Limp',
        p: [
          '加注入池有两种赢法：对手都弃牌直接赢盲注；被跟注后你是翻前加注的人，翻牌后主动下注（C-bet）常常能拿下底池。',
          'Limp（只跟 1BB）只有一种赢法：翻牌后牌比别人好。还会让后面很多人便宜入池，你的牌更难赢。所以除了 SB 对 BB 这种特殊情况，6 人桌标准打法是「Raise 或 Fold」。',
        ],
      },
    ],
  },
  {
    id: 'p-position',
    title: '位置：为什么最后行动最好',
    lead: '位置是德州扑克里最重要、也最容易被新手忽略的概念。同样两张牌，换一个位置，可能从赚钱变成亏钱。',
    kinds: [],
    ptypes: ['position'],
    blocks: [
      {
        h: '庄位按钮每手都会转',
        p: [
          '桌上有一个写着 D 的圆牌，叫庄位按钮（Dealer Button）。拿着它的人就坐在 BTN（庄位）。',
          '每打完一手，按钮顺时针往左移一个人。你的座位不动，按钮在动，所以你的位置每手都在变，而且是往反方向走：这手你在 BB，下一手是 SB，再下一手按钮到了你手里，你就是 BTN，之后是 CO、HJ、UTG，再回到 BB。',
          '位置是按「离按钮多远」来算的，不是固定的座位号。',
        ],
        diagram: 'seats6',
      },
      {
        h: '6 个位置的名字',
        table: {
          head: ['位置', '名字', '在哪'],
          rows: [
            ['SB', '小盲 Small Blind', '按钮左边第一个，每手被迫下 0.5BB'],
            ['BB', '大盲 Big Blind', '按钮左边第二个，每手被迫下 1BB'],
            ['UTG', '枪口 Under the Gun', '大盲左边，翻前第一个说话'],
            ['HJ', 'Hijack', 'UTG 左边'],
            ['CO', '关煞 Cutoff', '按钮右边一个'],
            ['BTN', '庄位 Button', '拿着 D 按钮的人'],
          ],
        },
        after: ['常这样分组：前位（UTG、HJ）、后位（CO、BTN）、盲注（SB、BB）。'],
      },
      {
        h: '行动顺序：翻前和翻后不一样',
        diagram: 'order6',
        p: [
          '翻前：从 UTG 开始，顺时针一圈，BB 最后说话。盲注已经被迫先下了钱，所以翻前让他们最后决定。',
          '翻后（Flop、Turn、River）：从按钮左边第一个还在牌局里的人开始。所以 SB 第一个、BB 第二个，BTN 永远最后。',
        ],
        after: ['只记一句话也行：翻后 BTN 永远最后说话，SB、BB 永远最先说话。'],
      },
      {
        h: '「有位置」是什么意思',
        p: [
          '翻后两个人对抗时，后说话的人叫「有位置」（In Position，简称 IP），先说话的人叫「没有位置」（Out of Position，简称 OOP）。',
          '有没有位置是两个人之间比出来的：CO 对 UTG 有位置，但对 BTN 就没有位置。',
        ],
        table: {
          head: ['谁和谁打', '谁有位置', '为什么'],
          rows: [
            ['UTG 对 BTN', 'BTN', 'BTN 翻后永远最后'],
            ['HJ 对 CO', 'CO', 'CO 在 HJ 左边，后说话'],
            ['BTN 对 BB', 'BTN', '盲注翻后先说话'],
            ['UTG 对 BB', 'UTG', 'BB 翻后在 UTG 前面说话'],
            ['SB 对 BB', 'BB', 'SB 翻后第一个说话'],
          ],
        },
      },
      {
        h: '最后说话为什么好',
        list: [
          '多看到一个信息：对方 Check 还是下注，你看完再决定。每条街都比对方多知道一件事。',
          '控制底池：你拿中等牌，对方 Check，你也 Check，便宜地摊牌。没有位置时你先 Check，对方一下注你就得掏钱或者放弃。',
          '免费看牌：听牌时对方 Check，你可以跟着 Check，免费看下一张。',
          '诈唬更容易：对方先 Check 往往说明他不强，你下注更容易让他弃牌。',
          'River 最后拍板：你看到对方最后的动作，再决定要不要下注拿价值。',
        ],
        example: {
          text: '你在 BTN 拿 A♠ T♠，Open 后 BB 跟注。Flop K♥ 7♠ 2♠，你听坚果同花。BB 先 Check：你可以下注半诈唬，也可以 Check 免费看 Turn，两条路都由你选。如果同一手牌你在 BB，就只能先决定：你 Check 后对方下注，你就得付钱才能看下一张。',
          hero: 'As Ts',
          board: 'Kh 7s 2s',
        },
      },
      {
        h: '位置怎么改变打法',
        list: [
          '开池：越靠后开得越宽。UTG 约 18%，BTN 约 47%（下一章细讲）。',
          '面对加注：有位置时可以多跟注；SB 没位置，宁可 3Bet 或弃牌，很少平跟。',
          'BB 是特殊情况：翻后没位置，但已经投了 1BB，跟注很便宜，所以还是要防守很多牌。',
          '翻后：有位置时可以多用中等牌跟注、多诈唬；没位置时打得简单些，多 Check。',
        ],
        after: ['盲注位置长期是亏钱的：每一圈都被迫下注，翻后又没位置。这很正常，目标是盲注少亏一点，CO、BTN 多赚一点。'],
      },
      {
        h: '9 人桌的位置',
        diagram: 'seats9',
        p: ['线下常见 9 人桌，前面多了三个位置：UTG、UTG+1、UTG+2 是前位，LJ（Lojack）和 HJ 是中位，CO、BTN 是后位。人越多，前位后面要过的人越多，开池就要越紧。'],
      },
    ],
  },
  {
    id: 'p-open',
    title: 'Open 开池：每个位置开多宽',
    lead: '前面没人入池，你第一个加注叫 Open。能开多宽，几乎完全由位置决定。',
    kinds: ['rfi'],
    chart: 'rfi-UTG',
    blocks: [
      {
        h: '越靠后，开得越宽',
        table: {
          head: ['位置', '开池范围', '后面几人'],
          rows: [['UTG', '约 18%', '5'], ['HJ', '约 22%', '4'], ['CO', '约 29%', '3'], ['BTN', '约 47%', '2'], ['SB', '约 41%', '1']],
        },
        p: ['开池范围按所有 1326 种组合算。BTN 后面只剩两个盲注，SB 后面只剩 BB。', '两个原因：后面的人越少，有人拿到强牌的机会越小，偷盲越容易成功；越靠后，翻牌后越可能有位置（最后行动），同样的牌更好打。'],
      },
      {
        h: '下注大小',
        p: ['6 人桌 Open 到 2.5BB；SB 没位置，Open 到 3BB。整个范围用同一个尺寸，别人就不能从下注大小看出你的牌。'],
      },
      {
        h: '每个位置大概开什么',
        list: [
          'UTG：中等以上对子（小对子是混合）、所有同花 A、同花大牌（KQs、KJs、QJs）、AKo–ATo、KQo、KJo、T9s 这类同花连张。',
          'CO：再加上小对子、所有同花 A、更多同花 K 和 Q、KQo、KJo、QJo 等。',
          'BTN：大约一半的牌都开：几乎所有同花牌、大部分带 A、K 的不同花牌、中等不同花连张。',
        ],
        after: ['不用一次背完。先记住「UTG 紧、BTN 宽」，再去范围表里看边缘的那几手：UTG 的 A9o 弃、BTN 的 K8o 开，这些边缘牌才是要练的。'],
      },
    ],
  },
  {
    id: 'p-vsopen',
    title: '面对 Open：3Bet、跟注还是弃牌',
    lead: '有人先 Open 了，你的选择变成三个：3Bet（再加注）、跟注、弃牌。你需要的牌比自己开池时更好。',
    kinds: ['vsOpen'],
    chart: 'vs-BTN-CO',
    blocks: [
      {
        h: '为什么要更紧',
        p: [
          '对方已经用一个范围表示了实力，而且你后面可能还有人加注。所以「能开池的牌」不一定「能跟别人的 Open」。这叫差距原则。',
          '对手越靠前，他的范围越强，你也要越紧：BTN 面对 UTG Open 大约继续 12%，面对 CO Open 大约继续 18%。',
        ],
      },
      {
        h: '3Bet 的牌从哪来',
        list: [
          '价值：QQ+、AK 这类比对方范围强很多的牌，3Bet 让底池变大。',
          '诈唬：A5s、A4s 这类同花小 A。手里有 A，对方拿 AA、AK 的组合就少了（阻断）；被 4Bet 可以轻松弃掉，被跟注还有同花和顺子的可能。',
          '中间的牌（中等对子、同花连张、AQ、KQs 等）有位置时多数跟注。',
        ],
      },
      {
        h: '位置决定能不能跟',
        list: [
          '有位置（比如 BTN 面对 CO）：可以跟注不少牌，3Bet 到约 3 倍（7.5BB）。',
          'SB：用「3Bet 或弃牌」，几乎不平跟。跟注后翻牌没有位置，后面的 BB 还可能加注挤压你。3Bet 到约 4 倍。',
          'BB：防守最宽。已经投了 1BB、又是最后一个说话，价格很便宜：面对 BTN 2.5BB 的 Open，只要再跟 1.5BB 就能赢 5.5BB 的底池，需要的胜率不到 30%。BB 面对 BTN 大约要继续 59% 的牌（跟 50%、3Bet 9%）。',
        ],
      },
      {
        h: '最常见的错误',
        p: ['BB 弃牌太多。很多人在 BB 只玩「好牌」，这样 BTN、SB 偷你的盲注稳赚。查范围表，你会发现 BB 面对 BTN 时，K5s、Q8o、T7s 这类牌都应该防守。'],
      },
    ],
  },
  {
    id: 'p-vs3bet',
    title: '面对 3Bet：4Bet、跟注还是弃牌',
    lead: '你 Open 后被 3Bet，这时你的范围里大部分牌都要弃掉，这是正常的。',
    kinds: ['vs3bet'],
    chart: '3b-BTN',
    blocks: [
      {
        h: '继续多少',
        table: {
          head: ['你 Open 的位置', '开池范围', '被 3Bet 后继续', '约占你开池范围'],
          rows: [['UTG', '18%', '5%', '约 1/4'], ['CO', '29%', '10%', '约 1/3'], ['BTN', '47%', '17%', '约 1/3']],
        },
        after: ['开得越宽，被 3Bet 时要弃的比例越高，但绝对数量上继续的牌反而更多，因为对手 3Bet 你后位 Open 时用的牌也更宽。'],
      },
      {
        h: '三种打法',
        list: [
          '4Bet（约 2.2 倍）：KK+、AK 拿价值，再配一点 A5s 这类阻断牌诈唬。',
          '跟注：有位置时，用中等对子、同花大牌、同花连张跟注，翻牌后靠位置打。',
          '弃牌：大部分边缘牌，尤其是你从前位开池时（UTG 开池的 AJo、KQo 被 3Bet 都要弃）。',
        ],
      },
      {
        h: '小心「被压制」',
        p: ['AJo、KQo 这类牌被 3Bet 后最容易亏钱：对方范围里有 AK、AQ、KK，你中了顶对也常常是第二大。你从 UTG、HJ 开池被 3Bet 时，这些牌要弃；从 BTN 开池被盲注 3Bet 时，对方范围宽很多，AJo、KQo 可以跟注。'],
      },
    ],
  },
  {
    id: 'p-bvb',
    title: '盲注对抗：只剩 SB 和 BB',
    lead: '前面全部弃牌，只剩两个盲注。两个人都已经投了钱，范围要比平时宽得多。',
    kinds: ['bvb'],
    chart: 'bvb-SB',
    blocks: [
      {
        h: 'SB：可以 Limp',
        p: [
          '这是 6 人桌唯一推荐 Limp 的地方：SB 只要补 0.5BB 就能看翻牌，价格很好。Solver 的打法是混合的：大约 18% 加注到 3BB，54% Limp，其余弃牌。',
          '刚开始学，也可以用「Open 开池」里 SB 的「Raise 或 Fold」表（约 41% 加注），简单，损失也不大。',
        ],
      },
      {
        h: 'BB 面对 SB Limp',
        list: [
          '永远不要弃牌：Check 就能免费看翻牌。',
          '用强牌加注到 3.5–4BB（约 17%），其余全部 Check。',
          'SB Limp 后又加注（Limp-Raise），通常很强，只用强牌继续。',
        ],
      },
      {
        h: 'BB 面对 SB 加注',
        p: ['SB 开得很宽，BB 又有位置，所以防守最宽：大约跟 52%、3Bet 14%，合计继续三分之二的牌。'],
      },
    ],
  },
  {
    id: 'p-live',
    title: '线下现金局：9 人桌和 Limp',
    lead: '线下常见 9 人桌、100BB 以上的筹码，而且很多人 Limp。打法要跟着调整。',
    kinds: ['rfi9', 'iso'],
    chart: 'rfi9-UTG',
    blocks: [
      {
        h: '人多，前位更紧',
        p: ['9 人桌 UTG 后面有 8 个人，开池只有约 11%；到 LJ 约 18%，和 6 人桌 UTG 差不多；CO、BTN 和 6 人桌一样。线下常见的 Open 是 3BB。'],
      },
      {
        h: '有人 Limp 时：Iso Raise',
        list: [
          'Iso Raise（隔离加注）：用好牌加注，把 Limper 隔离成单挑，你有主动权，常常还有位置。',
          '尺寸：有位置 4BB，没位置 5BB，每多 1 个 Limper 再加 1BB。',
          '前面有 2 个以上 Limper：只用更强的牌加注；小对子、同花连张跟着 Limp 更好，赔率便宜，中了能赢大底池。',
        ],
      },
      {
        h: '深筹码',
        p: ['筹码 200BB 以上时，小对子、同花连张这类能做成大牌的牌更值钱；AJo、KQo 这类容易被压制的牌要更小心。'],
      },
    ],
  },
  {
    id: 'p-short',
    title: '短筹码：全下或弃牌',
    lead: '筹码只剩 20BB 左右或更少时，普通的加注没意义了，直接全下或弃牌最好。',
    kinds: ['push', 'callpush'],
    chart: 'push-BTN-10',
    blocks: [
      {
        h: '为什么只全下',
        p: ['10BB 时你加注到 2.5BB，被 3Bet 就只能全下或弃，已经投入了四分之一筹码。不如一开始就全下：对手要么弃牌，你赢盲注；要么用更强的牌跟，你也常常有 30%–45% 的胜率。'],
      },
      {
        h: '全下范围看三件事',
        list: [
          '筹码越少，全下越宽：盲注占你筹码的比例越大，偷到就越值钱。',
          '后面的人越少，全下越宽：SB 只要过 BB 一个人，可以全下很宽。',
          '有前注（Ante）时，底池更大，全下更宽。',
        ],
      },
      {
        h: '跟注全下要比全下紧',
        p: ['全下的人有两种赢法（对手弃牌，或者摊牌赢），跟注的人只能靠摊牌赢。所以同一个位置，能拿来全下的牌往往不够拿来跟别人的全下。'],
      },
    ],
  },
  {
    id: 'p-depth',
    title: '筹码深度：40BB 和 200BB 怎么改打法',
    lead: '范围表默认按 100BB 算。线下有人只买 40BB，也有人桌上堆着 300BB：有效筹码（你和对手里较少的那个）变了，同一手牌的价值也跟着变。',
    kinds: [],
    chart: 'vs-BTN-CO@40',
    blocks: [
      {
        h: '先看有效筹码',
        p: ['决定能赢多少、会输多少的是你和对手两人里较少的那份筹码。你有 300BB、对手只有 40BB，这一手就按 40BB 打。牌桌的「筹码」设置可以选 20、40、100、200BB，范围表和教练会按你的筹码自动换表。'],
      },
      {
        h: '一手牌在不同深度的变化',
        table: {
          head: ['情况', '40BB', '100BB', '200BB'],
          rows: [
            ['UTG 拿 22、87s 开池', '约 20%（很少开）', '约 50%', '约 65%'],
            ['UTG 拿 KJo、ATo 开池', '开', '开', '约 60%（少开一些）'],
            ['BTN 拿 JJ 面对 CO Open', '全下', '3Bet', '一半 3Bet、一半跟注'],
            ['BTN 拿 55 面对 CO Open', '约 30% 跟注', '跟注', '跟注'],
            ['BB 面对 BTN Open 总共继续', '约 47%', '约 59%', '约 55%'],
          ],
        },
        after: ['40BB 和 200BB 的表是从 100BB 的表按下面这些常见调整推出来的近似范围，不是单独解出来的 Solver 结果。'],
      },
      {
        h: '40BB：再加注就是全下',
        list: [
          '开池用小尺寸（2–2.2BB）：筹码浅，小加注就够，被 3Bet 时损失也小。',
          '面对 Open 再加注直接全下：3Bet 到 9–10BB 后只剩 30BB，被 4Bet 已经弃不掉。TT+、AQ+ 全下；100BB 时用来诈唬 3Bet 的牌大多改成弃牌。',
          '小对子、同花连张少玩：它们靠偶尔中大牌赢一个大底池，筹码浅了，中了也赢不到多少。',
          '被 3Bet 后基本是全下或弃牌，没位置时尽量不要只跟注。',
        ],
      },
      {
        h: '200BB：投机牌更值钱，一对要小心',
        list: [
          '小对子、同花连张、同花 A 更值得玩：中了 Set、顺子、同花，可能赢到对手 200BB。',
          'KJo、QJo、ATo 这类常常只做成一对，又容易遇到同类更好的牌（KQ、AJ），前位少开、面对加注少跟。',
          '3Bet 更两极：QQ+、AK 拿价值，同花小 A 当诈唬；JJ、TT、AQ 更多跟注。',
          '4Bet 只用 KK+、AK 和少量诈唬，QQ 大多跟注；有位置时多跟注 3Bet。',
          '翻牌后一对很少值得打光 200BB：对手愿意把这么多筹码全放进来，通常至少是两对。',
        ],
      },
    ],
  },
  {
    id: 'p-tight',
    title: '打得太紧的几个信号',
    lead: '把自己的打法和范围表对照一下，下面这些是太紧最常见的表现。',
    kinds: ['rfi', 'vsOpen'],
    blocks: [
      {
        h: '对照检查',
        table: {
          head: ['情况', '范围表的标准', '太紧的表现'],
          rows: [
            ['BTN 前面都弃牌', '开约 47%', '只开对子和大牌'],
            ['SB 前面都弃牌', '开约 41%（或 Limp 很多）', '大部分弃掉'],
            ['BB 面对 BTN Open', '继续约 59%', '只防守好牌'],
            ['BB 面对 SB Open', '继续约 66%', '经常弃牌'],
            ['3Bet', '每个位置都有诈唬 3Bet', '只用 QQ+、AK 3Bet'],
          ],
        },
        after: ['「手牌记录」里会统计你的 VPIP / PFR 和各位置数据，里面的教练报告也会按范围表指出你弃错的牌。练范围时多选「边缘牌」，这些是最容易弃错的牌。'],
      },
    ],
  },
];

/** Chapter that explains a chart kind. */
export const preChapterFor = (k: SpotKind) => PRE_GUIDE.find((c) => c.id !== 'p-tight' && c.kinds.includes(k));

/** The guide chapter (preflop or postflop) that explains a postflop-drill question type. */
export function guideLinkFor(t: PType): { id: string; title: string } | undefined {
  return chapterFor(t) ?? PRE_GUIDE.find((c) => c.ptypes?.includes(t));
}
