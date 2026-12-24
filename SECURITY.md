# Security

## Reporting

Please don't describe a vulnerability in a public issue. Use **Report a vulnerability** on the repository's Security tab if it is available. Otherwise, open an issue that only asks for a private way to get in touch.

## What Pebble can access

| Permission | Why |
| --- | --- |
| `sidePanel` | Shows the panel |
| `tabs` | Reads the title and address of the current tab to show whether it is saved, and to save it. Chrome describes this as reading your browsing history |
| `contextMenus` | Adds the two save commands to the right-click menu |
| `favicon` | Shows site icons that Chrome already has on this device |
| `unlimitedStorage` | Keeps Chrome from clearing your bookmarks when space is low |
| Access to websites (optional) | Only requested if you turn on covers. Chrome requires it to take a picture of the current tab. Pebble doesn't read or change pages, and turning covers off gives the access back |

If you turn on automatic backup, Chrome also lets Pebble read and write the one folder you pick. Pebble only writes, lists and deletes its own `pebble-backup-…` files there.

Pebble's content security policy sets `connect-src 'none'`, so its pages can't send requests.

## Limits

- Covers are pictures of pages as you saw them, and can include private content
- Bookmarks, covers, exported files and backups are not encrypted. Anyone who can use your browser profile or read the file can read them
- Imported files are treated as untrusted: only known fields are read, and only `http` and `https` addresses are kept
