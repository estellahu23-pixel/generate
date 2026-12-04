import { parseCards } from '../engine/cards';
import { CardView } from './common';

const RANKINGS: [string, string, string][] = [
  ['皇家同花顺 Royal Flush', 'As Ks Qs Js Ts', '同一花色的 A-K-Q-J-10，最大的牌型'],
  ['同花顺 Straight Flush', '9h 8h 7h 6h 5h', '同一花色的五张连续牌'],
  ['四条 Four of a Kind', '7c 7d 7h 7s Kd', '四张相同点数'],
  ['葫芦 Full House', 'Qc Qd Qh 4s 4d', 'Three of a Kind + One Pair'],
  ['同花 Flush', 'Ad Jd 8d 6d 2d', '五张同一花色，不连续'],
  ['顺子 Straight', '9c 8d 7s 6h 5c', '五张连续点数，花色不限（A-2-3-4-5 是最小的顺子）'],
  ['三条 Three of a Kind', '8c 8d 8s Kh 3c', '三张相同点数'],
  ['两对 Two Pair', 'Jc Jd 5s 5h Ac', '两个对子'],
  ['一对 One Pair', 'Tc Th Ks 7h 2c', '两张相同点数'],
  ['高牌 High Card', 'Ac Qd 9s 6h 3c', '什么都没成，比最大的单张'],
];

const TERMS: [string, string][] = [
  ['BB / SB', '大盲 / 小盲。本程序 1BB = 100 筹码，每人起始 100BB。'],
  ['位置', '6 人桌按行动顺序：UTG（枪口）→ HJ → CO（关煞）→ BTN（庄位）→ SB → BB。Flop 之后越靠后行动越有利，BTN 最好。'],
  ['Open 开池', '前面没人入池时第一个 Raise。'],
  ['3Bet / 4Bet', '对一次 Raise 再 Raise 叫 3Bet，再加叫 4Bet。'],
  ['Limp', 'Preflop 只 Call 大盲不 Raise，通常不推荐。'],
  ['C-bet', 'Preflop 的 Raise 者在 Flop 继续 Bet。'],
  ['Pot Odds 底池赔率', 'Call 的金额 ÷（Pot + Call 的金额）。你的 Equity 高于这个数，Call 长期就是赚钱的。'],
  ['Equity 胜率', '如果现在把牌发完直接 Showdown，你能赢的比例。'],
  ['VPIP / PFR', '主动入池率 / Preflop Raise 率，衡量一个人打得松还是紧、凶还是弱。'],
  ['GTO', '博弈论最优策略：一种对手无法针对性剥削的打法。实战中通常先学 GTO 的 Preflop 范围，再根据对手的漏洞调整。'],
  ['All-in / Side Pot', '把剩余筹码全部推入。筹码不够 Call 的人 All-in 后，多出来的部分形成 Side Pot（边池），他只能赢 Main Pot（主池）。'],
  ['Fold / Check / Call / Bet / Raise', '弃牌 / 过牌（不加钱，把行动交给下一个人，只有没人 Bet 时才能 Check）/ 跟注 / 下注 / 加注。'],
  ['TAG / LAG / Nit / Station / Fish', '紧凶 / 松凶 / 紧弱 / 跟注站 / 新手，是常见的对手类型，也是牌桌上 AI 的风格标签。'],
];

export default function Rules() {
  return (
    <div className="rules">
      <section className="panel">
        <h2>牌型大小（从大到小）</h2>
        <div className="rank-list">
          {RANKINGS.map(([name, cards, desc], i) => (
            <div key={name} className="rank-row">
              <div className="rank-no">{i + 1}</div>
              <div className="rank-name">{name}</div>
              <div className="rank-cards">{parseCards(cards).map((c) => <CardView key={c} card={c} small />)}</div>
              <div className="muted">{desc}</div>
            </div>
          ))}
        </div>
        <p className="muted">
          用两张底牌 + 五张公共牌里任意五张组成最大的牌型。牌型相同时依次比较点数（A 最大，2 最小），花色不分大小，完全一样就平分底池。
        </p>
      </section>

      <section className="panel">
        <h2>一手牌的流程</h2>
        <ol>
          <li><b>下盲注 Post Blinds</b>：庄位（BTN）左边两位分别下小盲（0.5BB）和大盲（1BB）。</li>
          <li><b>Preflop</b>：每人发两张底牌，从大盲左边（UTG）开始行动：Fold、Call 或 Raise。</li>
          <li><b>Flop</b>：发三张公共牌，从庄位左边第一个还在牌局里的人开始，可以 Check 或 Bet。</li>
          <li><b>Turn</b>：发第四张公共牌，再一轮 Bet。</li>
          <li><b>River</b>：发第五张公共牌，最后一轮 Bet。</li>
          <li><b>Showdown</b>：剩下的玩家亮牌比大小，最大的赢走 Pot。中途其他人都 Fold 的话，剩下的人直接赢。</li>
        </ol>
        <p className="muted">
          Min-Raise（最小加注）：至少加到「当前注 + 上一次 Raise 的幅度」。例如大盲 1BB，第一个 Raise 最少到 2BB；有人 Raise 到 3BB（加了 2BB），再 Raise 最少到 5BB。
        </p>
      </section>

      <section className="panel">
        <h2>常用术语</h2>
        <dl className="terms">
          {TERMS.map(([t, d]) => (
            <div key={t}><dt>{t}</dt><dd>{d}</dd></div>
          ))}
        </dl>
      </section>

      <section className="panel">
        <h2>新手建议</h2>
        <ul>
          <li>位置越靠前，玩的牌越少。UTG 只玩约 15% 的手牌，BTN 可以玩到 40% 以上。</li>
          <li>入池尽量 Raise，少 Limp。</li>
          <li>对手 Bet 后要比较 Equity 和 Pot Odds，别因为已经投入很多就硬 Call。</li>
          <li>别 Bluff 跟注站（Station），多对他们 Value Bet。</li>
          <li>每打一段时间去「手牌记录」看 VPIP / PFR 和各位置盈亏，找自己的漏洞。</li>
        </ul>
      </section>
    </div>
  );
}
