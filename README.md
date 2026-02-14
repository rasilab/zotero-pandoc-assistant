# Zotero Pandoc Assistant

`Zotero Pandoc Assistant` helps you cite while you write in VS Code.

It searches your local Zotero library, inserts Pandoc citations as `[@citekey]`, and keeps a `bibliography.json` file in sync in the same folder as your Markdown file.

## Who this is for

- You write Pandoc Markdown in VS Code.
- You manage references in Zotero with Better BibTeX citekeys.
- You want a fast citation picker similar to Zotero integrations in word processors.

## What it does

- Adds the command `Zotero: Insert Citation`.
- Searches local Zotero data by citekey, title, first author, and year.
- Inserts selected citation as `[@citekey]` at the cursor.
- Creates or updates `bibliography.json` in the current Markdown file folder.
- Upserts the selected citation entry by `id` so repeated inserts do not duplicate entries.
- Writes `PMID` and `PMCID` into CSL JSON when available.
- Falls back to parsing `PMID` and `PMCID` from the Zotero `extra` field when needed.

## Requirements

- VS Code 1.71 or newer.
- `sqlite3` available in `PATH`.
- Local Zotero databases:
- `~/Zotero/zotero.sqlite`
- `~/Zotero/better-bibtex.sqlite`
- Better BibTeX installed and generating citation keys.

## Installation

### From VSIX

1. Build the package:
```bash
npm install
npm run compile
npx @vscode/vsce package
```
2. Install the extension:
```bash
code --install-extension rasilab.zotero-pandoc-assistant-0.1.0.vsix --force
```

### From Source (Extension Development Host)

1. Clone this repository.
2. Run:
```bash
npm install
npm run compile
```
3. Press `F5` in VS Code to launch an Extension Development Host.

## Usage

1. Open and save a Markdown file (for example `notes.md`).
2. Run `Zotero: Insert Citation` from the Command Palette.
3. Search and select a reference.
4. Confirm:
- `[@citekey]` is inserted in the Markdown file.
- `bibliography.json` in the same folder contains the selected CSL JSON entry.

## bibliography.json behavior

- File path: same folder as the active Markdown file.
- File format: CSL JSON array.
- Merge rule: replace existing entry with same `id`, otherwise append.
- Existing unrelated entries are preserved.

## Troubleshooting

- `No citekey-indexed Zotero items found`: verify Better BibTeX citekeys exist.
- `Missing Zotero database files`: verify paths under `~/Zotero`.
- `sqlite3 command was not found`: install `sqlite3` and restart VS Code.
- Invalid `bibliography.json`: ensure file contains a valid JSON array.

## Development

```bash
npm run compile
npm run lint
npm test
```

## License

MIT
