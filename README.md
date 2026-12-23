<div align="center">
  <img src="static/icons/128.png" alt="" width="88" />
  <h1>Pebble</h1>
  <p><b>A bookmark side panel for Chrome that lives entirely on your device. No account, no server, no network.</b></p>
  <p>English · <a href="README_TW.md">繁體中文</a></p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f6b62?style=flat-square" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/Chrome-120%2B-2f6b62?style=flat-square" alt="Chrome 120 or newer">
  <img src="https://img.shields.io/badge/network-none-2f6b62?style=flat-square" alt="Network: none">
</div>

<p align="center">
  <img src="docs/img/pebble-en.png" alt="Pebble showing bookmarks, nested collections, and import and export" width="1000" />
</p>

## Features

- **Offline by design**: bookmarks are stored in this browser and the extension is not allowed to connect to anything
- **Fast with large libraries**: with 10,000 test bookmarks it opened in about 0.13 seconds on an Apple silicon Mac
- **Organized your way**: nested collections, tags, notes, favorites, and a Trash you can restore from
- **Search as you type**: titles, addresses, notes, and tags such as `#design`
- **Other devices through a file**: export, import, and Pebble merges the two libraries
- **Moves in from elsewhere**: imports HTML and CSV from Raindrop.io, and HTML from browsers
- **Two languages**: English and Traditional Chinese, with light and dark appearance

## Quick Start

You need Chrome 120 or newer and Node.js 18 or newer.

```bash
git clone https://github.com/alandevc8763/Pebble.git
cd Pebble
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**
2. Choose **Load unpacked** and select the `dist` folder
3. Click the Pebble icon in the toolbar, or press `Ctrl+.` (`⌘+.` on a Mac)

**Update**

```bash
git pull && npm install && npm run build
```

Then press the reload button for Pebble in `chrome://extensions`. Don't remove and add it again: removing Pebble deletes your bookmarks.

## Safety

- **Removing Pebble, or clearing its data, deletes your bookmarks.** Export regularly. Settings shows when you last did
- Exported files are plain, unencrypted JSON
- Imports show what will change before anything is written, and are stored completely or not at all
- Moving to Trash can be undone. Deleting from Trash can't

See [SECURITY.md](SECURITY.md) for permissions and how to report a problem.

## Features in Detail

### Several devices

**Export file** in Settings creates `pebble-<date>.json` with every bookmark, collection and tag. Importing it on another device merges, it does not replace:

- If both devices changed the same bookmark, the later change wins. This compares whole bookmarks and relies on each device's clock
- The same address or collection created on both devices becomes one
- Deletions travel too, and an older file can't bring back something deleted for good
- Importing the same file again changes nothing

To make two devices match, go both ways: export from A into B, then from B into A.

### Moving from Raindrop.io

1. In Raindrop.io, open Settings → Backups, create a backup and download the HTML file
2. In Pebble, open Settings and choose the file
3. Check the numbers, then press **Import**

Titles, addresses, collections, tags, notes, favorites and dates are read. Covers, highlights and uploaded files are not. Each address is kept once. Raindrop.io doesn't document its export fields, so check a few bookmarks before you delete anything there.

### Language

Pebble follows the system language: Traditional Chinese on systems set to it, English on everything else. Change it any time in Settings → Language.

## Architecture

```text
src/
  model.ts        Data types, merging, search, collection tree. Pure functions
  files.ts        Export format, and the Pebble, HTML and CSV readers
  db.ts           IndexedDB. One change is one transaction
  store.ts        State, and every action the interface can take
  i18n.ts         Language choice and messages
  panel.tsx       Interface
  virtual.tsx     List that only draws the visible rows
  background.ts   Opens the panel from the toolbar icon
  locales/        en.json, zh-TW.json
static/           Manifest, HTML, CSS, icons
test/             Merge tests, and browser tests that act as two devices
```

Data flows one way: `panel` calls an action in `store`, which updates the screen, writes through `db`, and tells other open panels. If the write fails, the panel goes back to what is stored. The only runtime dependencies are Preact and its signals library.

## Contributing

Bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Pebble is an independent project and is not affiliated with Raindrop.io. The README layout is inspired by [Mole](https://github.com/tw93/Mole).
