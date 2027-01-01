# Packing lists

Shared, ADHD-friendly checklists. React + Vite, Firebase (Google sign-in + Firestore), hosted on GitHub Pages.

## One-time setup
1. **Firebase:** the web config for project `packing-c4136` is already in `src/firebase.js`.
2. **Auth:** enable the Google provider, then add `<your-username>.github.io` under Authentication → Settings → Authorized domains.
3. **Firestore:** create a database and publish the contents of `firestore.rules` as its rules.
4. **GitHub:** push this folder to a new repo (branch `main`), then Settings → Pages → Source: **GitHub Actions**.

## Using it
- Create a list, press **Copy invite link**, send it to your partner. Opening the link while signed in adds them.
- A list opens in **pack mode**: big tap-anywhere rows, nothing that can delete or rearrange. Press **Edit list** to add, assign, ★ or delete items (for things everyone needs, like jackets, pick **One for each person** in an item's assignee menu to give each member their own copy; the **List actions** menu there holds Rename list, Duplicate list (same items and people, all unchecked), Copy invite link, Uncheck everything and Delete list), drag the grip handle to reorder them (between zones too; keyboard works: Space to pick up, arrows to move, Space to drop), use the ▲▼ on a group heading to reorder groups. Every item has a **Location** and a **Category**; **View options** (top right of the list) holds **Group by**, **Just my items**, **Hide packed items** and (with 2+ columns) **Split groups across columns** switches and **Columns**, all saved per person on each device; Group by switches the list between the two (each keeps its own saved order, and dragging between groups changes only the field you're grouped by) (with a six-second Undo), reset the list, copy the invite link or delete the list.
- Pack in **focus mode** (one item at a time), mark items ★ for "Last out the door", assign items, and press **Uncheck everything** to reset a list for the next trip, and **Delete list** (with a confirmation) to remove a list for everyone on it.

## Local dev
`npm install && npm run dev`

## Checking the Firestore rules
`tests/rules.test.mjs` exercises the rules against the local Firestore emulator (needs Java):

    npm i --no-save @firebase/rules-unit-testing
    npx firebase-tools emulators:exec --only firestore --project demo-packing "node --test tests/rules.test.mjs"

Re-run it after any change to `firestore.rules`, and publish the file to Firebase afterwards.
