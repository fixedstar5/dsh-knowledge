# dsh-knowledge

A DeepSeek Harness plugin that browses, edits and searches a Markdown knowledge base
inside the app, stored as plain files on disk.

## Features

- Dedicated main panel with a sidebar entry
- Directory tree, rendered view, in-place editor, `Ctrl+S` to save
- Create / rename / delete (to trash) / full-text search
- One-click import of DSH's bundled Chinese documentation into `reference/`
- Exposes `knowledge_*` tools to the agent

## Configuration

```yaml
- insert:
    - id: dsh-knowledge
      name: 'dsh-knowledge'
      config:
        root: '~/.dsh/knowledge'
```
