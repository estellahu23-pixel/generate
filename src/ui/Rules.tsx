import { ReactNode, useEffect } from 'react';
import { parseCards } from '../engine/cards';
import { GLOSSARY, GUIDE, GuideBlock, GuideChapter } from '../learn/postflop-guide';
import { PRE_GUIDE, PreChapter } from '../learn/preflop-guide';
import { SPOT_BY_ID, SPOTS } from '../gto/ranges';
import { focusDrillKinds } from './Drill';
import type { RangeFocus } from './Ranges';
import { PTYPES } from '../postflop/drills';
import { CardView } from './common';
import { focusPostflop } from './Postflop';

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

const BASICS: [string, string][] = [['r-rank', '牌型大小'], ['r-flow', '一手牌的流程'], ['r-terms', '常用术语'], ['r-tips', '新手建议']];

export default function Rules({ at, onPractice, onOpenRange }: {
  at: { id: string; n: number } | null;
  onPractice: () => void;
  onOpenRange: (f: RangeFocus) => void;
}) {
  useEffect(() => {
    if (!at) return;
    // After the app's own scroll-to-top for the tab change.
    const t = setTimeout(() => document.getElementById(at.id)?.scrollIntoView({ block: 'start' }), 0);
    return () => clearTimeout(t);
  }, [at?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="rules">
      <nav className="panel rules-nav" aria-label="目录">
        <div className="rules-nav-group">
          <span className="picker-label">基础</span>
          <div className="rules-nav-links">{BASICS.map(([id, t]) => <a key={id} href={`#${id}`}>{t}</a>)}</div>
        </div>
        <div className="rules-nav-group">
          <span className="picker-label">翻前基础</span>
          <ol className="rules-nav-links">
            {PRE_GUIDE.map((c) => <li key={c.id}><a href={`#${c.id}`}>{c.title}</a></li>)}
          </ol>
        </div>
        <div className="rules-nav-group">
          <span className="picker-label">翻后基础</span>
          <ol className="rules-nav-links">
            {GUIDE.map((c) => <li key={c.id}><a href={`#${c.id}`}>{c.title}</a></li>)}
            <li className="plain"><a href="#g-words">翻后术语</a></li>
          </ol>
        </div>
      </nav>

      <section className="panel" id="r-rank">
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

      <section className="panel" id="r-flow">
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

      <section className="panel" id="r-terms">
        <h2>常用术语</h2>
        <dl className="terms">
          {TERMS.map(([t, d]) => (
            <div key={t}><dt>{t}</dt><dd>{d}</dd></div>
          ))}
        </dl>
      </section>

      <section className="panel" id="r-tips">
        <h2>新手建议</h2>
        <ul>
          <li>位置越靠前，玩的牌越少。UTG 只开约 18% 的手牌，BTN 可以玩到 40% 以上。</li>
          <li>入池尽量 Raise，少 Limp。</li>
          <li>对手 Bet 后要比较 Equity 和 Pot Odds，别因为已经投入很多就硬 Call。</li>
          <li>别 Bluff 跟注站（Station），多对他们 Value Bet。</li>
          <li>每打一段时间去「手牌记录」看 VPIP / PFR 和各位置盈亏，找自己的漏洞。</li>
        </ul>
      </section>

      <section className="panel guide-intro">
        <h2>翻前基础</h2>
        <p>
          这一部分按「GTO 范围」里范围表的顺序写：先认识起手牌和范围表，再学开池、面对 Open、面对 3Bet，然后是盲注对抗、线下现金局和短筹码。
          每章后面可以直接打开对应的范围表，或者去练这一章的题。
        </p>
      </section>

      {PRE_GUIDE.map((c, i) => <PreflopChapter key={c.id} c={c} no={i + 1} onOpenRange={onOpenRange} />)}

      <section className="panel guide-intro">
        <h2>翻后基础</h2>
        <p>
          这一部分按「翻后训练」的题目顺序写：先学读牌，再学算数，然后是范围、翻牌、转牌、河牌。每章后面都有按钮，可以直接去练这一章的题。
          建议一次读一章、练一章，不用一口气读完。
        </p>
      </section>

      {GUIDE.map((c, i) => <Chapter key={c.id} c={c} no={i + 1} onPractice={onPractice} />)}

      <section className="panel" id="g-words">
        <h2>翻后术语</h2>
        <dl className="terms">
          {GLOSSARY.map(([t, d]) => (
            <div key={t}><dt>{t}</dt><dd>{d}</dd></div>
          ))}
        </dl>
      </section>
    </div>
  );
}

function ChapterBody({ id, no, title, lead, blocks, children }: {
  id: string; no: number; title: string; lead: string; blocks: GuideBlock[]; children?: ReactNode;
}) {
  return (
    <section className="panel guide-ch" id={id}>
      <div className="guide-head">
        <span className="guide-no">{no}</span>
        <h2>{title}</h2>
      </div>
      <p className="guide-lead">{lead}</p>
      {blocks.map((b) => <Block key={b.h} b={b} />)}
      {children}
    </section>
  );
}

const KIND_NAMES: Record<string, string> = {
  rfi: 'Open 开池', vsOpen: '面对 Open', vs3bet: '面对 3Bet', bvb: '盲注对抗',
  rfi9: '9 人桌 Open', iso: '面对 Limp', push: '全下或弃牌', callpush: '面对全下',
};

function PreflopChapter({ c, no, onOpenRange }: { c: PreChapter; no: number; onOpenRange: (f: RangeFocus) => void }) {
  const go = (kinds: PreChapter['kinds']) => {
    focusDrillKinds(kinds);
    onOpenRange({ spotId: SPOTS.find((s) => s.kind === kinds[0])!.id, practice: true });
  };
  return (
    <ChapterBody id={c.id} no={no} title={c.title} lead={c.lead} blocks={c.blocks}>
      {(c.kinds.length > 0 || c.chart) && (
        <div className="guide-practice">
          <span className="picker-label">练这一章</span>
          <div className="chips">
            {c.kinds.map((k) => <button key={k} className="chip" onClick={() => go([k])}>{KIND_NAMES[k]}</button>)}
            {c.kinds.length > 1 && <button className="link" onClick={() => go(c.kinds)}>全部一起练</button>}
            {c.chart && SPOT_BY_ID.has(c.chart) && (
              <button className="link" onClick={() => onOpenRange({ spotId: c.chart! })}>看范围表</button>
            )}
          </div>
        </div>
      )}
    </ChapterBody>
  );
}

function Chapter({ c, no, onPractice }: { c: GuideChapter; no: number; onPractice: () => void }) {
  const go = (types: GuideChapter['types']) => { focusPostflop(types); onPractice(); };
  return (
    <ChapterBody id={c.id} no={no} title={c.title} lead={c.lead} blocks={c.blocks}>
      {c.types.length > 0 && (
        <div className="guide-practice">
          <span className="picker-label">练这一章</span>
          <div className="chips">
            {c.types.map((t) => (
              <button key={t} className="chip" onClick={() => go([t])}>{PTYPES.find((x) => x.type === t)?.name}</button>
            ))}
            {c.types.length > 1 && <button className="link" onClick={() => go(c.types)}>全部一起练</button>}
          </div>
        </div>
      )}
    </ChapterBody>
  );
}

function Block({ b }: { b: GuideBlock }) {
  return (
    <div className="guide-block">
      <h4>{b.h}</h4>
      {b.p?.map((x) => <p key={x}>{x}</p>)}
      {b.list && <ul>{b.list.map((x) => <li key={x}>{x}</li>)}</ul>}
      {b.table && (
        <div className="guide-table-wrap">
          <table className="guide-table">
            <thead><tr>{b.table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{b.table.rows.map((r) => <tr key={r.join()}>{r.map((x, i) => <td key={i}>{x}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      {b.after?.map((x) => <p key={x}>{x}</p>)}
      {b.example && (
        <div className="guide-ex">
          <span className="guide-ex-label">例子</span>
          {(b.example.hero || b.example.board) && (
            <div className="guide-ex-cards">
              {b.example.hero && <span className="guide-ex-row"><em>你</em>{parseCards(b.example.hero).map((x) => <CardView key={x} card={x} small />)}</span>}
              {b.example.board && <span className="guide-ex-row"><em>公共牌</em>{parseCards(b.example.board).map((x) => <CardView key={x} card={x} small />)}</span>}
            </div>
          )}
          <p>{b.example.text}</p>
        </div>
      )}
    </div>
  );
}
