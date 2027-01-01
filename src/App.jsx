import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  addDoc, arrayUnion, collection, deleteDoc, doc, getDoc, onSnapshot,
  query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, pointerWithin, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { auth, db, provider } from './firebase';
import { BLANK, groupName, groupOf, groupOrder, metaTags, placeT, renumber, layoutColumns, copyName } from './order';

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
  const [duplicate, setDuplicate] = useState(null); // { id, from } right after duplicating a list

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
          ? <List key={current.id} list={current} user={user} onNotice={setNotice} onDeleted={() => setListId(null)} startEditing={freshId === current.id}
              copyOf={duplicate?.id === current.id ? duplicate.from : null}
              takenNames={lists.map((l) => l.name)}
              onOpened={() => { setFreshId(null); setDuplicate(null); }}
              onDuplicated={(id, from) => { setFreshId(id); setDuplicate({ id, from }); setListId(id); }} />
          : <p className="empty">{lists.length ? 'Pick a list on the left.' : 'Create your first list on the left, then send the invite link to your partner.'}</p>}
      </main>
    </div>
  );
}

function List({ list, user, onNotice, onDeleted, startEditing, copyOf, takenNames, onOpened, onDuplicated }) {
  const [items, setItems] = useState([]);
  const [text, setText] = useState('');
  const [zone, setZone] = useState('');
  const [category, setCategory] = useState('');
  const [focus, setFocus] = useState(false);
  const [editing, setEditing] = useState(!!startEditing);
  const [madeFrom] = useState(copyOf);
  const [renaming, setRenaming] = useState(!!copyOf); // a new duplicate opens with its name ready to change
  const [newName, setNewName] = useState(list.name);
  useEffect(() => { if (startEditing) onOpened(); }, []); // "just created" applies to this first opening only
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState(null);
  const [dragId, setDragId] = useState(null);
  // View settings are personal and remembered on this device.
  const recall = (key, ok, fallback) => { try { const v = localStorage.getItem(`${key}:${user.uid}`); return ok(v) ? v : fallback; } catch { return fallback; } };
  const remember = (key, v) => { try { localStorage.setItem(`${key}:${user.uid}`, String(v)); } catch { /* private mode: just don't remember */ } };
  const [cols, setCols] = useState(() => Number(recall('cols', (v) => ['1', '2', '3'].includes(v), '1')));
  const [mode, setMode] = useState(() => recall('group', (v) => v === 'category', 'zone'));
  const pickCols = (n) => { setCols(n); remember('cols', n); };
  const pickMode = (m) => { setMode(m); remember('group', m); };
  const [hide, setHide] = useState(() => recall('hide', (v) => v === '1', '0') === '1');
  const pickHide = (v) => { setHide(v); remember('hide', v ? '1' : '0'); };
  const [mine, setMine] = useState(() => recall('mine', (v) => v === '1', '0') === '1');
  const pickMine = (v) => { setMine(v); remember('mine', v ? '1' : '0'); };
  const [split, setSplit] = useState(() => recall('split', (v) => v === '1', '0') === '1'); // off by default
  const pickSplit = (v) => { setSplit(v); remember('split', v ? '1' : '0'); };
  // How many columns actually fit: the chosen number is a maximum, narrower screens get fewer.
  const [zonesEl, setZonesEl] = useState(null);
  const [zonesW, setZonesW] = useState(() => Math.max(0, (typeof window === 'undefined' ? 1200 : window.innerWidth) - 360));
  // Picking more columns widens the page; measure right after that, before painting, so no in-between layout shows.
  useLayoutEffect(() => { if (zonesEl) setZonesW(zonesEl.getBoundingClientRect().width); }, [zonesEl, cols]);
  useEffect(() => {
    if (!zonesEl || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setZonesW(e.contentRect.width));
    ro.observe(zonesEl);
    return () => ro.disconnect();
  }, [zonesEl]);
  const [justPacked, setJustPacked] = useState(null);
  const [resetUndo, setResetUndo] = useState(null);
  const [splitUndo, setSplitUndo] = useState(null);
  const field = mode; // the item field the current grouping reads and writes: 'zone' or 'category'
  const orderKey = mode === 'category' ? 'categories' : 'zones';
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const listRef = doc(db, 'lists', list.id);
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
    if (!splitUndo) return;
    const t = setTimeout(() => setSplitUndo(null), 6000);
    return () => clearTimeout(t);
  }, [splitUndo]);

  useEffect(() => {
    if (!resetUndo) return;
    const t = setTimeout(() => setResetUndo(null), 6000);
    return () => clearTimeout(t);
  }, [resetUndo]);

  useEffect(() => {
    if (!justPacked) return;
    const t = setTimeout(() => setJustPacked(null), 6000);
    return () => clearTimeout(t);
  }, [justPacked]);

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);

  // A location or category used for the first time goes to the end of its saved order.
  const rememberGroups = (vals) => {
    const upd = {};
    for (const [f, key] of [['zone', 'zones'], ['category', 'categories']]) {
      if (!(f in vals)) continue;
      const name = vals[f] || BLANK[f];
      const order = groupOrder(list[key], items, f);
      if (!order.includes(name)) upd[key] = [...order, name];
    }
    if (Object.keys(upd).length) updateDoc(listRef, upd).catch((e) => onNotice(plain(e)));
  };
  const add = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    const vals = { zone: zone.trim(), category: category.trim() };
    addDoc(collection(db, 'lists', list.id, 'items'), {
      text: text.trim(), ...vals, assignee: 'either', done: false, pin: false, t: Date.now(),
    }).catch((e2) => onNotice(plain(e2)));
    rememberGroups(vals);
    setText('');
  };
  const patch = (id, data) => updateDoc(ref(id), data).catch((e) => onNotice(plain(e)));
  const setAttr = (i, f, raw) => {
    const v = raw.trim();
    if (v === (i[f] || '')) return;
    patch(i.id, { [f]: v });
    rememberGroups({ [f]: v });
  };
  const moveGroup = (g, dir) => {
    const order = groupOrder(list[orderKey], items, mode);
    const k = order.indexOf(g), j = k + dir;
    if (k < 0 || j < 0 || j >= order.length) return;
    [order[k], order[j]] = [order[j], order[k]];
    updateDoc(listRef, { [orderKey]: order }).catch((e) => onNotice(plain(e)));
  };
  const labelOf = (id) => items.find((i) => i.id === id)?.text || 'item';
  const groupLabel = (g) => (g === 'pin' ? 'Last out the door' : String(g).slice(2));
  const announcements = {
    onDragStart: ({ active }) => `Picked up ${labelOf(active.id)}.`,
    onDragOver: ({ active, over }) => (over
      ? `${labelOf(active.id)} is over ${over.data.current?.type === 'item' ? labelOf(over.id) : `the ${groupLabel(over.data.current?.group)} section`}.`
      : `${labelOf(active.id)} is not over a drop area.`),
    onDragEnd: ({ active }) => `Dropped ${labelOf(active.id)}.`,
    onDragCancel: ({ active }) => `Moving ${labelOf(active.id)} was cancelled.`,
  };
  const onDragEnd = ({ active, over }) => {
    setDragId(null);
    if (!over || over.id === active.id) return;
    const item = items.find((i) => i.id === active.id);
    const group = over.data.current?.group;
    if (!item || !group) return;
    const rest = items.filter((i) => i.id !== item.id && groupOf(i, mode) === group);
    let idx = rest.length; // dropped on a section: go to the end
    if (over.data.current.type === 'item') {
      let after;
      if (groupOf(item, mode) === group) {
        // same group: moving down lands after the row you dropped on, moving up lands before it
        const same = items.filter((i) => groupOf(i, mode) === group);
        after = same.findIndex((i) => i.id === item.id) < same.findIndex((i) => i.id === over.id);
      } else {
        // other group: go by which half of the row the dragged item sits over
        const a = active.rect.current.translated;
        after = !!a && a.top + a.height / 2 > over.rect.top + over.rect.height / 2;
      }
      idx = rest.findIndex((i) => i.id === over.id) + (after ? 1 : 0);
    }
    const name = group.slice(2);
    const attrs = group === 'pin' ? { pin: true } : { pin: false, [field]: name === BLANK[mode] ? '' : name };
    const { t, renumber: crowded } = placeT(rest[idx - 1], rest[idx]);
    if (!crowded) { patch(item.id, { ...attrs, t }); return; }
    const order = [...rest.slice(0, idx), item, ...rest.slice(idx)];
    const ts = renumber(order);
    inBatches(order.map((x) => ref(x.id)), (b, r) => b.update(r, r.id === item.id ? { ...attrs, t: ts[r.id] } : { t: ts[r.id] }))
      .catch((e) => onNotice(plain(e)));
  };
  const removeItem = async (i) => {
    try { await deleteDoc(ref(i.id)); const { id, ...data } = i; setResetUndo(null); setSplitUndo(null); setUndo({ id, data }); }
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
    const ids = items.filter((i) => i.done).map((i) => i.id);
    if (!ids.length) return;
    try {
      await inBatches(ids.map((id) => ref(id)), (b, r) => b.update(r, { done: false }));
      setUndo(null);
      setSplitUndo(null);
      setResetUndo({ ids });
    } catch (e) { onNotice(plain(e)); }
  };
  const restoreReset = async () => {
    const live = resetUndo.ids.filter((id) => items.some((i) => i.id === id)); // skip anything deleted since
    setResetUndo(null);
    try { await inBatches(live.map((id) => ref(id)), (b, r) => b.update(r, { done: true })); }
    catch (e) { onNotice(plain(e)); }
  };
  // "One for each person": the item stays with you, and a copy is added right after it for everyone else.
  const everyone = async (x) => {
    const norm = (v) => (v || '').trim().toLowerCase();
    const needs = mem.filter((u) => u !== user.uid && !items.some((i) => i.id !== x.id && i.assignee === u && norm(i.text) === norm(x.text) && (i.zone || '') === (x.zone || '') && (i.category || '') === (x.category || '')));
    setUndo(null); setResetUndo(null);
    if (!needs.length) { setSplitUndo({ text: `Everyone already has “${x.text}”.` }); return; }
    try {
      const group = items.filter((i) => groupOf(i, mode) === groupOf(x, mode));
      const idx = group.findIndex((i) => i.id === x.id);
      const next = group[idx + 1];
      let prev = x, ts = [], crowded = false;
      for (let j = 0; j < needs.length; j += 1) {
        const r = placeT(prev, next);
        if (r.renumber) { crowded = true; break; }
        ts.push(r.t); prev = { t: r.t };
      }
      if (crowded) {
        const slots = needs.map((u, j) => ({ id: `new${j}` }));
        const all = renumber([...group.slice(0, idx + 1), ...slots, ...group.slice(idx + 1)]);
        await inBatches(group.map((i) => ref(i.id)), (b, r) => b.update(r, { t: all[r.id] }));
        ts = slots.map((sl) => all[sl.id]);
      }
      const created = [];
      for (let j = 0; j < needs.length; j += 1) {
        const d = await addDoc(collection(db, 'lists', list.id, 'items'), {
          text: x.text, zone: x.zone || '', category: x.category || '', assignee: needs[j], done: false, pin: !!x.pin, t: ts[j],
        });
        created.push(d.id);
      }
      await updateDoc(ref(x.id), { assignee: user.uid });
      setSplitUndo({ text: `Added one “${x.text}” for each person.`, id: x.id, prev: x.assignee, created });
    } catch (e) { onNotice(plain(e)); }
  };
  const undoSplit = async () => {
    const u = splitUndo;
    setSplitUndo(null);
    try {
      await Promise.all(u.created.map((id) => deleteDoc(ref(id))));
      if (items.some((i) => i.id === u.id)) await updateDoc(ref(u.id), { assignee: u.prev });
    } catch (e) { onNotice(plain(e)); }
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
  const stopEditing = () => { setEditing(false); setConfirming(false); setRenaming(false); };
  const startRename = () => { setNewName(list.name); setRenaming(true); };
  const rename = (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    if (name !== list.name) updateDoc(listRef, { name }).catch((err) => onNotice(plain(err)));
    setRenaming(false);
  };
  // Same people, items, groups and order; everything starts unchecked.
  const duplicateList = () => {
    const copy = doc(collection(db, 'lists'));
    const saved = setDoc(copy, {
      name: copyName(list.name, takenNames), members: list.members, names: list.names || {},
      zones: list.zones || [], categories: list.categories || [], created: serverTimestamp(),
    });
    // Queue everything at once, so nothing is lost if you're offline or close the tab. Firestore sends writes
    // in order, so the list exists before its items arrive (batches of 10, as in inBatches).
    const writes = [saved];
    for (let k = 0; k < items.length; k += 10) {
      const b = writeBatch(db);
      items.slice(k, k + 10).forEach(({ id, ...data }) => b.set(doc(db, 'lists', copy.id, 'items', id), { ...data, done: false }));
      writes.push(b.commit());
    }
    // Open it once the server has the list; opening sooner, the rules could refuse to show its items.
    saved.then(() => onDuplicated(copy.id, list.name), () => {});
    Promise.all(writes).catch((e) => onNotice(plain(e)));
  };
  // With packed items hidden, ticking one makes it vanish, so offer an Undo for a mis-tap.
  const toggleDone = (i) => {
    patch(i.id, { done: !i.done });
    if (hide && !editing && !i.done) setJustPacked({ id: i.id, text: i.text });
  };
  const unpack = () => { patch(justPacked.id, { done: false }); setJustPacked(null); };

  const mem = list.members;
  const visible = items.filter((i) => editing || !mine || i.assignee === 'either' || i.assignee === user.uid);
  const done = visible.filter((i) => i.done).length;
  const shown = hide && !editing ? visible.filter((i) => !i.done) : visible; // packed items can be hidden in view mode only
  const groups = groupOrder(list[orderKey], shown, mode);
  const inGroup = (g) => shown.filter((i) => !i.pin && groupName(i, mode) === g);
  const names = (f) => [...new Set(items.map((i) => i[f]).filter(Boolean))];
  const ordered = [...groups.flatMap(inGroup), ...shown.filter((i) => i.pin)];
  const todo = ordered.filter((i) => !i.done);
  const nCols = Math.max(1, Math.min(cols, Math.floor((zonesW + 40) / (256 + 40))));

  if (focus) return <Focus todo={todo} mem={mem} names={list.names} mode={mode} onDone={(i) => patch(i.id, { done: true })} exit={() => setFocus(false)} />;

  const packRow = (i) => {
    const k = mem.indexOf(i.assignee);
    const tags = metaTags(i, mode);
    return (
      <li key={i.id} className={i.done ? 'done' : ''}>
        <label className="row">
          <input type="checkbox" checked={i.done} onChange={() => toggleDone(i)} aria-label={`Packed: ${i.text}`} />
          <span className="txt">{i.text}</span>
          {(tags.length > 0 || k >= 0) && (
            <span className="chips">
              {tags.map(([kind, value]) => <MetaChip key={kind} kind={kind} value={value} />)}
              {k >= 0 && <span className={`chip p${k}`}>{list.names?.[i.assignee] || 'Member'}</span>}
            </span>
          )}
        </label>
      </li>
    );
  };

  return (
    <>
      <header>
        {editing && renaming ? (
          <form className="rename" onSubmit={rename} onKeyDown={(e) => e.key === 'Escape' && setRenaming(false)}>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} onFocus={(e) => e.target.select()} autoFocus autoComplete="off" aria-label="List name" />
            <button disabled={!newName.trim()}>Rename</button>
            <button type="button" className="quiet" onClick={() => setRenaming(false)}>Cancel</button>
            {madeFrom && <p className="note">Duplicated from “{madeFrom}”, with everything unchecked.</p>}
          </form>
        ) : <h2>{list.name}</h2>}
        <p className="who">{mem.map((u, k) => <span key={u} className={`chip p${k}`}>{list.names?.[u] || 'Member'}</span>)}</p>
        <div className="bar" role="progressbar" aria-valuenow={done} aria-valuemax={visible.length}><i style={{ width: visible.length ? `${(done / visible.length) * 100}%` : 0 }} /></div>
        <p className="count">
          {done} of {visible.length} packed
          {hide && !editing && done > 0 && <button className="quiet" onClick={() => pickHide(false)}>Show {done} hidden item{done === 1 ? '' : 's'}</button>}
          {mine && !editing && <button className="quiet" onClick={() => pickMine(false)}>Show everyone’s items</button>}
        </p>
        <div className="actions">
          {editing ? (
            <button className="big" onClick={stopEditing}>Done editing</button>
          ) : (
            <>
              <button className="big" onClick={() => setFocus(true)} disabled={!todo.length}>Start focus mode</button>
              <button onClick={() => setEditing(true)}>Edit list</button>
            </>
          )}
          <div className="menus">
            {editing && (
              <Menu label="List actions" size="small" icon={<Dots />}>
                {(close) => (
                  <div className="menulist">
                    <button onClick={() => { close(); startRename(); }}>Rename list</button>
                    <button onClick={() => { close(); duplicateList(); }}>Duplicate list</button>
                    <button onClick={invite}>{copied ? 'Link copied' : 'Copy invite link'}</button>
                    <button onClick={() => { close(); resetRun(); }}>Uncheck everything</button>
                    <hr />
                    <button className="warn" onClick={() => { close(); setConfirming(true); }}>Delete list</button>
                  </div>
                )}
              </Menu>
            )}
            <Menu label="View options" icon={<Sliders />}>
              {() => (
                <>
                  <Choice label="Group by" value={mode} onChange={pickMode} options={[['zone', 'Location'], ['category', 'Category']]} />
                  {!editing && (
                    <>
                      <Choice label="Columns" value={cols} onChange={pickCols} options={[[1, '1', '1 column'], [2, '2', '2 columns'], [3, '3', '3 columns']]} />
                      {cols > 1 && (
                        <button className="switch" role="switch" aria-checked={split} onClick={() => pickSplit(!split)}>
                          <span className="track" aria-hidden="true"><span className="thumb" /></span>
                          Split groups across columns
                        </button>
                      )}
                      <div className="switches">
                        <button className="switch" role="switch" aria-checked={mine} onClick={() => pickMine(!mine)}>
                          <span className="track" aria-hidden="true"><span className="thumb" /></span>
                          Just my items
                        </button>
                        <button className="switch" role="switch" aria-checked={hide} onClick={() => pickHide(!hide)}>
                          <span className="track" aria-hidden="true"><span className="thumb" /></span>
                          Hide packed items
                        </button>
                      </div>
                    </>
                  )}
                  <p className="note">Saved on this device for all your lists.</p>
                </>
              )}
            </Menu>
          </div>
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
          <span className="tipwrap">
            <input value={zone} onChange={(e) => setZone(e.target.value)} list="locs" autoComplete="off" placeholder="Location" aria-label="Location" aria-describedby="tip-loc" />
            <span id="tip-loc" role="tooltip" className="tip">Where it is, like bathroom, car or garage.</span>
          </span>
          <span className="tipwrap">
            <input value={category} onChange={(e) => setCategory(e.target.value)} list="cats" autoComplete="off" placeholder="Category" aria-label="Category" aria-describedby="tip-cat" />
            <span id="tip-cat" role="tooltip" className="tip">What kind of thing it is, like toiletries, outerwear or electronics.</span>
          </span>
          <button>Add item</button>
        </form>
      )}
      {editing && (
        <>
          <datalist id="locs">{names('zone').map((z) => <option key={z} value={z} />)}</datalist>
          <datalist id="cats">{names('category').map((c) => <option key={c} value={c} />)}</datalist>
        </>
      )}

      {!items.length && (editing
        ? <p className="empty">Nothing here yet. Add items in the order you’d walk through the house.</p>
        : <p className="empty">Nothing on this list yet. <button onClick={() => setEditing(true)}>Add items</button></p>)}

      {!editing && hide && visible.length > 0 && shown.length === 0 && (
        <p className="empty">Everything is packed. <button onClick={() => pickHide(false)}>Show packed items</button></p>
      )}

      {editing ? (
        <DndContext sensors={sensors} collisionDetection={collide} accessibility={{ announcements, screenReaderInstructions: { draggable: 'To pick up an item, press space. Use the arrow keys to move it, space to drop it, escape to cancel.' } }}
          onDragStart={({ active }) => setDragId(active.id)} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
          {groups.map((g, k) => {
            const group = `g:${g}`;
            const rows = inGroup(g);
            return (
              <DropSection key={g} group={group} className="editing">
                <h3>
                  <span>{g}</span>
                  <span className="zmove">
                    <button className="icon" onClick={() => moveGroup(g, -1)} disabled={k === 0} aria-label={`Move ${g} up`}><Chev up /></button>
                    <button className="icon" onClick={() => moveGroup(g, 1)} disabled={k === groups.length - 1} aria-label={`Move ${g} down`}><Chev /></button>
                  </span>
                </h3>
                <SortableContext items={rows.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                  <ul>{rows.map((i) => <EditRow key={i.id} i={i} group={group} mem={mem} names={list.names} patch={patch} setAttr={setAttr} removeItem={removeItem} onEveryone={everyone} />)}</ul>
                </SortableContext>
              </DropSection>
            );
          })}
          {(visible.some((i) => i.pin) || dragId) && (
            <DropSection group="pin" className="last editing">
              <h3><span>Last out the door</span></h3>
              <SortableContext items={visible.filter((i) => i.pin).map((i) => i.id)} strategy={verticalListSortingStrategy}>
                <ul>
                  {visible.filter((i) => i.pin).map((i) => <EditRow key={i.id} i={i} group="pin" mem={mem} names={list.names} patch={patch} setAttr={setAttr} removeItem={removeItem} onEveryone={everyone} />)}
                  {!visible.some((i) => i.pin) && <li className="hint">Drop here to pin it last.</li>}
                </ul>
              </SortableContext>
            </DropSection>
          )}
          <DragOverlay>{dragId ? <div className="ghost">{labelOf(dragId)}</div> : null}</DragOverlay>
        </DndContext>
      ) : (
        <div ref={setZonesEl} className={`zones${cols > 1 ? ' multi' : ''}`}>
          <div className="cols" style={{ gridTemplateColumns: `repeat(${nCols}, minmax(0, 1fr))` }}>
            {layoutColumns(groups.map((g) => inGroup(g).length), nCols, split).map((col, k) => (
              <div className="col" key={k}>
                {col.map(({ g, from, to }) => (
                  <section key={`${groups[g]}:${from}`}>
                    <h3>{groups[g]}{from > 0 && <span className="cont">, continued</span>}</h3>
                    <ul>{inGroup(groups[g]).slice(from, to).map(packRow)}</ul>
                  </section>
                ))}
              </div>
            ))}
          </div>
          {shown.some((i) => i.pin) && (
            <section className="last">
              <h3>Last out the door</h3>
              <ul className="pinlist" style={{ gridTemplateColumns: `repeat(${nCols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${Math.ceil(shown.filter((i) => i.pin).length / nCols)}, auto)` }}>
                {shown.filter((i) => i.pin).map(packRow)}
              </ul>
            </section>
          )}
        </div>
      )}

      {resetUndo && !undo && (
        <div className="toast" role="status">
          <span>Unchecked {resetUndo.ids.length} item{resetUndo.ids.length === 1 ? '' : 's'}.</span>
          <button onClick={restoreReset}>Undo</button>
        </div>
      )}
      {splitUndo && !undo && !resetUndo && (
        <div className="toast" role="status">
          <span>{splitUndo.text}</span>
          {splitUndo.created && <button onClick={undoSplit}>Undo</button>}
        </div>
      )}
      {justPacked && !undo && !resetUndo && !splitUndo && (
        <div className="toast" role="status">
          <span>Packed “{justPacked.text}”.</span>
          <button onClick={unpack}>Undo</button>
        </div>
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

// A row directly under the pointer wins over its section; otherwise nearest centre (keyboard, gaps, headings).
const collide = (args) => {
  const rows = pointerWithin(args).filter((c) => args.droppableContainers.find((d) => d.id === c.id)?.data.current?.type === 'item');
  return rows.length ? rows : closestCenter(args);
};

const Sliders = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor" stroke="currentColor" strokeWidth="1.6"><path d="M2 4h12M2 8h12M2 12h12" fill="none" /><circle cx="5" cy="4" r="1.9" stroke="none" /><circle cx="11" cy="8" r="1.9" stroke="none" /><circle cx="7" cy="12" r="1.9" stroke="none" /></svg>
);
const Dots = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor"><circle cx="3" cy="8" r="1.7" /><circle cx="8" cy="8" r="1.7" /><circle cx="13" cy="8" r="1.7" /></svg>
);

// A button that opens a small panel: focus moves in on open; Escape or a click elsewhere closes it.
function Menu({ label, icon, size, children }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const panel = useRef(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    (panel.current?.querySelector('[role=radio][aria-checked=true]') || panel.current?.querySelector('button'))?.focus();
    const onDown = (e) => { if (!panel.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="viewwrap">
      <button ref={btn} className="viewbtn" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{icon}{label}</button>
      {open && <div id={id} ref={panel} className={`popover${size ? ` ${size}` : ''}`} role="group" aria-label={label}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

// A choice between named options: radio-group behaviour (arrow keys move and select, one tab stop).
function Choice({ label, value, options, onChange }) {
  const onKey = (e) => {
    const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const group = e.currentTarget.parentElement;
    const i = options.findIndex(([v]) => v === value);
    onChange(options[(i + step + options.length) % options.length][0]);
    requestAnimationFrame(() => group.querySelector('[aria-checked=true]')?.focus());
  };
  return (
    <div className="opt">
      <span className="optlabel" aria-hidden="true">{label}</span>
      <div className="optbtns" role="radiogroup" aria-label={label}>
        {options.map(([v, text, name]) => (
          <button key={String(v)} role="radio" aria-checked={value === v} aria-label={name} tabIndex={value === v ? 0 : -1}
            className={value === v ? 'on' : ''} onClick={() => onChange(v)} onKeyDown={onKey}>{text}</button>
        ))}
      </div>
    </div>
  );
}

const MetaChip = ({ kind, value }) => (
  <span className="chip meta" title={`${kind}: ${value}`}><span className="sr">{kind}: </span>{value}</span>
);

const Chev = ({ up }) => (
  <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d={up ? 'M2 8l4-4 4 4' : 'M2 4l4 4 4-4'} fill="none" stroke="currentColor" strokeWidth="2" /></svg>
);

function DropSection({ group, className, children }) {
  const { setNodeRef, isOver } = useDroppable({ id: `sec:${group}`, data: { type: 'section', group } });
  return <section ref={setNodeRef} className={`${className}${isOver ? ' drop-target' : ''}`}>{children}</section>;
}

function EditRow({ i, group, mem, names, patch, setAttr, removeItem, onEveryone }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({ id: i.id, data: { type: 'item', group } });
  const cls = ['editrow', i.done && 'done', isDragging && 'dragging', isOver && !isDragging && 'drop-target'].filter(Boolean).join(' ');
  const attr = (f, label, listId) => (
    // keyed on the stored value so a drag (which changes it) refreshes the field
    <input key={`${f}:${i[f] || ''}`} className="mini" defaultValue={i[f] || ''} list={listId} placeholder={label} autoComplete="off"
      aria-label={`${label} of ${i.text}`} onBlur={(e) => setAttr(i, f, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  );
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cls}>
      <button className="grip" {...attributes} {...listeners} aria-label={`Reorder ${i.text}`} title="Drag to reorder">
        <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" fill="currentColor">{[2, 8, 14].flatMap((y) => [2, 8].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.5" />))}</svg>
      </button>
      <span className="txt">{i.text}</span>
      {attr('zone', 'Location', 'locs')}
      {attr('category', 'Category', 'cats')}
      <select value={i.assignee} onChange={(e) => (e.target.value === '__everyone' ? onEveryone(i) : patch(i.id, { assignee: e.target.value }))} aria-label={`Who packs ${i.text}`}
        className={i.assignee === 'either' ? '' : `p${mem.indexOf(i.assignee)}`}>
        <option value="either">Either</option>
        {mem.map((u) => <option key={u} value={u}>{names?.[u] || 'Member'}</option>)}
        {mem.length > 1 && <option value="__everyone">One for each person</option>}
      </select>
      <button className={`icon ${i.pin ? 'pinned' : ''}`} onClick={() => patch(i.id, { pin: !i.pin })} aria-pressed={i.pin} aria-label={`Last out the door: ${i.text}`} title="Last out the door">★</button>
      <button className="icon" onClick={() => removeItem(i)} title="Delete item" aria-label={`Delete ${i.text}`}>✕</button>
    </li>
  );
}

function Focus({ todo, mem, names, mode, onDone, exit }) {
  const [skip, setSkip] = useState(0);
  if (!todo.length) return (
    <div className="tag"><h2>All packed.</h2><button className="big" onClick={exit}>Back to the list</button></div>
  );
  const i = todo[skip % todo.length];
  const k = mem.indexOf(i.assignee);
  return (
    <div className="tag">
      <p className="where">
        {i.pin ? 'Last out the door' : groupName(i, mode)}
        {metaTags(i, mode).map(([kind, value]) => <MetaChip key={kind} kind={kind} value={value} />)}
        {k >= 0 && <span className={`chip p${k}`}>{names?.[i.assignee]}</span>}
      </p>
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
