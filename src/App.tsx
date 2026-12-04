import { useCallback, useEffect, useState } from 'react';
import History from './ui/History';
import PlayTable from './ui/PlayTable';
import Equity, { EquityPreset } from './ui/Equity';
import Postflop from './ui/Postflop';
import Ranges, { RangeFocus } from './ui/Ranges';
import Rules from './ui/Rules';
import Today, { markVisited } from './ui/Today';

declare const __SINGLE_FILE__: boolean;

type Tab = 'today' | 'play' | 'history' | 'ranges' | 'postflop' | 'equity' | 'rules';
const TABS: Tab[] = ['today', 'play', 'history', 'ranges', 'postflop', 'equity', 'rules'];
const TAB_KEY = 'poker.tab.v1';
const loadTab = (): Tab => {
  const t = localStorage.getItem(TAB_KEY) as Tab | null;
  return t && TABS.includes(t) ? t : 'today';
};

export default function App() {
  const [tab, setTab] = useState<Tab>(loadTab);
  useEffect(() => {
    localStorage.setItem(TAB_KEY, tab);
    if (tab === 'rules') markVisited('rules');
    window.scrollTo(0, 0);
  }, [tab]);
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const [focus, setFocus] = useState<RangeFocus | null>(null);
  const [equityPreset, setEquityPreset] = useState<EquityPreset | null>(null);
  const openEquity = useCallback((p: EquityPreset) => {
    setEquityPreset(p);
    setTab('equity');
  }, []);
  const openRange = useCallback((f: RangeFocus) => {
    setFocus({ ...f });
    setTab('ranges');
  }, []);

  return (
    <div className="app">
      <header>
        <div className="logo">
          <svg viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="M256 92C256 92 104 208 104 298c0 58 50 92 98 80 26-6 42-24 48-36-6 44-26 74-58 94h128c-32-20-52-50-58-94 6 12 22 30 48 36 48 12 98-22 98-80 0-90-152-206-152-206z" /></svg>
          德州扑克练习室
        </div>
        <nav>
          <button className={tab === 'today' ? 'active' : ''} onClick={() => setTab('today')}>今日</button>
          <button className={tab === 'play' ? 'active' : ''} onClick={() => setTab('play')}>牌桌</button>
          <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>手牌记录</button>
          <button className={tab === 'ranges' ? 'active' : ''} onClick={() => setTab('ranges')}>GTO 范围</button>
          <button className={tab === 'postflop' ? 'active' : ''} onClick={() => setTab('postflop')}>翻后训练</button>
          <button className={tab === 'equity' ? 'active' : ''} onClick={() => setTab('equity')}>胜率计算</button>
          <button className={tab === 'rules' ? 'active' : ''} onClick={() => setTab('rules')}>规则与术语</button>
        </nav>
        {!__SINGLE_FILE__ && (
          <a className="download" href="./poker.html" download title="下载后双击即可离线打开（记录保存在打开它的浏览器里）">
            下载离线版
          </a>
        )}
      </header>
      <main>
        {/* Keep the table mounted so a hand in progress survives switching tabs. */}
        <div hidden={tab !== 'play'}><PlayTable onHandSaved={bump} onOpenRange={openRange} /></div>
        {tab === 'today' && <Today onGo={setTab} />}
        {tab === 'history' && <History version={version} onChange={bump} onOpenEquity={openEquity} onOpenRange={openRange} />}
        {tab === 'ranges' && <Ranges focus={focus} />}
        {tab === 'postflop' && <Postflop />}
        {tab === 'equity' && <Equity preset={equityPreset} />}
        {tab === 'rules' && <Rules />}
      </main>
    </div>
  );
}
