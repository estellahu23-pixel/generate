import { parseCards } from '../engine/cards';
import { CardView } from './common';

const RANKINGS: [string, string, string][] = [
  ['皇家同花顺', 'As Ks Qs Js Ts', '同一花色的 A-K-Q-J-10，最大的牌型'],
  ['同花顺', '9h 8h 7h 6h 5h', '同一花色的五张连续牌'],
  ['四条', '7c 7d 7h 7s Kd', '四张相同点数'],
  ['葫芦', 'Qc Qd Qh 4s 4d', '三条 + 一对'],
  ['同花', 'Ad Jd 8d 6d 2d', '五张同一花色，不连续'],
  ['顺子', '9c 8d 7s 6h 5c', '五张连续点数，花色不限（A-2-3-4-5 是最小的顺子）'],
  ['三条', '8c 8d 8s Kh 3c', '三张相同点数'],
  ['两对', 'Jc Jd 5s 5h Ac', '两个对子'],
  ['一对', 'Tc Th Ks 7h 2c', '两张相同点数'],
  ['高牌', 'Ac Qd 9s 6h 3c', '什么都没成，比最大的单张'],
];

const TERMS: [string, string][] = [
  ['BB / SB', '大盲 / 小盲。本程序 1BB = 100 筹码，每人起始 100BB。'],
  ['位置', '6 人桌按行动顺序：UTG（枪口）→ HJ → CO（关煞）→ BTN（庄位）→ SB → BB。翻牌后越靠后行动越有利，BTN 最好。'],
  ['开池 (Open)', '前面没人入池时第一个加注。'],
  ['3Bet / 4Bet', '对一次加注再加注叫 3bet，再加叫 4bet。'],
  ['平跟 (Limp)', '翻前只跟大盲不加注，通常不推荐。'],
  ['C-bet', '翻前加注者在翻牌圈继续下注。'],
  ['底池赔率', '跟注额 ÷（底池 + 跟注额）。你的胜率高于这个数，跟注长期就是赚钱的。'],
  ['胜率 (Equity)', '如果现在所有牌发完摊牌，你能赢的比例。'],
  ['VPIP / PFR', '主动入池率 / 翻前加注率，衡量一个人打得松还是紧、凶还是弱。'],
  ['GTO', '博弈论最优策略：一种对手无法针对性剥削的打法。实战中通常先学 GTO 的翻前范围，再根据对手的漏洞调整。'],
  ['全下 (All-in)', '把剩余筹码全部推入。筹码不够跟注的人全下后，多出来的部分形成边池，他只能赢主池。'],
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
          <li><b>下盲注</b>：庄位（BTN）左边两位分别下小盲（0.5BB）和大盲（1BB）。</li>
          <li><b>翻前</b>：每人发两张底牌，从大盲左边（UTG）开始行动：弃牌、跟注或加注。</li>
          <li><b>翻牌</b>：发三张公共牌，从庄位左边第一个还在牌局里的人开始，可以过牌或下注。</li>
          <li><b>转牌</b>：发第四张公共牌，再一轮下注。</li>
          <li><b>河牌</b>：发第五张公共牌，最后一轮下注。</li>
          <li><b>摊牌</b>：剩下的玩家亮牌比大小，最大的赢走底池。中途其他人都弃牌的话，剩下的人直接赢。</li>
        </ol>
        <p className="muted">
          最小加注：至少加到「当前注 + 上一次加注的幅度」。例如大盲 1BB，第一个加注最少到 2BB；有人加到 3BB（加了 2BB），再加最少到 5BB。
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
          <li>入池尽量加注，少平跟。</li>
          <li>对手下注后要比较「胜率」和「底池赔率」，别因为已经投入很多就硬跟。</li>
          <li>别诈唬跟注站，多对他们价值下注。</li>
          <li>每打一段时间去「手牌记录」看 VPIP / PFR 和各位置盈亏，找自己的漏洞。</li>
        </ul>
      </section>
    </div>
  );
}
