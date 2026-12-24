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
  <img src="docs/img/pebble-en.png" alt="Pebble grouping the same bookmarks by folder, the panel that opens after saving a page, and folders shown as cover cards" width="1000" />
</p>

## Features

- **Offline by design**: bookmarks are stored in this browser and the extension is not allowed to connect to anything
- **Fast with large libraries**: with 10,000 test bookmarks it opened in about 0.13 seconds on an Apple silicon Mac
- **Everything in one tree**: nested folders open in place, and stay in view at the top as you scroll through them
- **Four ways to group**: folders, tags, sites or dates, each with its own levels
- **Lists or cover cards**: covers are pictures taken on your own device, never downloaded
- **Quick to tidy**: drag bookmarks and folders, select several to move or tag, and undo any of it
- **Backs itself up**: writes a daily copy to a folder you choose, such as one in iCloud or Google Drive
- **Save first, adjust after**: one click saves the page and opens it, ready to rename, file, tag or delete. Changes keep themselves
- **Saves without the panel**: right-click a page or link, or press `Alt+Shift+S`
- **Good guesses**: suggests the folders and tags you already use for that site
- **Knows the page you're on**: the bottom bar shows whether it's saved and where
- **Search as you type**: titles, addresses, notes, folders, and tags such as `#design`. The best matches come first, `Enter` opens the top one, and small typos are forgiven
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
2. Choose **Load unpacked** and select the `extension` folder
3. Click the Pebble icon in the toolbar, or press `Ctrl+.` (`⌘+.` on a Mac)

**Update**

```bash
git pull && npm install && npm run build
```

Then press the reload button for Pebble in `chrome://extensions`. Don't remove and add it again: removing Pebble deletes your bookmarks.

**Coming from 0.6.0 or older**

Up to 0.6.0, Chrome tied your bookmarks to the location of the `dist` folder. Since 0.7.0 Pebble has a fixed id, so the folder can move, but Chrome sees it as a different extension that starts empty. Bring your bookmarks over once:

1. Leave the old Pebble and its `dist` folder in place. In its Settings, choose **Export file**, with covers included
2. Get 0.7.0, build it, and load the new `extension` folder with **Load unpacked**. Both versions now show up side by side
3. In the new Pebble (version 0.7.0), import that file and check your bookmarks
4. Only then remove the old one

Display, language and cover settings start fresh.

## Safety

- **Removing Pebble, or clearing its data, deletes your bookmarks.** Turn on automatic backup in Settings, or export regularly
- Backups pause if Chrome wants your permission again. Pebble shows a notice with a button to resume
- Exported files and backups are plain, unencrypted JSON
- Imports show what will change before anything is written, and are stored completely or not at all
- Moving to Trash, and deleting, moving or renaming folders, can be undone. Deleting from Trash can't

See [SECURITY.md](SECURITY.md) for permissions and how to report a problem.

## Features in Detail

### Grouping

<p align="center">
  <img src="docs/img/groups-en.png" alt="The same bookmarks grouped by tag, by site, and by date in a compact list" width="1000" />
</p>

| Group by | Levels |
| --- | --- |
| Folders | As deep as you like. Drag a folder into another to nest it |
| Tags | A slash makes a level: `design/type` appears under `design`. A bookmark with several tags appears under each |
| Sites | One group per site, the largest first |
| Dates | Today, yesterday, past 7 and 30 days, then year and month |

**View options** has the layout (list, compact list or cover cards), sorting, whether bookmarks open in a new tab or the current one, and expand or collapse all. These choices are remembered on each device and are not part of the exported file.

### Covers

Other bookmark managers download cover images. Pebble doesn't use the network, so it makes its own:

- Turn on **Settings → Covers** and Pebble takes a picture of the visible part of a page when you save it, or when you open a saved page that has no cover while the panel is open. This is off until you turn it on, and Chrome asks for access to websites first
- Or choose a picture yourself when editing a bookmark
- Bookmarks without a cover get a plain card in a color of their own

A cover shows what you saw, which can include private content on pages you're signed in to. Covers stay on the device unless you include them when you export.

### Saving a page

Press **Save** and the page is stored at once, then opens in a panel where you can change anything. There is nothing to confirm: every change is stored as you make it, so closing the panel is always safe. `Enter` in the title finishes. **Delete** moves the bookmark to Trash and can be undone. On a page that is already saved, the button becomes **Edit** and opens the same panel.

### Mouse and keyboard

