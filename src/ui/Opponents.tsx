import { useEffect, useMemo, useState } from 'react';
import { adviceFor, loadNotes, OppNote, saveNotes, Style, STYLES, TAGS } from '../opponents/notes';

/*
 * Notes on the people you play with, made to be used on a phone at the table:
 * pick a style and a few tags, and the page tells you how to adjust against that player.
 */

const styleOf = (id: Style) => STYLES.find((s) => s.id === id)!;
const dateText = (t: number) => {
  const d = new Date(t);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
};
const newId = () => `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export default function Opponents() {
  const [notes, setNotes] = useState<OppNote[]>(loadNotes);
  const [editing, setEditing] = useState<OppNote | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    const on = () => setNotes(loadNotes());
    window.addEventListener('poker-notes', on);
    return () => window.removeEventListener('poker-notes', on);
  }, []);

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    const list = [...notes].sort((a, b) => b.updated - a.updated);
    return k ? list.filter((n) => `${n.name} ${n.text}`.toLowerCase().includes(k)) : list;
  }, [notes, q]);

  const save = (n: OppNote) => {
    const next = notes.some((x) => x.id === n.id) ? notes.map((x) => (x.id === n.id ? n : x)) : [...notes, n];
    saveNotes(next);
    setNotes(next);
    setEditing(null);
    setOpenId(n.id);
  };
  const remove = (id: string) => {
    const next = notes.filter((x) => x.id !== id);
    saveNotes(next);
    setNotes(next);
    setOpenId(null);
  };

  return (
    <div className="opponents">
      <div className="opp-main">
        <section className="panel opp-head">
          <div>
            <h2>对手笔记</h2>
            <p className="muted">给常一起打的人记下打法，下次坐到一桌，点开就知道怎么针对他。开了同步的话，手机和电脑都能看到。</p>
          </div>
          <div className="opp-tools">
            {notes.length > 4 && (
              <input className="opp-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜名字或备注" aria-label="搜索对手" />
            )}
            <button className="primary" onClick={() => { setEditing({ id: newId(), name: '', style: 'unknown', tags: [], text: '', updated: 0 }); setOpenId(null); }}>
              新建笔记
            </button>
          </div>
        </section>

        {editing && <Editor note={editing} onSave={save} onCancel={() => setEditing(null)} />}

        {notes.length === 0 && !editing ? (
          <section className="panel opp-empty">
            <p>还没有笔记。从你最常遇到的两三个人开始：他爱不爱 Limp？是不是什么都跟？摊牌时亮过什么牌？</p>
          </section>
        ) : (
          <ul className="opp-list">
            {shown.map((n) => {
              const s = styleOf(n.style);
              const open = openId === n.id;
              return (
                <li key={n.id} className={`panel opp-card ${open ? 'open' : ''}`}>
                  <button className="opp-card-head" aria-expanded={open} onClick={() => setOpenId(open ? null : n.id)}>
                    <span className="opp-name">{n.name}</span>
                    <span className={`opp-style st-${n.style}`}>{s.name}</span>
                    <span className="muted opp-date">{dateText(n.updated)}</span>
                  </button>
                  {n.tags.length > 0 && (
                    <div className="opp-tags">{n.tags.map((t) => <span key={t} className="opp-tag">{TAGS.find((x) => x.id === t)?.name}</span>)}</div>
                  )}
                  {n.text && <p className={`opp-text ${open ? '' : 'clamp'}`}>{n.text}</p>}
                  {open && (
                    <>
                      <div className="opp-advice">
                        <div className="why-title">怎么针对他</div>
                        <ul>{adviceFor(n).map((a) => <li key={a}>{a}</li>)}</ul>
                      </div>
                      <div className="opp-actions">
                        <button onClick={() => { setEditing(n); setOpenId(null); }}>编辑</button>
                        <DeleteButton onConfirm={() => remove(n.id)} />
                      </div>
                    </>
                  )}
                </li>
              );
            })}
            {shown.length === 0 && <li className="muted">没有找到「{q}」。</li>}
          </ul>
        )}
      </div>

      <aside className="panel opp-guide">
        <h3>常见对手怎么打</h3>
        {STYLES.filter((s) => s.id !== 'unknown').map((s) => (
          <details key={s.id}>
            <summary><b>{s.name}</b><span className="muted">{s.short}</span></summary>
            <ul>{s.advice.map((a) => <li key={a}>{a}</li>)}</ul>
          </details>
        ))}
      </aside>
    </div>
  );
}

function DeleteButton({ onConfirm }: { onConfirm: () => void }) {
  const [ask, setAsk] = useState(false);
  return ask ? (
    <span className="opp-confirm">
      删除这条笔记？
      <button className="link danger-link" onClick={onConfirm}>删除</button>
      <button className="link" onClick={() => setAsk(false)}>取消</button>
    </span>
  ) : (
    <button className="link danger-link" onClick={() => setAsk(true)}>删除</button>
  );
}

function Editor({ note, onSave, onCancel }: { note: OppNote; onSave: (n: OppNote) => void; onCancel: () => void }) {
  const [n, setN] = useState(note);
  const isNew = !note.updated;
  const toggleTag = (t: string) => setN({ ...n, tags: n.tags.includes(t) ? n.tags.filter((x) => x !== t) : [...n.tags, t] });
  return (
    <form
      className="panel opp-editor"
      onSubmit={(e) => { e.preventDefault(); if (n.name.trim()) onSave({ ...n, name: n.name.trim(), text: n.text.trim(), updated: Date.now() }); }}
    >
      <h3>{isNew ? '新建笔记' : `编辑：${note.name}`}</h3>
      <label className="opp-field">
        <span>名字或外号</span>
        <input value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} placeholder="比如：老王、戴帽子的" autoFocus required maxLength={30} />
      </label>
      <fieldset className="opp-field">
        <legend>主要打法</legend>
        <div className="chips">
          {STYLES.map((s) => (
            <button type="button" key={s.id} className={`chip ${n.style === s.id ? 'active' : ''}`} aria-pressed={n.style === s.id} onClick={() => setN({ ...n, style: s.id })} title={s.short}>
              {s.name}
            </button>
          ))}
        </div>
        <span className="muted opp-hint">{styleOf(n.style).short}</span>
      </fieldset>
      <fieldset className="opp-field">
        <legend>特点（可多选）</legend>
        <div className="chips">
          {TAGS.map((t) => (
            <button type="button" key={t.id} className={`chip ${n.tags.includes(t.id) ? 'active' : ''}`} aria-pressed={n.tags.includes(t.id)} onClick={() => toggleTag(t.id)}>
              {t.name}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="opp-field">
        <span>备注</span>
        <textarea value={n.text} onChange={(e) => setN({ ...n, text: e.target.value })} rows={3} maxLength={500} placeholder="比如：用 K7o 跟到 River 摊牌；输了以后会连续全下" />
      </label>
      <div className="opp-actions">
        <button className="primary" type="submit" disabled={!n.name.trim()}>保存</button>
        <button type="button" onClick={onCancel}>取消</button>
      </div>
    </form>
  );
}
