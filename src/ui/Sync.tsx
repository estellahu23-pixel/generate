import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  codeFromHash, codeHasData, disable, enable, getState, joinLink, loadCfg, localSummary, newCode, parseCode, subscribe, syncNow,
} from '../sync/sync';

const LABEL = { off: '同步', syncing: '同步中…', ok: '已同步', error: '同步出错' } as const;

const timeText = (t: number | null) => {
  if (!t) return '';
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Header button plus the sync dialog. */
export default function SyncButton() {
  const s = useSyncExternalStore(subscribe, getState);
  const [open, setOpen] = useState(false);
  const [prefill, setPrefill] = useState<string | null>(null);

  // A link like …/#sync=XXXX-… opens the dialog ready to join.
  useEffect(() => {
    const check = () => {
      const c = codeFromHash();
      if (!c) return;
      history.replaceState(null, '', location.pathname + location.search);
      if (loadCfg()?.code !== c) { setPrefill(c); setOpen(true); }
    };
    check();
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, []);

  return (
    <>
      <button className={`sync-btn st-${s.status}`} onClick={() => setOpen(true)} title="在电脑、手机等设备之间同步练习记录">
        <span className="sync-dot" aria-hidden="true" />
        {LABEL[s.status]}
      </button>
      {open && <SyncDialog prefill={prefill} onClose={() => { setOpen(false); setPrefill(null); }} />}
    </>
  );
}

function SyncDialog({ prefill, onClose }: { prefill: string | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const s = useSyncExternalStore(subscribe, getState);
  const cfg = loadCfg();
  const [view, setView] = useState<'start' | 'join'>(prefill ? 'join' : 'start');
  const [created, setCreated] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="sync-dialog"
      aria-labelledby="sync-title"
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="sync-body">
        <div className="sync-head">
          <h2 id="sync-title">多设备同步</h2>
          <button className="link" onClick={onClose} aria-label="关闭">关闭</button>
        </div>

        {cfg ? (
          created === cfg.code
            ? <Created code={cfg.code} onDone={() => setCreated(null)} />
            : <On code={cfg.code} />
        ) : view === 'join' ? (
          <Join prefill={prefill} onBack={() => setView('start')} />
        ) : (
          <>
            <p>
              开启后，手牌记录、练习记录、复习卡和学习进度会在你的电脑、手机等设备之间自动同步。
              每台设备输入同一个「同步码」就行，不需要注册账号。
            </p>
            <ul className="sync-points">
              <li>数据在你的浏览器里先加密再上传，服务器只存密文，看不到内容，也看不到同步码。</li>
              <li>两台设备都练过的记录会合并，不会互相覆盖。</li>
            </ul>
            <div className="sync-actions">
              <button
                className="primary"
                disabled={s.status === 'syncing'}
                onClick={async () => { const c = newCode(); setCreated(c); await enable(c); }}
              >
                开启同步（第一台设备）
              </button>
              <button onClick={() => setView('join')}>我已经有同步码</button>
            </div>
          </>
        )}

        {s.status === 'error' && s.error && <p className="sync-error" role="alert">{s.error}</p>}
      </div>
    </dialog>
  );
}

function CodeBox({ code, hidden }: { code: string; hidden?: boolean }) {
  return <div className="sync-code" aria-label="同步码">{hidden ? `${code.slice(0, 4)}-••••-••••-••••` : code}</div>;
}

function CopyButtons({ code }: { code: string }) {
  const [done, setDone] = useState<string | null>(null);
  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setDone(what); setTimeout(() => setDone(null), 1500); } catch { /* clipboard blocked */ }
  };
  return (
    <div className="sync-actions">
      <button onClick={() => copy('code', code)}>{done === 'code' ? '已复制' : '复制同步码'}</button>
      <button onClick={() => copy('link', joinLink(code))}>{done === 'link' ? '已复制' : '复制加入链接'}</button>
    </div>
  );
}

