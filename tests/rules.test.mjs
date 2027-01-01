// Run:  npm i --no-save @firebase/rules-unit-testing
//       npx firebase-tools emulators:exec --only firestore --project demo-packing "node --test tests/rules.test.mjs"
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { before, after, beforeEach, test } from 'node:test';
import { doc, getDoc, setDoc, updateDoc, getDocs, collection, query, where, arrayUnion, deleteDoc } from 'firebase/firestore';

let env;
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-packing', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } }); });
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await setDoc(doc(d, 'lists/L1'), { name: 'Trip', members: ['jay'], names: { jay: 'Jay' } });
    await setDoc(doc(d, 'lists/L1/items/I1'), { text: 'Keys', done: false });
  });
});
const as = (uid) => env.authenticatedContext(uid).firestore();

test('signed-out users get nothing', async () => {
  const d = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(d, 'lists/L1')));
  await assertFails(getDocs(collection(d, 'lists/L1/items')));
});
test('member can read and write items', async () => {
  const d = as('jay');
  await assertSucceeds(getDocs(collection(d, 'lists/L1/items')));
  await assertSucceeds(updateDoc(doc(d, 'lists/L1/items/I1'), { done: true }));
  await assertSucceeds(setDoc(doc(d, 'lists/L1/items/I2'), { text: 'Charger' }));
});
test('non-member cannot read or write items, nor list lists they are not in', async () => {
  const d = as('stranger');
  await assertFails(getDocs(collection(d, 'lists/L1/items')));
  await assertFails(updateDoc(doc(d, 'lists/L1/items/I1'), { done: true }));
  await assertFails(getDocs(query(collection(d, 'lists'), where('members', 'array-contains', 'jay'))));
  await assertSucceeds(getDocs(query(collection(d, 'lists'), where('members', 'array-contains', 'stranger'))));
});
test('invite: knowing the id lets a user read the list and add only themselves', async () => {
  const d = as('jackie');
  await assertSucceeds(getDoc(doc(d, 'lists/L1')));
  await assertSucceeds(updateDoc(doc(d, 'lists/L1'), { members: arrayUnion('jackie'), 'names.jackie': 'Jackie' }));
  await assertSucceeds(updateDoc(doc(d, 'lists/L1/items/I1'), { done: true })); // now a member
});
test('join cannot remove members, add someone else, rename others, or touch other fields', async () => {
  const d = as('mallory');
  await assertFails(updateDoc(doc(d, 'lists/L1'), { members: ['mallory'], names: { mallory: 'M' } }));
  await assertFails(updateDoc(doc(d, 'lists/L1'), { members: arrayUnion('mallory', 'friend'), 'names.mallory': 'M' }));
  await assertFails(updateDoc(doc(d, 'lists/L1'), { members: arrayUnion('mallory'), 'names.jay': 'Hacked' }));
  await assertFails(updateDoc(doc(d, 'lists/L1'), { members: arrayUnion('mallory'), name: 'Pwned' }));
  await assertFails(deleteDoc(doc(d, 'lists/L1')));
});
test('creating a list requires being in members', async () => {
  const d = as('jay');
  await assertSucceeds(setDoc(doc(d, 'lists/L2'), { name: 'New', members: ['jay'], names: { jay: 'Jay' } }));
  await assertFails(setDoc(doc(d, 'lists/L3'), { name: 'Nope', members: ['someone-else'], names: {} }));
});
test('members can delete items, then the list; strangers cannot delete items', async () => {
  await assertFails(deleteDoc(doc(as('stranger'), 'lists/L1/items/I1')));
  const d = as('jay');
  await assertSucceeds(deleteDoc(doc(d, 'lists/L1/items/I1')));
  await assertSucceeds(deleteDoc(doc(d, 'lists/L1')));
});
test('members can save the zone order on a list; non-members cannot', async () => {
  await assertSucceeds(updateDoc(doc(as('jay'), 'lists/L1'), { zones: ['Bathroom', 'Garage'] }));
  await assertFails(updateDoc(doc(as('stranger'), 'lists/L1'), { zones: ['x'] }));
});
test('members can save the category order too', async () => {
  await assertSucceeds(updateDoc(doc(as('jay'), 'lists/L1'), { categories: ['Toiletries', 'Outerwear'] }));
  await assertFails(updateDoc(doc(as('stranger'), 'lists/L1'), { categories: ['x'] }));
});

test('a member can rename a list and start a shared duplicate; a stranger cannot rename it', async () => {
  await assertSucceeds(updateDoc(doc(as('jay'), 'lists/L1'), { name: 'Renamed' }));
  await assertFails(updateDoc(doc(as('stranger'), 'lists/L1'), { name: 'Hijacked' }));
  await assertSucceeds(setDoc(doc(as('jay'), 'lists/L9'), { name: 'Trip (copy)', members: ['jay', 'jackie'], names: {} }));
  await assertSucceeds(setDoc(doc(as('jay'), 'lists/L9/items/I1'), { text: 'Keys', done: false }));
});
