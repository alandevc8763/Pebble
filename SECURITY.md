# Security

## Reporting

Please don't describe a vulnerability in a public issue. Use **Report a vulnerability** on the repository's Security tab if it is available. Otherwise, open an issue that only asks for a private way to get in touch.

## What Pebble can access

| Permission | Why |
| --- | --- |
| `sidePanel` | Shows the panel |
| `tabs` | Reads the title and address of the current tab to show whether it is saved, and to save it. Chrome describes this as reading your browsing history |
| `favicon` | Shows site icons that Chrome already has on this device |
| `unlimitedStorage` | Keeps Chrome from clearing your bookmarks when space is low |

Pebble asks for no access to websites. Its content security policy sets `connect-src 'none'`, so its pages can't send requests.

## Limits

- Bookmarks and exported files are not encrypted. Anyone who can use your browser profile or read the file can read them
- Imported files are treated as untrusted: only known fields are read, and only `http` and `https` addresses are kept