- Drag a bookmark onto a folder, a tag, Favorites or Trash. Links from a web page can be dropped on a folder or tag too
- Point at a site icon to get a checkbox. `Shift`-click selects a range
- `/` searches, `↓` moves into the list. There, `←` `→` close and open, `Enter` opens, `Space` selects, `E` edits and `Delete` moves to Trash
- `Ctrl+Z` (`⌘Z` on a Mac) takes back the last change that offered **Undo**, even after the message is gone. It only remembers one step, until the panel closes, and leaves later edits alone

### Quick save

Right-click a page or a link and choose **Save page to Pebble** or **Save link to Pebble**, or press `Alt+Shift+S` (`⌥⇧S` on a Mac). A ✓ on the toolbar icon confirms it. If the panel is open, it offers **Edit** as well. Bookmarks go to the folder chosen at the bottom of the panel. Settings shows the shortcut and links to where Chrome lets you change it.

Chrome doesn't tell Pebble the text of a link, so a saved link shows its address until you open that page with the panel open.

Pebble recognises a page you already saved even if the address differs in `http` or `https`, `www.`, tracking such as `utm_source`, or a place within the page such as `#section`. Tracking is removed from the addresses of new bookmarks.

### Search

- When more than three bookmarks match, the five best are listed above the tree. A match in the title counts most, then the site and tags, then folders, notes and the rest of the address
- `Enter` opens the bookmark marked with ↵
- When nothing matches exactly, Pebble shows similar results: one typo in words of 4 to 7 letters, two in longer ones
- When the panel has just opened, start typing to search

### Automatic backup

Choose a folder in **Settings → Automatic backup**. Chrome doesn't accept Documents or Downloads itself, so make a folder inside. After that:

- A copy is written about two seconds after each change, while the panel is open. If you close it sooner, the copy is made the next time you open it
- Each day with changes gets its own file, and the last 14 are kept. Pebble only ever deletes its own files, and devices sharing a folder don't touch each other's
- Covers are left out. Use **Export file** to include them
- To restore, import the backup file. Importing merges, so it brings back what is missing but doesn't undo later edits or permanent deletes

Pebble itself still doesn't use the network. If the folder is synced, that is done by iCloud, Google Drive or whichever app you use.

### Several devices

**Export file** in Settings creates `pebble-<date>.json` with every bookmark, folder and tag, and covers if you want them. Importing it on another device merges, it does not replace:

- Changes are compared per field and per tag. If one device adds a tag and the other changes the note, both are kept
- If both devices changed the same field, the later change wins, according to each device's clock
- The same address saved on both devices becomes one bookmark with the tags and notes of both. Folders with the same name are joined too
- Deletions travel too, and an older file can't bring back something deleted for good
- Importing the same file again changes nothing

To make two devices match, go both ways: export from A into B, then from B into A.

### Moving from Raindrop.io

1. In Raindrop.io, open Settings → Backups, create a backup and download the HTML file
2. In Pebble, open Settings and choose the file
3. Check the numbers, then press **Import**

Titles, addresses, folders, tags, notes, favorites and dates are read. Covers, highlights and uploaded files are not. Each address is kept once. Raindrop.io doesn't document its export fields, so check a few bookmarks before you delete anything there.

### Language

Pebble follows the system language: Traditional Chinese on systems set to it, English on everything else. Change it any time in Settings → Language.

## Architecture

```text
src/
  model.ts        Data types, merging, search. Pure functions
  tree.ts         Grouping by folder, tag, site or date, and sorting. Pure functions
  covers.ts       Takes and scales cover pictures
  backup.ts       Automatic copies in a folder the user picked
  search.ts       Ranks matches and forgives typos. Pure functions
  files.ts        Export format, and the Pebble, HTML and CSV readers
  db.ts           IndexedDB. One change is one transaction
  store.ts        State, and every action the interface can take
  i18n.ts         Language choice and messages
  panel.tsx       Page layout: header, grouping, bottom bar
  outline.tsx     The tree: rows, dragging, keyboard
  sheets.tsx      Editing, folder picker, settings
  ui.tsx          Small shared parts
  virtual.tsx     Works out which rows are visible, so only those are drawn
  background.ts   Opens the panel, and saves from the menu and shortcut
  locales/        en.json, zh-TW.json
static/           Manifest, HTML, CSS, icons
test/             Merge tests, and browser tests that act as two devices
```

Data flows one way: `panel` calls an action in `store`, which updates the screen, writes through `db`, and tells other open panels. If the write fails, the panel goes back to what is stored. The only runtime dependencies are Preact and its signals library.

## Contributing

Bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Pebble is an independent project and is not affiliated with Raindrop.io. The README layout is inspired by [Mole](https://github.com/tw93/Mole).
