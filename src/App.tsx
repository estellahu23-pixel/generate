import { useCallback, useState } from 'react';
import History from './ui/History';
import PlayTable from './ui/PlayTable';
import Rules from './ui/Rules';

declare const __SINGLE_FILE__: boolean;

type Tab = 'play' | 'history' | 'rules';

export default function App() {
  const [tab, setTab] = useState<Tab>('play');
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  return (
    <div className="app">
      <header>
        <div className="logo">♠ 德州扑克练习室</div>
        <nav>
          <button className={tab === 'play' ? 'active' : ''} onClick={() => setTab('play')}>牌桌</button>
          <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>手牌记录</button>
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
        <div hidden={tab !== 'play'}><PlayTable onHandSaved={bump} /></div>
        {tab === 'history' && <History version={version} onChange={bump} />}
        {tab === 'rules' && <Rules />}
      </main>
    </div>
  );
}
