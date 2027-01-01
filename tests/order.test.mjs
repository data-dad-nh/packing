// Run: node --test tests/order.test.mjs   (no dependencies)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupOrder, groupName, placeT, renumber, groupOf, metaTags, layoutColumns, copyName } from '../src/order.js';

const it = (id, zone, t, pin = false) => ({ id, zone, t, pin });

test('zone order: saved order wins, unsaved zones follow by first appearance, empty zones vanish', () => {
  const items = [it('a', 'Bedroom', 1), it('b', 'Bathroom', 2), it('c', 'Garage', 3), it('d', '', 4)];
  assert.deepEqual(groupOrder(['Garage', 'Gone', 'Bathroom'], items), ['Garage', 'Bathroom', 'Bedroom', 'Anywhere']);
  assert.deepEqual(groupOrder(undefined, items), ['Bedroom', 'Bathroom', 'Garage', 'Anywhere']);
});
test('pinned items do not create zone sections; groups are stable keys', () => {
  assert.deepEqual(groupOrder([], [it('a', 'Hall', 1, true), it('b', 'Car', 2)]), ['Car']);
  assert.equal(groupOf(it('a', '', 1, true)), 'pin');
  assert.equal(groupOf(it('a', '', 1)), 'g:Anywhere');
});
test('placeT: ends, middle, empty', () => {
  assert.equal(placeT(undefined, undefined).t > 0, true);
  assert.equal(placeT({ t: 10 }, undefined).t, 1010);
  assert.equal(placeT(undefined, { t: 10 }).t, -990);
  assert.equal(placeT({ t: 10 }, { t: 20 }).t, 15);
  assert.equal(placeT({ t: 10 }, { t: 10.01 }).renumber, true);
});
test('repeatedly inserting into the same gap never breaks order (renumbers when crowded)', () => {
  const base = 1_765_000_000_000; // realistic Date.now() magnitude
  let list = [{ id: 'first', t: base }, { id: 'last', t: base + 1 }];
  let renumbers = 0;
  for (let n = 0; n < 200; n++) {
    const r = placeT(list[0], list[1]); // always squeeze in right after the first item
    const item = { id: 'n' + n };
    if (r.renumber) {
      renumbers++;
      const ordered = [list[0], item, ...list.slice(1)];
      const ts = renumber(ordered, base);
      list = ordered.map((x) => ({ id: x.id, t: ts[x.id] }));
    } else list = [list[0], { id: item.id, t: r.t }, ...list.slice(1)];
    for (let k = 1; k < list.length; k++) assert.ok(list[k].t > list[k - 1].t, `order broke at insert ${n}`);
  }
  assert.ok(renumbers > 0, 'expected at least one renumber in 200 squeezes');
  assert.equal(list[0].id, 'first'); assert.equal(list.at(-1).id, 'last'); assert.equal(list.length, 202);
});

test('categories group on their own field, with their own blank name and saved order', () => {
  const items = [
    { id: 'a', zone: 'Bathroom', category: 'Toiletries', t: 1 }, { id: 'b', zone: 'Closet', category: 'Outerwear', t: 2 },
    { id: 'c', zone: 'Bathroom', category: '', t: 3 }, { id: 'd', zone: 'Closet', t: 4 }, // no category field at all (older item)
  ];
  assert.equal(groupName(items[2], 'category'), 'Uncategorized');
  assert.equal(groupName(items[3], 'category'), 'Uncategorized');
  assert.equal(groupName(items[2], 'zone'), 'Bathroom');
  assert.deepEqual(groupOrder(undefined, items, 'category'), ['Toiletries', 'Outerwear', 'Uncategorized']);
  assert.deepEqual(groupOrder(['Outerwear', 'Toiletries'], items, 'category'), ['Outerwear', 'Toiletries', 'Uncategorized']);
  assert.deepEqual(groupOrder(['Closet'], items, 'zone'), ['Closet', 'Bathroom']); // locations are unaffected by the category order
  assert.equal(groupOf(items[0], 'category'), 'g:Toiletries');
  assert.equal(groupOf({ ...items[0], pin: true }, 'category'), 'pin');
});

