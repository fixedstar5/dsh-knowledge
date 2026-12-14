# dsh-knowledge

A [DeepSeek Harness](https://github.com/deepseek-ai) plugin that browses, edits and searches a
Markdown knowledge base inside the app. Files are plain `.md` on disk — no database, no external
editor, no sync service.

![Knowledge base panel](docs/preview.png)

## Features

- **Dedicated panel** — a book icon in the sidebar opens a full-width knowledge base view.
- **Tree + rendered view** — Markdown is rendered in place (headings, lists, tables, fenced code,
  quotes, links); relative links and `[[wiki links]]` navigate inside the panel.
- **In-place editor** — click *Edit*, type, press `Ctrl+S`. Saving re-reads the file from disk, so
  what you see is what is stored.
- **Unsaved-change guard** — switching pages with pending edits asks: save and open, discard, or
  cancel. `Ctrl+E` refuses to hide dirty text.
- **Context menus** — files and folders have separate menus. Rename changes only the name; the
  parent directory stays put. Deleting moves the entry to `_meta/.trash/`.
- **Move / new folder / refresh** — *Move to…* in the context menu moves a file or folder to
  another directory; the toolbar has *New folder* and *Refresh* (re-reads the tree and the
  current page from disk).
- **Full-text search** — results show `path:line` and open with one click.
- **Backlinks** — every page ends with the list of pages that link to it (relative Markdown links
  and `[[wiki links]]`).
- **Remembers where you were** — the last opened page and expanded folders are restored per
  knowledge root.
- **Task lists** — `- [ ]` / `- [x]` render as checkboxes; the doc bar shows character count.
- **LaTeX math** — `$...$`, `$$...$$`, `\(...\)`, `\[...\]` and ```` ```math ```` fences are
  rendered as MathML via Temml (MIT, inlined). Code spans, code blocks and plain dollar amounts
  like `$5` are left alone.
- **One-click import** — copies the Chinese documentation bundled with DSH into `reference/`.
  Re-running is incremental: unchanged pages are skipped, hand-edited pages are never overwritten.
- **Import your own Markdown** — the toolbar *导入…* dialog can import picked files or a whole
  folder (sub-directories preserved) into `imports/<timestamp>/`. `.md` / `.markdown` / `.txt`
  are accepted (`.txt` becomes `.md`); up to 2 MB per file.
- **Reading position** — each page remembers its scroll offset per knowledge root and restores
  it when you come back (including after switching panels or restarting the app).
- **Agent tools** — `knowledge_list`, `knowledge_read`, `knowledge_write`, `knowledge_search`
  share the same implementation as the UI, so the assistant and the panel always agree.
- **Zero runtime dependencies** — no `@deepseek-ai/*` import, no build step.

## Install

Requires DSH `>=0.3.0-rc.1` (Desktop or Web).

1. Open **Plugins** in DSH and choose **Add plugin** → point it at this directory.
2. The bundle is installed into the current profile and activated immediately; no restart.

Manual equivalent:

```bash
dsh plugin add /path/to/dsh-knowledge
```

## Configuration

```yaml
- insert:
    - id: dsh-knowledge
      name: 'dsh-knowledge'
      config:
        root: '~/.dsh/knowledge'   # where pages live
        # docsRoot: '...'          # override the bundled-docs source for import
        # maxFileBytes: 2097152    # per-file read/write cap
```

`root` defaults to `~/.dsh/knowledge`. The directory is created on first activation together with
`README.md` and `INDEX.md`.

You can change it without editing YAML: click **设置** in the panel toolbar, type an absolute
path (or one starting with `~`) and confirm. The value is written to the profile's
`cordis.patch.yml` through DSH's config editor, so it survives plugin upgrades. Switching roots
does not move existing files — the old directory stays where it is.

## Layout

```
~/.dsh/knowledge/
├── INDEX.md
├── reference/                 imported docs (regenerated incrementally)
└── _meta/
    ├── import-manifest.json   hashes used by the incremental import
    └── .trash/                deleted pages and folders
```

## Keyboard

| Key | Action |
| --- | --- |
| `Ctrl+S` | Save (while editing) |
| `Ctrl+E` | Toggle edit / view |

## Agent tools

| Tool | Purpose |
| --- | --- |
| `knowledge_list` | List one directory |
| `knowledge_read` | Read a page (byte-capped, reports truncation) |
| `knowledge_write` | Overwrite or append to a page |
| `knowledge_search` | Literal search returning `path:line: text` |

Paths are relative to `root` and are rejected if they escape it.

## Limitations

- Markdown subset only; raw HTML is not executed.
- Images are shown as placeholder text; binaries are not previewed.
- The panel does not watch the filesystem — reopen a page to see external changes.
- Saving checks the file's mtime and reports a conflict instead of merging.
- The importer skips `upgrade-guide` and the four very large catalog files.

## Development

`index.js` is the Host half. The Client half is generated: edit `src/client.js`, then run
`node tools/build-client.mjs` (or `npm run build`) which inlines `vendor/temml.min.js` and writes
`client.js`. After that, re-apply the plugin row (**Plugins** → the row → enable) to recompose;
client changes reach open pages through client HMR.

Design notes and the verification log live in [DESIGN.md](DESIGN.md); the original
research is in [PLAN.md](PLAN.md).

## License

MIT
