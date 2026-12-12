import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  addDoc, arrayUnion, collection, deleteDoc, doc, getDoc, onSnapshot,
  query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { auth, db, provider } from './firebase';

const plain = (e) => ({
  'permission-denied': 'You don’t have access to that list. Ask for a fresh invite link, or check that the Firestore rules are published.',
  unavailable: 'Can’t reach the server right now. Changes will sync when you’re back online.',
  'auth/unauthorized-domain': 'This site’s address isn’t approved for sign-in. In Firebase, add it under Authentication › Settings › Authorized domains.',
  'auth/popup-closed-by-user': 'The sign-in window closed before you finished. Try signing in again.',
  'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.',
}[e?.code] || e?.message || 'Something went wrong. Try again.');
const firstName = (n = '') => n.split(' ')[0] || 'Guest';

export default function App() {
  const [user, setUser] = useState(undefined);
  const [lists, setLists] = useState([]);
  const [listId, setListId] = useState(null);
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const [freshId, setFreshId] = useState(null);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, 'lists'), where('members', 'array-contains', user.uid)),
      (s) => setLists(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name))),
      (e) => setNotice(plain(e))
    );
  }, [user]);

  // Invite links look like  #join=<listId>
  useEffect(() => {
    const m = location.hash.match(/join=([\w-]+)/);
    if (!user || !m) return;
    (async () => {
      try {
        const ref = doc(db, 'lists', m[1]);
        if (!(await getDoc(ref)).exists()) throw new Error('That invite link doesn’t match a list.');
        await updateDoc(ref, { members: arrayUnion(user.uid), [`names.${user.uid}`]: firstName(user.displayName) });
        setListId(m[1]);
      } catch (e) { setNotice(plain(e)); }
      history.replaceState(null, '', location.pathname);
    })();
  }, [user]);

  const createList = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const ref = await addDoc(collection(db, 'lists'), {
      name: name.trim(), members: [user.uid], names: { [user.uid]: firstName(user.displayName) }, created: serverTimestamp(),
    });
    setName(''); setFreshId(ref.id); setListId(ref.id);
  };

  if (user === undefined) return <p className="center">Loading…</p>;
  if (!user) return (
    <main className="signin tag">
      <h1>Packing lists</h1>
      <p>Packing lists you can check off together, one item at a time.</p>
      <button className="big" onClick={() => signInWithPopup(auth, provider).catch((e) => setNotice(plain(e)))}>Sign in with Google</button>
      {notice && <p className="err">{notice}</p>}
    </main>
  );

  const current = lists.find((l) => l.id === listId) || null;
  return (
    <div className="app">
      <aside>
        <h1>Packing lists</h1>
        <nav aria-label="Your lists">
          {lists.map((l) => (
            <button key={l.id} className={l.id === listId ? 'on' : ''} onClick={() => setListId(l.id)}>{l.name}</button>
          ))}
        </nav>
        <form onSubmit={createList}>
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" placeholder="New list name" aria-label="New list name" />
          <button>Create list</button>
        </form>
        <button className="quiet" onClick={() => signOut(auth)}>Sign out ({firstName(user.displayName)})</button>
      </aside>
      <main>
        {notice && <p className="err" role="alert">{notice} <button className="quiet" onClick={() => setNotice('')}>Dismiss</button></p>}
        {current
          ? <List key={current.id} list={current} user={user} onNotice={setNotice} onDeleted={() => setListId(null)} startEditing={freshId === current.id} />
          : <p className="empty">{lists.length ? 'Pick a list on the left.' : 'Create your first list on the left, then send the invite link to your partner.'}</p>}
      </main>
    </div>
  );
}