test('chips show the attribute you are not grouped by; blank values show nothing; pinned items show both', () => {
  const i = { zone: 'Bathroom', category: 'Toiletries' };
  assert.deepEqual(metaTags(i, 'zone'), [['Category', 'Toiletries']]);
  assert.deepEqual(metaTags(i, 'category'), [['Location', 'Bathroom']]);
  assert.deepEqual(metaTags({ zone: 'Bathroom', category: '' }, 'zone'), []);
  assert.deepEqual(metaTags({ zone: '' }, 'category'), []);
  assert.deepEqual(metaTags({ ...i, pin: true }, 'zone'), [['Location', 'Bathroom'], ['Category', 'Toiletries']]);
});

const flat = (cols) => cols.flatMap((col) => col.flatMap(({ g, from, to }) => Array.from({ length: to - from }, (_, k) => `${g}:${from + k}`)));
const expectedItems = (sizes) => sizes.flatMap((c, g) => Array.from({ length: c }, (_, k) => `${g}:${k}`));

test('layoutColumns keeps balanced lists whole', () => {
  const cols = layoutColumns([3, 3, 3, 3], 2);
  assert.deepEqual(cols, [[{ g: 0, from: 0, to: 3 }, { g: 1, from: 0, to: 3 }], [{ g: 2, from: 0, to: 3 }, { g: 3, from: 0, to: 3 }]]);
  assert.deepEqual(layoutColumns([5, 4], 1), [[{ g: 0, from: 0, to: 5 }, { g: 1, from: 0, to: 4 }]]);
  assert.deepEqual(layoutColumns([], 3), [[]]);
});

test('layoutColumns lets a group continue when whole groups leave a gap', () => {
  const sizes = [5, 5, 4, 6, 3]; // like a real packing list: whole groups leave 13 rows against 18
  const cols = layoutColumns(sizes, 2);
  assert.deepEqual(flat(cols), expectedItems(sizes));
  assert.ok(cols[1][0].from > 0, 'the second column starts with a continued group');
  const h = (col) => col.reduce((a, { from, to }) => a + (to - from) + 1, 0);
  assert.ok(Math.abs(h(cols[0]) - h(cols[1])) <= 2, `columns ${h(cols[0])} vs ${h(cols[1])} should be nearly level`);
});

test('layoutColumns: any layout keeps order, covers every item once, and never strands a lone item', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return 1 + (seed % n); };
  for (let trial = 0; trial < 300; trial += 1) {
    const sizes = Array.from({ length: rnd(8) }, () => rnd(9));
    const n = rnd(3);
    const cols = layoutColumns(sizes, n);
    assert.deepEqual(flat(cols), expectedItems(sizes), JSON.stringify({ sizes, n }));
    assert.ok(cols.length <= n && cols.every((c) => c.length > 0), JSON.stringify({ sizes, n }));
    cols.flat().forEach(({ g, from, to }) => { if (from > 0 || to < sizes[g]) assert.ok(to - from >= 2, `lone item in ${JSON.stringify({ sizes, n })}`); });
  }
});

test('layoutColumns with splitting turned off always keeps groups whole', () => {
  const sizes = [5, 5, 4, 6, 3]; // the shape that splits when allowed
  const cols = layoutColumns(sizes, 2, false);
  assert.deepEqual(flat(cols), expectedItems(sizes));
  cols.flat().forEach(({ g, from, to }) => assert.ok(from === 0 && to === sizes[g], `group ${g} was split`));
  assert.ok(layoutColumns(sizes, 2, true).flat().some(({ g, from, to }) => from > 0 || to < sizes[g]), 'sanity: it does split when allowed');
});

test('copyName never stacks "(copy)" and never reuses a name', () => {
  assert.equal(copyName('Beach', []), 'Beach (copy)');
  assert.equal(copyName('Beach', ['Beach (copy)']), 'Beach (copy 2)');
  assert.equal(copyName('Beach (copy)', ['Beach (copy)']), 'Beach (copy 2)');
  assert.equal(copyName('Beach (copy 2)', ['Beach (copy)', 'Beach (copy 2)']), 'Beach (copy 3)');
  assert.equal(copyName('Trip (2027)', []), 'Trip (2027) (copy)');
});