function Created({ code, onDone }: { code: string; onDone: () => void }) {
  const s = useSyncExternalStore(subscribe, getState);
  return (
    <>
      <p>{s.status === 'error' ? '同步码已经生成并保存在这台设备上。服务器准备好以后会自动开始同步，不用重新生成：' : '同步已开启。这是你的同步码：'}</p>
      <CodeBox code={code} />
      <CopyButtons code={code} />
      <ol className="sync-steps">
        <li>在手机或另一台电脑打开这个网站，点右上角「同步」→「我已经有同步码」，输入上面的码。</li>
        <li>或者把「加入链接」发给自己（微信文件传输助手、备忘录都行），在另一台设备上打开它。</li>
      </ol>
      <p className="muted">同步码相当于密码：有它的人就能读到你的记录，别发给别人。最好存一份，丢了找不回（本机的数据不受影响）。</p>
      <div className="sync-actions"><button className="primary" onClick={onDone}>好了</button></div>
    </>
  );
}

function Join({ prefill, onBack }: { prefill: string | null; onBack: () => void }) {
  const [text, setText] = useState(prefill ?? '');
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [empty, setEmpty] = useState<string | null>(null); // code that has nothing on the server yet
  const submit = async () => {
    const c = parseCode(text);
    if (!c) { setBad(true); return; }
    setBusy(true);
    // A code with no data behind it is usually a typo: one wrong letter is still a valid code.
    if (empty !== c && (await codeHasData(c)) === false) { setEmpty(c); setBusy(false); return; }
    await enable(c);
    setBusy(false);
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label className="sync-label" htmlFor="sync-code-input">输入另一台设备上的同步码</label>
      <input
        id="sync-code-input"
        className="sync-input"
        value={text}
        onChange={(e) => { setText(e.target.value); setBad(false); setEmpty(null); }}
        placeholder="XXXX-XXXX-XXXX-XXXX"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        aria-invalid={bad}
        aria-describedby="sync-code-help"
      />
      <p id="sync-code-help" className={bad || empty ? 'sync-error' : 'muted'}>
        {bad
          ? '同步码是 16 位字母和数字，请检查一下。'
          : empty
            ? '服务器上没有这个同步码的记录，可能输错了一个字母（比如 X 和 K）。请和另一台设备上的码逐个对一下，或者用「复制加入链接」免得手打。确定没错的话再点一次「连接」。'
            : '这台设备上已有的记录会和另一台的合并，不会丢。'}
      </p>
      <div className="sync-actions">
        <button className="primary" type="submit" disabled={busy || !text.trim()}>{busy ? '连接中…' : empty ? '确定没错，连接' : '连接'}</button>
        <button type="button" onClick={onBack}>返回</button>
      </div>
    </form>
  );
}

function Summary() {
  const s = useSyncExternalStore(subscribe, getState); // refresh after each sync
  const x = localSummary();
  const row = (c: { hands: number; answers: number; cards: number }) => <><b>{c.hands}</b> 手牌 · <b>{c.answers}</b> 道题 · <b>{c.cards}</b> 张复习卡</>;
  const srv = s.server;
  const match = srv && srv.hands === x.hands && srv.answers === x.answers && srv.cards === x.cards;
  return (
    <div className="sync-summary">
      {match ? (
        <div>和服务器一致：{row(x)}</div>
      ) : (
        <>
          <div>这台设备：{row(x)}</div>
          <div>服务器上：{srv ? row(srv) : '还没同步成功过'}</div>
        </>
      )}
    </div>
  );
}

function On({ code }: { code: string }) {
  const s = useSyncExternalStore(subscribe, getState);
  const [show, setShow] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  return (
    <>
      <p className="sync-status">
        {s.status === 'syncing' ? '正在同步…' : s.status === 'error' ? '上次同步没有成功。' : `已同步${s.at ? `（${timeText(s.at)}）` : ''}。`}
        保存记录后几秒内会自动上传，回到这个页面时会自动拉取其他设备的新记录。
      </p>
      <Summary />
      <div className="sync-code-row">
        <CodeBox code={code} hidden={!show} />
        <button className="link" onClick={() => setShow(!show)}>{show ? '隐藏' : '显示'}</button>
      </div>
      <CopyButtons code={code} />
      <div className="sync-actions">
        <button className="primary" onClick={() => syncNow()} disabled={s.status === 'syncing'}>立即同步</button>
      </div>
      <div className="sync-off">
        {confirmOff ? (
          <>
            <span>这台设备停止同步？本机的记录会保留，其他设备不受影响。</span>
            <button className="link danger-link" onClick={() => disable()}>确定关闭</button>
            <button className="link" onClick={() => setConfirmOff(false)}>取消</button>
          </>
        ) : (
          <button className="link danger-link" onClick={() => setConfirmOff(true)}>在这台设备关闭同步</button>
        )}
      </div>
    </>
  );
}
