# Contributing

## Set up

```bash
npm install
npx playwright-core install chromium
npm run watch
```

Load `extension` as an unpacked extension, and press reload in `chrome://extensions` after a change.

## Before a pull request

```bash
npm test
```

This runs the type check, the merge tests and the browser tests, in about 20 seconds. The browser tests find Playwright's Chromium on macOS. On other systems, set `CHROMIUM` to the path of a Chromium executable. To run some of them, pass a word from their names: `node test/e2e.mjs devices`.

## Ground rules

- **No network.** Pebble makes no requests, and the browser tests fail if it does
- **Don't lose bookmarks.** A change to `model.ts`, `files.ts` or `db.ts` needs a test. Files exported by older versions must stay readable; if the format changes, raise `VERSION` in `files.ts`
- **Keep the `key` in the manifest.** It fixes the extension's id. Changing it separates people from their bookmarks
- **Both languages.** Every message goes in `src/locales/en.json` and `zh-TW.json`. The type check fails if one is missing
- **Both READMEs.** Keep `README.md` and `README_TW.md` in step