function List({ list, user, onNotice, onDeleted, startEditing }) {
  const [items, setItems] = useState([]);
  const [text, setText] = useState('');
  const [zone, setZone] = useState('');
  const [mine, setMine] = useState(false);
  const [focus, setFocus] = useState(false);
  const [editing, setEditing] = useState(!!startEditing);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState(null);
  const ref = (id) => doc(db, 'lists', list.id, 'items', id);

  useEffect(() => onSnapshot(
    collection(db, 'lists', list.id, 'items'),
    (s) => setItems(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.t - b.t)),
    (e) => {
      // After someone deletes this list, the rules can no longer vouch for its items: only report if it still exists.
      if (e.code !== 'permission-denied') return onNotice(plain(e));
      getDoc(doc(db, 'lists', list.id)).then((d) => d.exists() && onNotice(plain(e))).catch(() => onNotice(plain(e)));
    }
  ), [list.id]);

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

  const add = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    addDoc(collection(db, 'lists', list.id, 'items'), {
      text: text.trim(), zone: zone.trim(), assignee: 'either', done: false, pin: false, t: Date.now(),
    }).catch((e2) => onNotice(plain(e2)));
    setText('');
  };
  const patch = (id, data) => updateDoc(ref(id), data).catch((e) => onNotice(plain(e)));
  const removeItem = async (i) => {
    try { await deleteDoc(ref(i.id)); const { id, ...data } = i; setUndo({ id, data }); }
    catch (e) { onNotice(plain(e)); }
  };
  const restore = () => { setDoc(ref(undo.id), undo.data).catch((e) => onNotice(plain(e))); setUndo(null); };
  // Batches are capped at 10 because each item write costs one rules lookup and Firestore allows 20 per batch.
  const inBatches = async (refs, apply) => {
    for (let k = 0; k < refs.length; k += 10) {
      const b = writeBatch(db);
      refs.slice(k, k + 10).forEach((r) => apply(b, r));
      await b.commit();
    }
  };
  const resetRun = async () => {
    try { await inBatches(items.filter((i) => i.done).map((i) => ref(i.id)), (b, r) => b.update(r, { done: false })); }
    catch (e) { onNotice(plain(e)); }
  };
  const removeList = async () => {
    setBusy(true);
    try {
      await inBatches(items.map((i) => ref(i.id)), (b, r) => b.delete(r)); // items first: the rules need the list to exist
      await deleteDoc(doc(db, 'lists', list.id));
      onDeleted();
    } catch (e) { onNotice(plain(e)); setBusy(false); }
  };
  const invite = async () => {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}#join=${list.id}`);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  const stopEditing = () => { setEditing(false); setConfirming(false); };

  const mem = list.members;
  const visible = items.filter((i) => editing || !mine || i.assignee === 'either' || i.assignee === user.uid);
  const done = visible.filter((i) => i.done).length;
  const zones = [...new Set(visible.filter((i) => !i.pin).map((i) => i.zone || 'Anywhere'))];
  const zoneNames = [...new Set(items.map((i) => i.zone).filter(Boolean))];
  const todo = [...visible.filter((i) => !i.done && !i.pin), ...visible.filter((i) => !i.done && i.pin)];

  if (focus) return <Focus todo={todo} mem={mem} names={list.names} onDone={(i) => patch(i.id, { done: true })} exit={() => setFocus(false)} />;

  const packRow = (i) => {
    const k = mem.indexOf(i.assignee);
    return (
      <li key={i.id} className={i.done ? 'done' : ''}>
        <label className="row">
          <input type="checkbox" checked={i.done} onChange={() => patch(i.id, { done: !i.done })} aria-label={`Packed: ${i.text}`} />
          <span className="txt">{i.text}</span>
          {k >= 0 && <span className={`chip p${k}`}>{list.names?.[i.assignee] || 'Member'}</span>}
        </label>
      </li>
    );
  };
  const editRow = (i) => (
    <li key={i.id} className={i.done ? 'done' : ''}>
      <span className="txt">{i.text}</span>
      <select value={i.assignee} onChange={(e) => patch(i.id, { assignee: e.target.value })} aria-label={`Who packs ${i.text}`}
        className={i.assignee === 'either' ? '' : `p${mem.indexOf(i.assignee)}`}>
        <option value="either">Either</option>
        {mem.map((u) => <option key={u} value={u}>{list.names?.[u] || 'Member'}</option>)}
      </select>
      <button className={`icon ${i.pin ? 'pinned' : ''}`} onClick={() => patch(i.id, { pin: !i.pin })} aria-pressed={i.pin} aria-label={`Last out the door: ${i.text}`} title="Last out the door">★</button>
      <button className="icon" onClick={() => removeItem(i)} title="Delete item" aria-label={`Delete ${i.text}`}>✕</button>
    </li>
  );
  const row = editing ? editRow : packRow;

  return (
    <>
      <header>
        <h2>{list.name}</h2>
        <p className="who">{mem.map((u, k) => <span key={u} className={`chip p${k}`}>{list.names?.[u] || 'Member'}</span>)}</p>
        <div className="bar" role="progressbar" aria-valuenow={done} aria-valuemax={visible.length}><i style={{ width: visible.length ? `${(done / visible.length) * 100}%` : 0 }} /></div>
        <p className="count">{done} of {visible.length} packed</p>
        <div className="actions">
          {editing ? (
            <>
              <button className="big" onClick={stopEditing}>Done editing</button>
              <button onClick={resetRun}>Uncheck everything</button>
              <button onClick={invite}>{copied ? 'Link copied' : 'Copy invite link'}</button>
              <button className="quiet warn" onClick={() => setConfirming(true)}>Delete list</button>
            </>
          ) : (
            <>
              <button className="big" onClick={() => setFocus(true)} disabled={!todo.length}>Start focus mode</button>
              <button className={mine ? 'on' : ''} onClick={() => setMine(!mine)} aria-pressed={mine}>Just my items</button>
              <button onClick={() => setEditing(true)}>Edit list</button>
            </>
          )}
        </div>
      </header>

      {editing && confirming && (
        <div className="confirm" role="group" aria-label="Confirm deleting this list">
          <p>Delete “{list.name}”{items.length ? ` and its ${items.length} item${items.length === 1 ? '' : 's'}` : ''} for everyone on this list? This can’t be undone.</p>
          <div className="actions">
            <button className="danger" onClick={removeList} disabled={busy}>{busy ? 'Deleting…' : 'Delete list'}</button>
            <button onClick={() => setConfirming(false)} disabled={busy} autoFocus>Keep list</button>
          </div>
        </div>
      )}

      {editing && (
        <form className="add" onSubmit={add}>
          <input value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" placeholder="Add an item" aria-label="Item" />
          <input value={zone} onChange={(e) => setZone(e.target.value)} list="zones" autoComplete="off" placeholder="Where is it? (bathroom, car…)" aria-label="Zone" />
          <datalist id="zones">{zoneNames.map((z) => <option key={z} value={z} />)}</datalist>
          <button>Add item</button>
        </form>
      )}

      {!items.length && (editing
        ? <p className="empty">Nothing here yet. Add items in the order you’d walk through the house.</p>
        : <p className="empty">Nothing on this list yet. <button onClick={() => setEditing(true)}>Add items</button></p>)}
      {zones.map((z) => (
        <section key={z} className={editing ? 'editing' : ''}>
          <h3>{z}</h3>
          <ul>{visible.filter((i) => !i.pin && (i.zone || 'Anywhere') === z).map(row)}</ul>
        </section>
      ))}
      {visible.some((i) => i.pin) && (
        <section className={`last${editing ? ' editing' : ''}`}>
          <h3>Last out the door</h3>
          <ul>{visible.filter((i) => i.pin).map(row)}</ul>
        </section>
      )}

      {undo && (
        <div className="toast" role="status">
          <span>Deleted “{undo.data.text}”.</span>
          <button onClick={restore}>Undo</button>
        </div>
      )}
    </>
  );
}

function Focus({ todo, mem, names, onDone, exit }) {
  const [skip, setSkip] = useState(0);
  if (!todo.length) return (
    <div className="tag"><h2>All packed.</h2><button className="big" onClick={exit}>Back to the list</button></div>
  );
  const i = todo[skip % todo.length];
  const k = mem.indexOf(i.assignee);
  return (
    <div className="tag">
      <p className="where">{i.pin ? 'Last out the door' : i.zone || 'Anywhere'}{k >= 0 && <span className={`chip p${k}`}>{names?.[i.assignee]}</span>}</p>
      <h2>{i.text}</h2>
      <div className="actions">
        <button className="big" onClick={() => onDone(i)}>Packed it</button>
        {todo.length > 1 && <button onClick={() => setSkip(skip + 1)}>Later</button>}
        <button className="quiet" onClick={exit}>Leave focus mode</button>
      </div>
      <p className="count">{todo.length} left</p>
    </div>
  );
}
