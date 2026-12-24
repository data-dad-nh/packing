// Run: node --test tests/order.test.mjs   (no dependencies)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupOrder, groupName, placeT, renumber, groupOf, metaTags, splitColumns } from '../src/order.js';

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

test('splitColumns keeps reading order, uses every group once, and balances the tallest column', () => {
  const check = (heights, n) => {
    const cols = splitColumns(heights, n);
    assert.deepEqual(cols.flat(), heights.map((_, i) => i), 'every group appears once, in order');
    return cols;
  };
  assert.deepEqual(check([3, 3, 3], 2), [[0, 1], [2]]);
  assert.deepEqual(check([4, 2, 2], 1), [[0, 1, 2]]);
  assert.deepEqual(check([10, 1, 1, 1], 2), [[0], [1, 2, 3]]);
  assert.deepEqual(check([2, 2], 5), [[0], [1]]); // never more columns than groups
  assert.deepEqual(check([5], 3), [[0]]);
  assert.deepEqual(splitColumns([], 3), [[]]);
  const hs = [7, 3, 4, 2, 8, 1, 5, 3, 3, 6];
  const many = check(hs, 3);
  const tallest = many.map((c) => c.reduce((a, i) => a + hs[i], 0)).reduce((a, b) => Math.max(a, b), 0);
  // brute force every way to cut the list into 3 in-order runs; ours must match the best possible tallest column
  let optimum = Infinity;
  const sum = (a, b) => hs.slice(a, b).reduce((x, y) => x + y, 0);
  for (let i = 1; i < hs.length - 1; i += 1) for (let j = i + 1; j < hs.length; j += 1) optimum = Math.min(optimum, Math.max(sum(0, i), sum(i, j), sum(j, hs.length)));
  assert.equal(tallest, optimum);
});
