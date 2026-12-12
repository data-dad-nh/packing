# Packing lists

Shared, ADHD-friendly checklists. React + Vite, Firebase (Google sign-in + Firestore), hosted on GitHub Pages.

## One-time setup
1. **Firebase:** create a project, add a Web app, and paste its config into `src/firebase.js`.
2. **Auth:** enable the Google provider, then add `<your-username>.github.io` under Authentication → Settings → Authorized domains.
3. **Firestore:** create a database and publish the contents of `firestore.rules` as its rules.
4. **GitHub:** push this folder to a new repo (branch `main`), then Settings → Pages → Source: **GitHub Actions**.

## Using it
- Create a list, press **Copy invite link**, send it to your partner. Opening the link while signed in adds them.
- Pack in **focus mode** (one item at a time), mark items ★ for "Last out the door", assign items, and press **Start a fresh run** to uncheck everything for the next trip.

## Local dev
`npm install && npm run dev`

## Checking the Firestore rules
`tests/rules.test.mjs` exercises the rules against the local Firestore emulator (needs Java):

    npm i --no-save @firebase/rules-unit-testing
    npx firebase-tools emulators:exec --only firestore --project demo-packing "node --test tests/rules.test.mjs"

Re-run it after any change to `firestore.rules`, and publish the file to Firebase afterwards.
