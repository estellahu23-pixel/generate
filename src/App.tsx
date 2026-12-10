import { useCallback, useEffect, useState } from 'react';
import History from './ui/History';
import PlayTable from './ui/PlayTable';
import Equity, { EquityPreset } from './ui/Equity';
import Postflop from './ui/Postflop';
import Ranges, { RangeFocus } from './ui/Ranges';
import Rules from './ui/Rules';
import Opponents from './ui/Opponents';
import Sessions from './ui/Sessions';
import Today, { markVisited } from './ui/Today';
import SyncButton from './ui/Sync';
import { SYNC_AVAILABLE } from './sync/sync';

declare const __SINGLE_FILE__: boolean;

type Tab = 'today' | 'play' | 'history' | 'sessions' | 'opponents' | 'ranges' | 'postflop' | 'equity' | 'rules';
const TABS: Tab[] = ['today', 'play', 'history', 'sessions', 'opponents', 'ranges', 'postflop', 'equity', 'rules'];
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
  const install = useInstallPrompt();
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const [focus, setFocus] = useState<RangeFocus | null>(null);
  const [equityPreset, setEquityPreset] = useState<EquityPreset | null>(null);
  const openEquity = useCallback((p: EquityPreset) => {
    setEquityPreset(p);
    setTab('equity');
  }, []);
  const [rulesAt, setRulesAt] = useState<{ id: string; n: number } | null>(null);
  const openGuide = useCallback((id: string) => {
    setRulesAt((a) => ({ id, n: (a?.n ?? 0) + 1 }));
    setTab('rules');
  }, []);
  const openPostflop = useCallback(() => setTab('postflop'), []);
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
          <button className={tab === 'sessions' ? 'active' : ''} onClick={() => setTab('sessions')}>线下记账</button>
          <button className={tab === 'opponents' ? 'active' : ''} onClick={() => setTab('opponents')}>对手笔记</button>
          <button className={tab === 'ranges' ? 'active' : ''} onClick={() => setTab('ranges')}>GTO 范围</button>
          <button className={tab === 'postflop' ? 'active' : ''} onClick={() => setTab('postflop')}>翻后训练</button>
          <button className={tab === 'equity' ? 'active' : ''} onClick={() => setTab('equity')}>胜率计算</button>
          <button className={tab === 'rules' ? 'active' : ''} onClick={() => setTab('rules')}>规则与术语</button>
        </nav>
        <div className="head-actions">
        {install && (
          <button className="install" onClick={install} title="在桌面（或开始菜单 / 启动台）放一个图标，像普通软件一样单独打开">
            安装到桌面
          </button>
        )}
        {SYNC_AVAILABLE && <SyncButton />}
        {!__SINGLE_FILE__ && (
          <a className="download" href="./poker.html" download title="下载后双击即可离线打开（记录保存在打开它的浏览器里）">
            下载离线版
          </a>
        )}
        </div>
      </header>
      <main>
        {/* Keep the table mounted so a hand in progress survives switching tabs. */}
        <div hidden={tab !== 'play'}><PlayTable onHandSaved={bump} onOpenRange={openRange} /></div>
        {tab === 'today' && <Today onGo={setTab} onLearn={openGuide} />}
        {tab === 'history' && <History version={version} onChange={bump} onOpenEquity={openEquity} onOpenRange={openRange} />}
        {tab === 'sessions' && <Sessions />}
        {tab === 'opponents' && <Opponents />}
        {tab === 'ranges' && <Ranges focus={focus} onLearn={openGuide} />}
        {tab === 'postflop' && <Postflop onLearn={openGuide} />}
        {tab === 'equity' && <Equity preset={equityPreset} />}
        {tab === 'rules' && <Rules at={rulesAt} onPractice={openPostflop} onOpenRange={openRange} />}
      </main>
    </div>
  );
}

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

/** Chrome / Edge offer to install the site as an app; returns a click handler while that offer is available. */
function useInstallPrompt(): (() => void) | null {
  const [ev, setEv] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setEv(e as InstallEvent); };
    const onInstalled = () => setEv(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);
  if (!ev) return null;
  return () => { ev.prompt(); ev.userChoice.finally(() => setEv(null)); };
}
