window.__ModuleLoader__.load({
  id: 'dsh-knowledge',
  factory(require) {
    /*__INLINE_TEMML__*/
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useMemo, useCallback } = React

    const API = 'dsh-knowledge/api'
    const DOC_RE = /\.(md|markdown)$/i

    function parentOf(value) {
      const index = value.lastIndexOf('/')
      return index < 0 ? '' : value.slice(0, index)
    }

    function baseOf(value) {
      const index = value.lastIndexOf('/')
      return index < 0 ? value : value.slice(index + 1)
    }

    async function request(route, init) {
      const options = Object.assign({}, init)
      options.headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {})
      const response = await fetch(API + route, options)
      const text = await response.text()
      let data = {}
      try {
        data = text ? JSON.parse(text) : {}
      } catch {
        data = { error: { code: 'BAD_RESPONSE', message: text.slice(0, 400) } }
      }
      if (!response.ok) {
        const error = new Error((data.error && data.error.message) || `HTTP ${response.status}`)
        error.code = (data.error && data.error.code) || 'HTTP_ERROR'
        error.status = response.status
        error.payload = data
        throw error
      }
      return data
    }

    function getJson(route) {
      return request(route)
    }

    function postJson(route, body) {
      return request(route, { method: 'POST', body: JSON.stringify(body) })
    }

    // ---------------------------------------------------------------- markdown

    function slugify(text) {
      return String(text)
        .trim()
        .toLowerCase()
        .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
        .replace(/^-+|-+$/g, '')
    }

    function renderMath(tex, display) {
      try {
        const html = temml.renderToString(tex, { displayMode: !!display, throwOnError: false, annotate: false })
        return h('span', {
          className: display ? 'dsk-math-block' : 'dsk-math-inline',
          dangerouslySetInnerHTML: { __html: html },
        })
      } catch (error) {
        return h(
          'code',
          { className: 'dsk-math-error', title: String((error && error.message) || error) },
          display ? `$$${tex}$$` : `$${tex}$`,
        )
      }
    }

    function inline(text, actions) {
      const nodes = []
      let buffer = ''
      let i = 0
      const flush = () => {
        if (buffer) {
          nodes.push(buffer)
          buffer = ''
        }
      }
      while (i < text.length) {
        const rest = text.slice(i)
        if (text[i] === '`') {
          const end = text.indexOf('`', i + 1)
          if (end > i) {
            flush()
            nodes.push(h('code', { key: `c${nodes.length}`, className: 'dsk-inline-code' }, text.slice(i + 1, end)))
            i = end + 1
            continue
          }
        }
        if (text[i] === '\\' && (text[i + 1] === '(' || text[i + 1] === '[') && text[i - 1] !== '\\') {
          const closer = text[i + 1] === '(' ? '\\)' : '\\]'
          const end = text.indexOf(closer, i + 2)
          if (end > i + 1) {
            flush()
            nodes.push(renderMath(text.slice(i + 2, end), text[i + 1] === '['))
            i = end + 2
            continue
          }
        }
        if (text[i] === '\\' && text[i + 1] === '$') {
          flush()
          nodes.push('$')
          i += 2
          continue
        }
        if (text[i] === '$' && text[i - 1] !== '\\') {
          if (text[i + 1] === '$') {
            const end = text.indexOf('$$', i + 2)
            if (end > i + 2) {
              flush()
              nodes.push(renderMath(text.slice(i + 2, end), true))
              i = end + 2
              continue
            }
          } else if (text[i + 1] && !/\s/.test(text[i + 1])) {
            let j = i + 1
            let end = -1
            while (j < text.length) {
              if (text[j] === '\\') {
                j += 2
                continue
              }
              if (text[j] === '$' && !/\s/.test(text[j - 1])) {
                end = j
                break
              }
              j += 1
            }
            if (end > i + 1) {
              flush()
              nodes.push(renderMath(text.slice(i + 1, end), false))
              i = end + 1
              continue
            }
          }
        }
        if (rest.startsWith('**')) {
          const end = text.indexOf('**', i + 2)
          if (end > i) {
            flush()
            nodes.push(h('strong', { key: `s${nodes.length}` }, inline(text.slice(i + 2, end), actions)))
            i = end + 2
            continue
          }
        }
        if (rest.startsWith('~~')) {
          const end = text.indexOf('~~', i + 2)
          if (end > i) {
            flush()
            nodes.push(h('del', { key: `d${nodes.length}` }, inline(text.slice(i + 2, end), actions)))
            i = end + 2
            continue
          }
        }
        if (text[i] === '*') {
          const end = text.indexOf('*', i + 1)
          if (end > i + 1) {
            flush()
            nodes.push(h('em', { key: `e${nodes.length}` }, inline(text.slice(i + 1, end), actions)))
            i = end + 1
            continue
          }
        }
        if (rest.startsWith('[[')) {
          const end = text.indexOf(']]', i + 2)
          if (end > i) {
            flush()
            const name = text.slice(i + 2, end)
            nodes.push(
              h(
                'a',
                {
                  key: `w${nodes.length}`,
                  href: '#',
                  className: 'dsk-wikilink',
                  onClick: (event) => {
                    event.preventDefault()
                    actions.wiki(name)
                  },
                },
                name,
              ),
            )
            i = end + 2
            continue
          }
        }
        if (rest.startsWith('![')) {
          const close = text.indexOf(']', i + 2)
          if (close > i && text[close + 1] === '(') {
            const end = text.indexOf(')', close + 2)
            if (end > 0) {
              flush()
              nodes.push(h('span', { key: `i${nodes.length}`, className: 'dsk-image' }, `图片：${text.slice(i + 2, close) || text.slice(close + 2, end)}（未预览）`))
              i = end + 1
              continue
            }
          }
        }
        if (text[i] === '[') {
          const close = text.indexOf(']', i + 1)
          if (close > i && text[close + 1] === '(') {
            const end = text.indexOf(')', close + 2)
            if (end > 0) {
              flush()
              const label = text.slice(i + 1, close)
              const href = text.slice(close + 2, end).trim()
              nodes.push(
                h(
                  'a',
                  {
                    key: `a${nodes.length}`,
                    href,
                    className: 'dsk-link',
                    onClick: (event) => {
                      event.preventDefault()
                      actions.link(href)
                    },
                  },
                  inline(label, actions),
                ),
              )
              i = end + 1
              continue
            }
          }
        }
        buffer += text[i]
        i += 1
      }
      flush()
      return nodes
    }

    function splitRow(line) {
      return line
        .replace(/^\s*\|/, '')
        .replace(/\|\s*$/, '')
        .split('|')
        .map((cell) => cell.trim())
    }

    function parseBlocks(source) {
      const text = String(source || '').replace(/\r\n/g, '\n')
      const lines = text.split('\n')
      const blocks = []
      let i = 0
      if (lines[0] === '---') {
        const end = lines.indexOf('---', 1)
        if (end > 0) {
          blocks.push({ type: 'meta', lines: lines.slice(1, end) })
          i = end + 1
        }
      }
      while (i < lines.length) {
        const line = lines[i]
        if (!line.trim()) {
          i += 1
          continue
        }
        const fence = line.match(/^(`{3,}|~{3,})(.*)$/)
        if (fence) {
          const marker = fence[1]
          const info = (fence[2] || '').trim()
          const lang = info.split(/\s+/)[0] || ''
          const closing = new RegExp(`^${marker[0]}{${marker.length},}\\s*$`)
          const code = []
          i += 1
          while (i < lines.length && !closing.test(lines[i])) {
            code.push(lines[i])
            i += 1
          }
          i += 1
          if (/^(math|latex|tex)$/i.test(lang)) blocks.push({ type: 'math', text: code.join('\n') })
          else blocks.push({ type: 'code', lang, text: code.join('\n') })
          continue
        }
        if (line.trim().startsWith('$$') || line.trim().startsWith('\\[')) {
          const trimmed = line.trim()
          const open = trimmed.startsWith('$$') ? '$$' : '\\['
          const close = open === '$$' ? '$$' : '\\]'
          const rest = trimmed.slice(open.length)
          const parts = []
          if (rest.trim().endsWith(close) && rest.trim().length > close.length) {
            blocks.push({ type: 'math', text: rest.trim().slice(0, -close.length).trim() })
            i += 1
            continue
          }
          if (rest.trim()) parts.push(rest)
          i += 1
          while (i < lines.length) {
            const current = lines[i]
            if (current.trim().endsWith(close)) {
              const cut = current.trim().slice(0, -close.length)
              if (cut.trim()) parts.push(cut)
              i += 1
              break
            }
            parts.push(current)
            i += 1
          }
          blocks.push({ type: 'math', text: parts.join('\n').trim() })
          continue
        }
        const heading = line.match(/^(#{1,6})\s+(.*)$/)
        if (heading) {
          blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].trim() })
          i += 1
          continue
        }
        if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
          blocks.push({ type: 'hr' })
          i += 1
          continue
        }
        if (/^\s*>/.test(line)) {
          const quote = []
          while (i < lines.length && /^\s*>/.test(lines[i])) {
            quote.push(lines[i].replace(/^\s*>\s?/, ''))
            i += 1
          }
          blocks.push({ type: 'quote', text: quote.join('\n') })
          continue
        }
        if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
          const items = []
          while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
            const match = lines[i].match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/)
            items.push({ indent: match[1].length, ordered: /\d/.test(match[2]), text: match[3] })
            i += 1
          }
          blocks.push({ type: 'list', items })
          continue
        }
        if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
          const header = splitRow(line)
          i += 2
          const rows = []
          while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
            rows.push(splitRow(lines[i]))
            i += 1
          }
          blocks.push({ type: 'table', header, rows })
          continue
        }
        const paragraph = [line]
        i += 1
        while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*>|\s*([-*+]|\d+\.)\s|\$\$|\\\[)/.test(lines[i])) {
          paragraph.push(lines[i])
          i += 1
        }
        blocks.push({ type: 'paragraph', text: paragraph.join('\n') })
      }
      return blocks
    }

    function renderList(items, actions) {
      const roots = []
      const stack = [{ indent: -1, node: { children: roots } }]
      for (const item of items) {
        while (stack.length > 1 && item.indent <= stack[stack.length - 1].indent) stack.pop()
        const entry = { ordered: item.ordered, text: item.text, children: [] }
        stack[stack.length - 1].node.children.push(entry)
        stack.push({ indent: item.indent, node: entry })
      }
      const renderNodes = (nodes) =>
        nodes.map((node, index) => {
          const Tag = node.ordered ? 'ol' : 'ul'
          const task = node.text.match(/^\[([ xX])\]\s+(.*)$/)
          return h(
            Tag,
            { key: `l${index}`, className: 'dsk-list' },
            h(
              'li',
              { key: 'li', className: task ? 'dsk-task' : undefined },
              task
                ? h(
                    React.Fragment,
                    null,
                    h('input', {
                      type: 'checkbox',
                      className: 'dsk-checkbox',
                      checked: task[1] !== ' ',
                      readOnly: true,
                      tabIndex: -1,
                    }),
                    ' ',
                    inline(task[2], actions),
                  )
                : inline(node.text, actions),
              node.children.length ? renderNodes(node.children) : null,
            ),
          )
        })
      return renderNodes(roots)
    }

    function Markdown({ content, actions }) {
      const blocks = useMemo(() => parseBlocks(content), [content])
      return h(
        'div',
        { className: 'dsk-md' },
        blocks.map((block, index) => {
          const key = `b${index}`
          if (block.type === 'meta') {
            return h(
              'details',
              { key, className: 'dsk-meta' },
              h('summary', null, 'frontmatter'),
              h('pre', null, block.lines.join('\n')),
            )
          }
          if (block.type === 'heading') {
            const Tag = `h${Math.min(block.level, 6)}`
            return h(Tag, { key, id: slugify(block.text) }, inline(block.text, actions))
          }
          if (block.type === 'code') {
            return h(
              'pre',
              { key, className: 'dsk-codeblock' },
              h('code', { 'data-lang': block.lang || undefined }, block.text),
            )
          }
          if (block.type === 'math') {
            return h('div', { key, className: 'dsk-math-wrap' }, renderMath(block.text, true))
          }
          if (block.type === 'hr') return h('hr', { key, className: 'dsk-hr' })
          if (block.type === 'quote') return h('blockquote', { key, className: 'dsk-quote' }, inline(block.text, actions))
          if (block.type === 'list') return h('div', { key, className: 'dsk-list-wrap' }, renderList(block.items, actions))
          if (block.type === 'table') {
            return h(
              'div',
              { key, className: 'dsk-table-wrap' },
              h(
                'table',
                { className: 'dsk-table' },
                h('thead', null, h('tr', null, block.header.map((cell, ci) => h('th', { key: ci }, inline(cell, actions))))),
                h(
                  'tbody',
                  null,
                  block.rows.map((row, ri) =>
                    h('tr', { key: ri }, row.map((cell, ci) => h('td', { key: ci }, inline(cell, actions)))),
                  ),
                ),
              ),
            )
          }
          return h('p', { key, className: 'dsk-p' }, inline(block.text, actions))
        }),
      )
    }

    // -------------------------------------------------------------------- css

    const CSS = `
.dsk-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 14px; }
.dsk-toolbar { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); flex: none; }
.dsk-title { font-weight: 600; margin-right: 4px; }
.dsk-spacer { flex: 1; }
.dsk-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 4px 10px; font-size: 13px; cursor: pointer; }
.dsk-btn:hover { border-color: var(--dsw-alias-border-l2); }
.dsk-btn:disabled { opacity: .5; cursor: default; }
.dsk-btn-primary { background: transparent; border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); font-weight: 600; }
.dsk-btn-primary:hover { background: var(--dsw-alias-bg-layer-1); }
.dsk-input { flex: 1; min-width: 80px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 5px 9px; font-size: 13px; outline: none; }
.dsk-input:focus { border-color: var(--dsw-alias-brand-primary); }
.dsk-body { display: flex; flex: 1; min-height: 0; }
.dsk-side { width: 268px; flex: none; border-right: 1px solid var(--dsw-alias-border-l1); overflow: auto; padding: 8px 4px 24px; }
.dsk-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.dsk-docbar { display: flex; align-items: center; gap: 8px; padding: 8px 16px; border-bottom: 1px solid var(--dsk-border, var(--dsw-alias-border-l1)); font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsk-content { flex: 1; overflow: auto; padding: 20px 28px 60px; }
.dsk-row { display: flex; align-items: center; gap: 4px; width: 100%; text-align: left; border: 0; background: transparent; color: var(--dsw-alias-label-primary); font-size: 13px; padding: 4px 8px; border-radius: 5px; cursor: pointer; }
.dsk-row:hover { background: var(--dsw-alias-bg-layer-1); }
.dsk-row.dsk-active { background: var(--dsw-alias-bg-layer-2); }
.dsk-caret { width: 12px; color: var(--dsw-alias-label-secondary); font-size: 10px; }
.dsk-node-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsk-hits { padding: 6px 8px; }
.dsk-hit { display: block; width: 100%; text-align: left; border: 0; background: transparent; color: var(--dsw-alias-label-primary); padding: 6px 8px; border-radius: 5px; cursor: pointer; font-size: 12px; }
.dsk-hit:hover { background: var(--dsw-alias-bg-layer-1); }
.dsk-hit-path { color: var(--dsw-alias-label-secondary); font-size: 11px; display: block; }
.dsk-hit-line { color: var(--dsw-alias-label-secondary); margin-right: 4px; }
.dsk-editor { width: 100%; height: 100%; min-height: 320px; resize: none; box-sizing: border-box; border: 0; outline: none; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 13px; line-height: 1.65; padding: 16px 20px; tab-size: 2; }
.dsk-md h1, .dsk-md h2, .dsk-md h3, .dsk-md h4 { line-height: 1.35; margin: 1.3em 0 .55em; }
.dsk-md h1 { font-size: 22px; } .dsk-md h2 { font-size: 18px; } .dsk-md h3 { font-size: 16px; } .dsk-md h4 { font-size: 14px; }
.dsk-md p { margin: .6em 0; line-height: 1.7; }
.dsk-md ul, .dsk-md ol { margin: .5em 0; padding-left: 1.4em; line-height: 1.7; }
.dsk-md li { margin: .2em 0; }
.dsk-link, .dsk-wikilink { color: var(--dsw-alias-brand-primary, #7aa2ff); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.dsk-link:hover, .dsk-wikilink:hover { filter: brightness(1.15); }
.dsk-inline-code { background: var(--dsw-alias-bg-layer-2); border-radius: 4px; padding: 1px 5px; font-family: ui-monospace, Consolas, monospace; font-size: 12.5px; }
.dsk-codeblock { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 12px 14px; overflow: auto; font-size: 12.5px; line-height: 1.6; }
.dsk-math-wrap { margin: 14px 0; overflow-x: auto; overflow-y: hidden; }
.dsk-math-block { display: block; }
.dsk-math-block math { display: block; text-align: center; margin: 0 auto; font-size: 1.06em; }
.dsk-math-inline { display: inline-block; vertical-align: middle; padding: 0 1px; }
.dsk-math-inline math { font-size: 1.04em; }
.dsk-md math { font-family: "Cambria Math", "STIX Two Math", "Noto Sans Math", math; line-height: normal; text-indent: 0; }
.dsk-math-error { color: var(--dsw-alias-state-error-primary); font-family: ui-monospace, Consolas, monospace; font-size: 12.5px; white-space: pre-wrap; }
.dsk-codeblock code { font-family: ui-monospace, Consolas, monospace; }
.dsk-quote { margin: .8em 0; padding: .2em 0 .2em 12px; border-left: 3px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.dsk-table-wrap { overflow: auto; margin: .8em 0; }
.dsk-table { border-collapse: collapse; font-size: 13px; }
.dsk-table th, .dsk-table td { border: 1px solid var(--dsw-alias-border-l1); padding: 5px 10px; text-align: left; }
.dsk-table th { background: var(--dsw-alias-bg-layer-1); }
.dsk-hr { border: 0; border-top: 1px solid var(--dsw-alias-border-l1); margin: 1.2em 0; }
.dsk-meta { margin: .4em 0 1em; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsk-meta summary { cursor: pointer; }
.dsk-meta pre { background: var(--dsw-alias-bg-layer-1); padding: 8px 10px; border-radius: 6px; overflow: auto; }
.dsk-image { color: var(--dsw-alias-label-secondary); font-style: italic; }
.dsk-empty { padding: 40px 24px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.8; }
.dsk-error { margin: 10px 16px; padding: 8px 12px; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); font-size: 12px; white-space: pre-wrap; }
.dsk-status { flex: none; display: flex; gap: 12px; padding: 6px 14px; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dsk-modal-mask { position: fixed; inset: 0; background: rgba(0,0,0,.42); display: flex; align-items: center; justify-content: center; z-index: 40; }
.dsk-modal { box-sizing: border-box; width: 440px; max-width: min(92vw, 640px); background: var(--dsw-alias-bg-overlay); border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; padding: 18px 20px 16px; box-shadow: 0 12px 40px rgba(0,0,0,.35); }
.dsk-modal-wide { width: 600px; }
.dsk-modal h3 { margin: 0 0 12px; font-size: 15px; }
.dsk-modal-desc { color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.7; margin-bottom: 4px; }
.dsk-modal-label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsk-modal-current { margin-top: 12px; }
.dsk-modal-current code { display: block; box-sizing: border-box; width: 100%; margin-top: 4px; padding: 8px 10px; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-primary); font-family: ui-monospace, Consolas, monospace; font-size: 12.5px; line-height: 1.5; white-space: pre-wrap; word-break: break-all; user-select: text; }
.dsk-modal .dsk-input { display: block; box-sizing: border-box; width: 100%; margin-top: 10px; padding: 8px 10px; font-size: 13px; }
.dsk-modal .dsk-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: .7; }
.dsk-modal-actions { display: flex; justify-content: flex-end; align-items: center; gap: 8px; margin-top: 18px; }
.dsk-import-options { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.dsk-import-option { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; box-sizing: border-box; text-align: left; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: 8px; padding: 10px 12px; cursor: pointer; }
.dsk-import-option:hover { border-color: var(--dsw-alias-brand-primary); }
.dsk-import-option-title { font-size: 13px; font-weight: 600; }
.dsk-import-option-desc { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsk-ctx-mask { position: fixed; inset: 0; z-index: 60; }
.dsk-ctx { position: fixed; min-width: 176px; background: var(--dsw-alias-bg-overlay); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 4px; box-shadow: 0 10px 30px rgba(0,0,0,.32); }
.dsk-ctx-item { display: block; width: 100%; text-align: left; border: 0; background: transparent; color: var(--dsw-alias-label-primary); font-size: 13px; padding: 7px 10px; border-radius: 5px; cursor: pointer; }
.dsk-ctx-item:hover { background: var(--dsw-alias-bg-layer-1); }
.dsk-ctx-sep { height: 1px; margin: 4px 6px; background: var(--dsw-alias-border-l1); }
.dsk-task { list-style: none; margin-left: -18px; }
.dsk-checkbox { margin: 0 5px 0 0; vertical-align: middle; pointer-events: none; }
.dsk-backlinks { margin-top: 36px; padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dsk-backlinks-title { font-size: 12px; color: var(--dsw-alias-label-secondary); margin-bottom: 6px; }
.dsk-backlink { display: block; width: 100%; text-align: left; border: 0; background: transparent; color: var(--dsw-alias-label-primary); padding: 5px 8px; border-radius: 5px; cursor: pointer; font-size: 12.5px; }
.dsk-backlink:hover { background: var(--dsw-alias-bg-layer-1); }
.dsk-backlink-path { color: var(--dsw-alias-label-secondary); font-size: 11px; display: block; }
.dsk-icon { display: block; }
`

    // ------------------------------------------------------------- components

    function icon(size, active) {
      const color = active ? 'var(--dsw-alias-brand-primary)' : 'currentColor'
      return h(
        'svg',
        { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', className: 'dsk-icon', 'aria-hidden': true },
        h('path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H11v18H6.5A2.5 2.5 0 0 1 4 18.5z', stroke: color, strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('path', { d: 'M20 5.5A2.5 2.5 0 0 0 17.5 3H13v18h4.5a2.5 2.5 0 0 0 2.5-2.5z', stroke: color, strokeWidth: 1.6, strokeLinejoin: 'round' }),
      )
    }

    function PanelIcon({ size, active }) {
      return icon(size || 16, !!active)
    }

    function Tree({ entries, depth, expanded, onToggle, onOpen, onPick, onContext, selected, picked }) {
      const activePath = picked ? picked.path : selected
      return h(
        'div',
        null,
        entries.map((node) => {
          if (node.type === 'dir') {
            const open = expanded.has(node.path)
            return h(
              'div',
              { key: node.path },
              h(
                'button',
                {
                  type: 'button',
                  className: `dsk-row${activePath === node.path ? ' dsk-active' : ''}`,
                  style: { paddingLeft: 8 + depth * 12 },
                  onClick: () => {
                    onPick(node)
                    onToggle(node.path)
                  },
                  onContextMenu: (event) => {
                    event.preventDefault()
                    onContext(node, event)
                  },
                },
                h('span', { className: 'dsk-caret' }, open ? '▾' : '▸'),
                h('span', { className: 'dsk-node-name' }, node.name),
              ),
              open && node.children
                ? h(Tree, { entries: node.children, depth: depth + 1, expanded, onToggle, onOpen, onPick, onContext, selected, picked })
                : null,
            )
          }
          return h(
            'button',
            {
              key: node.path,
              type: 'button',
              className: `dsk-row${activePath === node.path ? ' dsk-active' : ''}`,
              style: { paddingLeft: 8 + depth * 12 + 16 },
              onClick: () => {
                onPick(node)
                onOpen(node.path)
              },
              onContextMenu: (event) => {
                event.preventDefault()
                onContext(node, event)
              },
            },
            h('span', { className: 'dsk-node-name' }, node.name.replace(DOC_RE, '')),
          )
        }),
      )
    }

    function Modal({ title, value, placeholder, confirmText, description, showInput = true, extraText, onExtra, wide = false, onChange, onCancel, onConfirm }) {
      const inputRef = useRef(null)
      useEffect(() => {
        if (showInput && inputRef.current) inputRef.current.focus()
      }, [])
      return h(
        'div',
        { className: 'dsk-modal-mask', onClick: onCancel },
        h(
          'div',
          { className: `dsk-modal${wide ? ' dsk-modal-wide' : ''}`, onClick: (event) => event.stopPropagation() },
          h('h3', null, title),
          description ? h('div', { className: 'dsk-modal-desc' }, description) : null,
          showInput
            ? h('input', {
                ref: inputRef,
                className: 'dsk-input',
                value,
                placeholder,
                onChange: (event) => onChange(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') onConfirm()
                  if (event.key === 'Escape') onCancel()
                },
              })
            : null,
          h(
            'div',
            { className: 'dsk-modal-actions' },
            h('button', { type: 'button', className: 'dsk-btn', onClick: onCancel }, '取消'),
            extraText ? h('button', { type: 'button', className: 'dsk-btn', onClick: onExtra }, extraText) : null,
            h('button', { type: 'button', className: 'dsk-btn dsk-btn-primary', onClick: onConfirm }, confirmText || '确定'),
          ),
        ),
      )
    }

    function ContextMenu({ x, y, items, onClose }) {
      const width = 200
      const height = items.length * 34 + 10
      const left = Math.max(8, Math.min(x, (window.innerWidth || 1200) - width - 8))
      const top = Math.max(8, Math.min(y, (window.innerHeight || 800) - height - 8))
      useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape') onClose()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])
      return h(
        'div',
        {
          className: 'dsk-ctx-mask',
          onClick: onClose,
          onContextMenu: (event) => {
            event.preventDefault()
            onClose()
          },
        },
        h(
          'div',
          { className: 'dsk-ctx', style: { left, top }, onClick: (event) => event.stopPropagation() },
          items.map((item, index) =>
            item === '-'
              ? h('div', { key: `sep${index}`, className: 'dsk-ctx-sep' })
              : h(
                  'button',
                  {
                    key: `item${index}`,
                    type: 'button',
                    className: 'dsk-ctx-item',
                    onClick: () => {
                      onClose()
                      item.onClick()
                    },
                  },
                  item.label,
                ),
          ),
        ),
      )
    }

    function ImportOption({ title, desc, onClick }) {
      return h(
        'button',
        { type: 'button', className: 'dsk-import-option', onClick },
        h('span', { className: 'dsk-import-option-title' }, title),
        h('span', { className: 'dsk-import-option-desc' }, desc),
      )
    }

    function ImportDialog({ onClose, onBundled, onFiles, onFolder }) {
      return h(
        'div',
        { className: 'dsk-modal-mask', onClick: onClose },
        h(
          'div',
          { className: 'dsk-modal dsk-modal-wide', onClick: (event) => event.stopPropagation() },
          h('h3', null, '导入 Markdown'),
          h(
            'div',
            { className: 'dsk-modal-desc' },
            '把 Markdown 放进知识库。你自己选的文件会存到 ',
            h('code', null, 'imports/<时间戳>/'),
            '，选文件夹会保留子目录结构。',
          ),
          h(
            'div',
            { className: 'dsk-import-options' },
            h(ImportOption, { title: '选择 Markdown 文件…', desc: '.md / .markdown / .txt，可多选（.txt 会改名成 .md）', onClick: onFiles }),
            h(ImportOption, { title: '选择文件夹…', desc: '导入整个文件夹里的 Markdown，保留子目录', onClick: onFolder }),
            h(ImportOption, { title: '导入 DSH 内置文档', desc: '官方中文文档 → reference/，增量同步，不覆盖手改', onClick: onBundled }),
          ),
          h(
            'div',
            { className: 'dsk-modal-actions' },
            h('button', { type: 'button', className: 'dsk-btn', onClick: onClose }, '取消'),
          ),
        ),
      )
    }

    function KnowledgePanel() {
      const [status, setStatus] = useState(null)
      const [entries, setEntries] = useState([])
      const [expanded, setExpanded] = useState(() => new Set())
      const [selected, setSelected] = useState(null)
      const [picked, setPicked] = useState(null)
      const [doc, setDoc] = useState(null)
      const [mode, setMode] = useState('view')
      const [draft, setDraft] = useState('')
      const [dirty, setDirty] = useState(false)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [notice, setNotice] = useState(null)
      const [query, setQuery] = useState('')
      const [hits, setHits] = useState(null)
      const [modal, setModal] = useState(null)
      const [menu, setMenu] = useState(null)
      const [backlinks, setBacklinks] = useState(null)
      const [importOpen, setImportOpen] = useState(false)

      const selectedRef = useRef(null)
      selectedRef.current = selected
      const fileInputRef = useRef(null)
      const dirInputRef = useRef(null)
      const contentRef = useRef(null)
      const scrollPositions = useRef({})
      const restoringScroll = useRef(false)
      const scrollPersistTimer = useRef(null)

      const refresh = useCallback(async (pathValue) => {
        try {
          const tree = await getJson(`/tree?path=${encodeURIComponent(pathValue || '')}`)
          setEntries(tree.entries || [])
        } catch (err) {
          setError(err.message)
        }
      }, [])

      useEffect(() => {
        let alive = true
        ;(async () => {
          try {
            const info = await getJson('/status')
            if (!alive) return
            setStatus(info)
            await refresh('')
          } catch (err) {
            if (alive) setError(`无法连接知识库服务：${err.message}`)
          }
        })()
        return () => {
          alive = false
        }
      }, [refresh])

      // ---- reading position: scroll offset per page, per knowledge root ----

      useEffect(() => {
        if (!status) return
        try {
          const raw = window.localStorage.getItem(`dsh-knowledge:pos:${status.root}`)
          const parsed = raw ? JSON.parse(raw) : {}
          scrollPositions.current = parsed && typeof parsed === 'object' ? parsed : {}
        } catch {
          scrollPositions.current = {}
        }
      }, [status])

      const onContentScroll = useCallback(() => {
        if (!selected || mode !== 'view' || restoringScroll.current) return
        const el = contentRef.current
        if (!el) return
        scrollPositions.current[selected] = el.scrollTop
        if (scrollPersistTimer.current) clearTimeout(scrollPersistTimer.current)
        scrollPersistTimer.current = setTimeout(() => {
          try {
            window.localStorage.setItem(`dsh-knowledge:pos:${status ? status.root : ''}`, JSON.stringify(scrollPositions.current))
          } catch {
            /* storage may be unavailable */
          }
        }, 300)
      }, [selected, mode, status])

      useEffect(() => {
        const el = contentRef.current
        if (!el) return undefined
        restoringScroll.current = true
        el.scrollTop = mode === 'view' ? scrollPositions.current[selected] || 0 : 0
        const timer = setTimeout(() => {
          restoringScroll.current = false
        }, 150)
        return () => clearTimeout(timer)
      }, [doc, mode, selected])

      const loadFile = useCallback(async (pathValue) => {
        setBusy(true)
        setError(null)
        try {
          const file = await getJson(`/file?path=${encodeURIComponent(pathValue)}`)
          setSelected(pathValue)
          setPicked({ path: pathValue, type: 'file' })
          setDoc(file)
          setDraft(file.content)
          setDirty(false)
          setMode('view')
          setHits(null)
          return true
        } catch (err) {
          setError(err.message)
          return false
        } finally {
          setBusy(false)
        }
      }, [])

      const openFile = useCallback(
        (pathValue) => {
          if (dirty && pathValue !== selected) {
            setModal({
              kind: 'unsaved',
              title: '有未保存的修改',
              description: `「${selected}」还有没保存的改动。要先保存再打开 ${pathValue} 吗？`,
              confirm: '保存并打开',
              extraText: '放弃修改',
              next: pathValue,
            })
            return undefined
          }
          return loadFile(pathValue)
        },
        [dirty, selected, loadFile],
      )

      const save = useCallback(async () => {
        if (!selected) return
        setBusy(true)
        setError(null)
        try {
          await postJson('/file', { path: selected, content: draft, expectedMtime: doc ? doc.mtime : undefined })
          const fresh = await getJson(`/file?path=${encodeURIComponent(selected)}`)
          setDoc(fresh)
          setDraft(fresh.content)
          setDirty(false)
          setMode('view')
          setNotice('已保存')
          setTimeout(() => setNotice(null), 1500)
        } catch (err) {
          if (err.code === 'CONFLICT') {
            setError('文件在打开后已被其他程序修改。请先「重新载入」，或再次保存以覆盖。')
          } else {
            setError(err.message)
          }
        } finally {
          setBusy(false)
        }
      }, [selected, draft, doc])

      const manualRefresh = useCallback(async () => {
        setBusy(true)
        try {
          const info = await getJson('/status')
          setStatus(info)
          await refresh('')
          if (selected && !dirty) await loadFile(selected)
          setNotice(dirty ? '目录已刷新；有未保存修改，当前页面未重新载入' : '已刷新')
          setTimeout(() => setNotice(null), 2200)
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }, [refresh, loadFile, selected, dirty])

      const toggleExpand = useCallback((pathValue) => {
        setExpanded((prev) => {
          const next = new Set(prev)
          if (next.has(pathValue)) next.delete(pathValue)
          else next.add(pathValue)
          return next
        })
      }, [])

      // remember what the user was looking at, per knowledge root
      useEffect(() => {
        if (!status) return
        try {
          const raw = window.localStorage.getItem(`dsh-knowledge:ui:${status.root}`)
          if (!raw) return
          const saved = JSON.parse(raw)
          if (Array.isArray(saved.expanded)) setExpanded(new Set(saved.expanded))
          if (typeof saved.selected === 'string' && saved.selected) {
            loadFile(saved.selected).then((ok) => {
              if (!ok) {
                setSelected(null)
                setPicked(null)
                setError(null)
                setNotice('上次打开的页面已不存在，已清除记录')
                setTimeout(() => setNotice(null), 3000)
              }
            })
          }
        } catch {
          /* ignore malformed state */
        }
      }, [status, loadFile])

      useEffect(() => {
        if (!status) return
        try {
          window.localStorage.setItem(
            `dsh-knowledge:ui:${status.root}`,
            JSON.stringify({ selected, expanded: Array.from(expanded) }),
          )
        } catch {
          /* storage may be unavailable */
        }
      }, [status, selected, expanded])

      useEffect(() => {
        if (!selected) {
          setBacklinks(null)
          return undefined
        }
        let alive = true
        getJson(`/backlinks?path=${encodeURIComponent(selected)}`)
          .then((result) => {
            if (alive) setBacklinks(result.refs || [])
          })
          .catch(() => {})
        return () => {
          alive = false
        }
      }, [selected, doc ? doc.mtime : 0])

      const pickNode = useCallback((node) => {
        setPicked({ path: node.path, type: node.type })
      }, [])

      const openContext = useCallback((node, event) => {
        setPicked({ path: node.path, type: node.type })
        setMenu({ x: event.clientX, y: event.clientY, node })
      }, [])

      const doSearch = useCallback(async (value) => {
        const q = value.trim()
        if (!q) {
          setHits(null)
          return
        }
        try {
          const found = await getJson(`/search?q=${encodeURIComponent(q)}&limit=50`)
          setHits(found.hits || [])
        } catch (err) {
          setError(err.message)
        }
      }, [])

      useEffect(() => {
        if (!query.trim()) {
          setHits(null)
          return undefined
        }
        const timer = setTimeout(() => doSearch(query), 260)
        return () => clearTimeout(timer)
      }, [query, doSearch])

      useEffect(() => {
        const onKey = (event) => {
          const ctrl = event.ctrlKey || event.metaKey
          if (ctrl && event.key.toLowerCase() === 's') {
            event.preventDefault()
            if (mode === 'edit') save()
          }
          if (ctrl && event.key.toLowerCase() === 'e') {
            event.preventDefault()
            if (mode === 'edit') {
              if (dirty) {
                setNotice('有未保存修改：请先保存，或点「取消」放弃')
                setTimeout(() => setNotice(null), 2500)
                return
              }
              setMode('view')
            } else if (selected) {
              setMode('edit')
            }
          }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [mode, save, dirty, selected])

      const resolveLink = useCallback(
        (href) => {
          if (/^[a-z]+:/i.test(href) || href.startsWith('#')) {
            if (href.startsWith('#')) return
            window.open(href, '_blank', 'noopener')
            return
          }
          const [rawPath, anchor] = href.split('#')
          if (!rawPath) return
          const baseDir = (selected || '').includes('/') ? selected.slice(0, selected.lastIndexOf('/')) : ''
          const parts = rawPath.startsWith('/') ? rawPath.slice(1).split('/') : `${baseDir}/${rawPath}`.split('/')
          const stack = []
          for (const part of parts) {
            if (!part || part === '.') continue
            if (part === '..') stack.pop()
            else stack.push(part)
          }
          let target = stack.join('/')
          if (!DOC_RE.test(target)) target = `${target}.md`
          const pending = openFile(target)
          if (pending && typeof pending.then === 'function') {
            pending.then(() => {
              if (anchor) {
                const element = document.getElementById(anchor)
                if (element && element.scrollIntoView) element.scrollIntoView({ block: 'start' })
              }
            })
          }
        },
        [openFile, selected],
      )

      const openWiki = useCallback(
        async (name) => {
          const wanted = name.trim().toLowerCase()
          const matches = []
          const scan = (nodes) => {
            for (const node of nodes) {
              if (node.type === 'dir' && node.children) scan(node.children)
              else if (node.type === 'file') {
                const base = node.name.replace(DOC_RE, '').toLowerCase()
                if (base === wanted || node.path.toLowerCase() === wanted) matches.push(node)
              }
            }
          }
          scan(entries)
          if (matches.length >= 1) {
            await openFile(matches[0].path)
            return
          }
          setModal({ kind: 'new', title: `新建页面「${name}」`, value: `${name}.md`, placeholder: '相对路径，例如 01-入门/新页面.md', confirm: '新建' })
        },
        [entries, openFile],
      )

      const actions = useMemo(() => ({ link: resolveLink, wiki: openWiki }), [resolveLink, openWiki])

      const runImport = useCallback(async () => {
        setBusy(true)
        setError(null)
        try {
          const result = await postJson('/import', {})
          setNotice(`导入完成：新增 ${result.imported}，更新 ${result.updated}，跳过 ${result.skipped}，冲突 ${result.conflicts.length}`)
          await refresh('')
          setTimeout(() => setNotice(null), 6000)
        } catch (err) {
          setError(`导入失败：${err.message}`)
        } finally {
          setBusy(false)
        }
      }, [refresh])

      const doImportFiles = useCallback(async (fileList) => {
        const pickedFiles = Array.from(fileList || [])
        if (!pickedFiles.length) return
        setImportOpen(false)
        setBusy(true)
        setError(null)
        try {
          const files = []
          let skipped = 0
          for (const file of pickedFiles) {
            if (!/\.(md|markdown|txt)$/i.test(file.name) || file.size > 2 * 1024 * 1024) {
              skipped += 1
              continue
            }
            files.push({ path: file.webkitRelativePath || file.name, content: await file.text() })
          }
          if (!files.length) {
            setError('没有可导入的 Markdown 文件（只接受 .md / .markdown / .txt，单个不超过 2 MB）')
            return
          }
          const result = await postJson('/import-files', { files })
          await refresh('')
          setExpanded((prev) => {
            const next = new Set(prev)
            next.add('imports')
            next.add(result.dir)
            return next
          })
          setNotice(
            `已导入 ${result.imported} 篇到 ${result.dir}${skipped ? `，另有 ${skipped} 个被跳过` : ''}`,
          )
          setTimeout(() => setNotice(null), 5000)
          if (result.files && result.files.length) await loadFile(result.files[0])
        } catch (err) {
          setError(`导入失败：${err.message}`)
        } finally {
          setBusy(false)
        }
      }, [refresh, loadFile])

      const submitModal = useCallback(async () => {
        if (!modal) return
        if (modal.kind === 'import') {
          setModal(null)
          await runImport()
          return
        }
        if (modal.kind === 'unsaved') {
          setModal(null)
          await save()
          await loadFile(modal.next)
          return
        }
        if (modal.kind === 'settings') {
          const nextRoot = (modal.value || '').trim()
          if (!nextRoot) return
          setBusy(true)
          setError(null)
          try {
            const result = await postJson('/settings', { root: nextRoot })
            setModal(null)
            setNotice(`正在切换到 ${result.root} …`)
            let tries = 0
            const poll = async () => {
              tries += 1
              try {
                const info = await getJson('/status')
                if (info.root === result.root) {
                  setStatus(info)
                  setExpanded(new Set())
                  setSelected(null)
                  setDoc(null)
                  setDraft('')
                  setDirty(false)
                  setMode('view')
                  setPicked(null)
                  await refresh('')
                  setNotice(`已切换根目录：${info.root}`)
                  setTimeout(() => setNotice(null), 3000)
                  return
                }
              } catch {
                /* plugin may be restarting */
              }
              if (tries < 20) setTimeout(poll, 400)
            }
            poll()
          } catch (err) {
            setError(err.message)
          } finally {
            setBusy(false)
          }
          return
        }
        const node = modal.target || picked || (selected ? { path: selected, type: 'file' } : null)
        if (modal.kind === 'delete') {
          if (!node) return
          setBusy(true)
          setError(null)
          try {
            await postJson('/delete', { path: node.path })
            const inside = selected && (selected === node.path || (node.type === 'dir' && selected.startsWith(`${node.path}/`)))
            if (inside) {
              setSelected(null)
              setDoc(null)
              setMode('view')
              setDraft('')
              setDirty(false)
            }
            setPicked(null)
            setModal(null)
            await refresh('')
          } catch (err) {
            setError(err.message)
          } finally {
            setBusy(false)
          }
          return
        }
        const value = (modal.value || '').trim()
        if (!value && modal.kind !== 'move') return
        if (modal.kind === 'rename' && (value.includes('/') || value.includes('\\'))) {
          setError('重命名只改名称，不要包含目录；父目录保持不变。')
          return
        }
        setBusy(true)
        setError(null)
        try {
          if (modal.kind === 'new') {
            const target = DOC_RE.test(value) ? value : `${value}.md`
            await postJson('/file', { path: target, content: `# ${value.replace(DOC_RE, '').split('/').pop()}\n\n` })
            await refresh('')
            await loadFile(target)
          } else if (modal.kind === 'mkdir') {
            await postJson('/mkdir', { path: value })
            await refresh('')
            setExpanded((prev) => new Set(prev).add(value))
            setPicked({ path: value, type: 'dir' })
          } else if (modal.kind === 'move' && node) {
            const destDir = value.replace(/^\/+|\/+$/g, '')
            const dest = destDir ? `${destDir}/${baseOf(node.path)}` : baseOf(node.path)
            if (dest === node.path) {
              setModal(null)
              return
            }
            if (node.type === 'dir' && dest.startsWith(`${node.path}/`)) {
              setError('不能把文件夹移动到它自己里面。')
              return
            }
            await postJson('/rename', { from: node.path, to: dest })
            if (node.type === 'dir') {
              const movedDoc = selected && selected.startsWith(`${node.path}/`) ? `${dest}${selected.slice(node.path.length)}` : null
              setPicked({ path: dest, type: 'dir' })
              await refresh('')
              if (movedDoc) await loadFile(movedDoc)
              else setExpanded((prev) => new Set(prev).add(dest))
            } else {
              await refresh('')
              if (selected === node.path) await loadFile(dest)
              else setPicked({ path: dest, type: 'file' })
            }
          } else if (modal.kind === 'rename' && node) {
            const parent = parentOf(node.path)
            let dest = parent ? `${parent}/${value}` : value
            if (node.type === 'dir') {
              await postJson('/rename', { from: node.path, to: dest })
              const movedDoc = selected && selected.startsWith(`${node.path}/`) ? `${dest}${selected.slice(node.path.length)}` : null
              setPicked({ path: dest, type: 'dir' })
              await refresh('')
              if (movedDoc) await loadFile(movedDoc)
              else setExpanded((prev) => new Set(prev).add(dest))
            } else {
              if (!DOC_RE.test(dest)) dest = `${dest}.md`
              await postJson('/rename', { from: node.path, to: dest })
              await refresh('')
              if (selected === node.path) await loadFile(dest)
              else setPicked({ path: dest, type: 'file' })
            }
          }
          setModal(null)
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }, [modal, picked, selected, refresh, openFile, loadFile, save, runImport])

      const menuItems = (node) => {
        if (node.type === 'dir') {
          return [
            { label: '新建页面', onClick: () => setModal({ kind: 'new', title: `在 ${node.name} 下新建页面`, value: `${node.path}/`, placeholder: '相对路径，例如 新页面.md', confirm: '新建' }) },
            { label: '新建文件夹', onClick: () => setModal({ kind: 'mkdir', title: `在 ${node.name} 下新建文件夹`, value: `${node.path}/`, placeholder: '文件夹相对路径', confirm: '创建' }) },
            '-',
            { label: '重命名文件夹', onClick: () => setModal({ kind: 'rename', target: node, title: '重命名文件夹', value: baseOf(node.path), description: `只改文件夹名称，位置不变${parentOf(node.path) ? `（仍在 ${parentOf(node.path)} 下）` : '（仍在根目录）'}。`, confirm: '重命名' }) },
            { label: '移动到…', onClick: () => setModal({ kind: 'move', target: node, title: '移动文件夹', value: parentOf(node.path), placeholder: '目标目录（相对知识库根），留空表示根目录', description: '整个文件夹连同内容一起移动；名称不变。', confirm: '移动' }) },
            { label: '删除文件夹', onClick: () => setModal({ kind: 'delete', target: node, title: '删除文件夹', description: `将把目录 ${node.path} 及其全部内容移到 _meta/.trash/，不会立即物理删除。`, confirm: '删除' }) },
          ]
        }
        return [
          { label: '打开', onClick: () => openFile(node.path) },
          { label: '重命名文件', onClick: () => setModal({ kind: 'rename', target: node, title: '重命名文件', value: baseOf(node.path), placeholder: '新文件名', description: '只改文件名，位置不变。', confirm: '重命名' }) },
          { label: '移动到…', onClick: () => setModal({ kind: 'move', target: node, title: '移动文件', value: parentOf(node.path), placeholder: '目标目录（相对知识库根），留空表示根目录', description: `把 ${baseOf(node.path)} 移到另一个目录；文件名不变。`, confirm: '移动' }) },
          '-',
          { label: '删除页面', onClick: () => setModal({ kind: 'delete', target: node, title: '删除页面', description: `将把 ${node.path} 移到 _meta/.trash/，不会立即物理删除。`, confirm: '删除' }) },
        ]
      }

      const target = picked || (selected ? { path: selected, type: 'file' } : null)
      const title = target ? target.path.split('/').pop().replace(DOC_RE, '') : '知识库'

      return h(
        'div',
        { className: 'dsk-panel' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'dsk-toolbar' },
          h('span', { className: 'dsk-title' }, title),
          h('input', {
            className: 'dsk-input',
            style: { maxWidth: 260 },
            placeholder: '搜索知识库…',
            value: query,
            onChange: (event) => setQuery(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter') doSearch(query)
            },
          }),
          h('span', { className: 'dsk-spacer' }),
          h('button', {
            type: 'button',
            className: 'dsk-btn',
            disabled: busy,
            onClick: () => {
              let base = ''
              if (picked && picked.type === 'dir') base = `${picked.path}/`
              else if (selected && selected.includes('/')) base = `${selected.slice(0, selected.lastIndexOf('/'))}/`
              setModal({ kind: 'new', title: '新建页面', value: base, placeholder: '相对路径，例如 01-入门/新页面.md', confirm: '新建' })
            },
          }, '新建'),
          h('button', {
            type: 'button',
            className: 'dsk-btn',
            disabled: busy,
            onClick: () => {
              let base = ''
              if (picked && picked.type === 'dir') base = `${picked.path}/`
              else if (selected && selected.includes('/')) base = `${selected.slice(0, selected.lastIndexOf('/'))}/`
              setModal({ kind: 'mkdir', title: '新建文件夹', value: base, placeholder: '文件夹路径，例如 01-入门', confirm: '创建' })
            },
          }, '新建文件夹'),
          h('button', {
            type: 'button',
            className: 'dsk-btn',
            disabled: busy,
            onClick: () => setImportOpen(true),
          }, '导入…'),
          h('button', {
            type: 'button',
            className: 'dsk-btn',
            disabled: busy,
            title: '重新读取目录与当前页面',
            onClick: manualRefresh,
          }, '刷新'),
          h('button', {
            type: 'button',
            className: 'dsk-btn',
            disabled: busy,
            title: '知识库根目录设置',
            onClick: () =>
              setModal({
                kind: 'settings',
                title: '知识库根目录',
                value: status ? status.root : '',
                placeholder: '例如 D:\\knowledge 或 ~/notes',
                wide: true,
                extraText: '填入默认位置',
                description: h(
                  React.Fragment,
                  null,
                  h('div', null, '改成你想要的文件夹。可以写绝对路径，或以 ~ 开头（~ 表示用户主目录）。'),
                  h(
                    'div',
                    { className: 'dsk-modal-current' },
                    h('div', { className: 'dsk-modal-label' }, '当前根目录'),
                    h('code', null, status ? status.root : ''),
                  ),
                  h('div', { style: { marginTop: 10 } }, '确认后立即切换；旧目录里的文件不会被移动，切回去还在。'),
                ),
                confirm: '切换根目录',
              }),
          }, '设置'),
          mode === 'edit'
            ? h(
                React.Fragment,
                null,
                h('button', {
                  type: 'button',
                  className: 'dsk-btn',
                  disabled: busy,
                  onClick: () => {
                    setDraft(doc ? doc.content : '')
                    setDirty(false)
                    setMode('view')
                  },
                }, '取消'),
                h('button', { type: 'button', className: 'dsk-btn dsk-btn-primary', disabled: busy, onClick: save }, dirty ? '保存 *' : '保存'),
              )
            : h('button', {
                type: 'button',
                className: 'dsk-btn',
                disabled: !selected || (target && target.type === 'dir'),
                onClick: () => setMode('edit'),
              }, '编辑'),
        ),
        error ? h('div', { className: 'dsk-error' }, error) : null,
        notice ? h('div', { className: 'dsk-error', style: { borderColor: 'var(--dsw-alias-border-l1)', color: 'var(--dsw-alias-label-secondary)' } }, notice) : null,
        h(
          'div',
          { className: 'dsk-body' },
          h(
            'div',
            { className: 'dsk-side' },
            hits
              ? h(
                  'div',
                  { className: 'dsk-hits' },
                  hits.length === 0
                    ? h('div', { className: 'dsk-empty' }, '没有匹配。')
                    : hits.map((hit, index) =>
                        h(
                          'button',
                          {
                            key: `${hit.path}:${hit.line}:${index}`,
                            type: 'button',
                            className: 'dsk-hit',
                            onClick: () => openFile(hit.path),
                          },
                          h('span', { className: 'dsk-hit-path' }, hit.path),
                          h('span', { className: 'dsk-hit-line' }, `${hit.line}`),
                          hit.text,
                        ),
                      ),
                )
              : h(Tree, {
                  entries,
                  depth: 0,
                  expanded,
                  onToggle: toggleExpand,
                  onOpen: openFile,
                  onPick: pickNode,
                  onContext: openContext,
                  selected,
                  picked,
                }),
          ),
          h(
            'div',
            { className: 'dsk-main' },
            h(
              'div',
              { className: 'dsk-docbar' },
              h('span', null, selected || '未选择页面'),
              h('span', { className: 'dsk-spacer' }),
              doc ? h('span', null, `${(doc.content || '').length.toLocaleString()} 字符 · ${Math.max(1, Math.round((doc.size || 0) / 1024))} KB · ${new Date(doc.mtime).toLocaleString()}`) : null,
            ),
            h(
              'div',
              { className: 'dsk-content', ref: contentRef, onScroll: onContentScroll },
              mode === 'edit' && selected
                ? h('textarea', {
                    className: 'dsk-editor',
                    value: draft,
                    spellCheck: false,
                    onChange: (event) => {
                      setDraft(event.target.value)
                      setDirty(true)
                    },
                  })
                : doc
                  ? h(
                      React.Fragment,
                      null,
                      h(Markdown, { content: doc.content, actions }),
                      backlinks && backlinks.length
                        ? h(
                            'div',
                            { className: 'dsk-backlinks' },
                            h('div', { className: 'dsk-backlinks-title' }, `被 ${backlinks.length} 篇页面引用`),
                            backlinks.map((ref, index) =>
                              h(
                                'button',
                                {
                                  key: `${ref.path}:${ref.line}:${index}`,
                                  type: 'button',
                                  className: 'dsk-backlink',
                                  onClick: () => openFile(ref.path),
                                },
                                h('span', { className: 'dsk-backlink-path' }, `${ref.path}:${ref.line}`),
                                ref.text,
                              ),
                            ),
                          )
                        : null,
                    )
                  : h(
                      'div',
                      { className: 'dsk-empty' },
                      status
                        ? h(
                            'div',
                            null,
                            h('div', null, '知识库根目录：'),
                            h('code', null, status.root),
                            h('div', { style: { marginTop: 8 } }, `${status.docs} 篇页面 · ${status.dirs} 个目录${status.tools ? ` · ${status.tools} 个 agent 工具` : ''}`),
                            h('div', { style: { marginTop: 16 } }, '左侧选择一篇页面开始阅读；点「编辑」修改，「Ctrl+S」保存。'),
                            h('div', { style: { marginTop: 8 } }, '在文件或文件夹上点右键，可以重命名、删除、新建。'),
                            h('div', { style: { marginTop: 8 } }, '想导入自己的 Markdown，或 DSH 内置文档，点「导入…」。'),
                          )
                        : '正在连接知识库…',
                    ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'dsk-status' },
          h('span', null, status ? status.root : '未连接'),
          h('span', { className: 'dsk-spacer' }),
          h('span', null, busy ? '处理中…' : dirty ? '有未保存修改' : '就绪'),
        ),
        modal
          ? h(Modal, {
              title: modal.title,
              value: modal.value,
              placeholder: modal.placeholder,
              confirmText: modal.confirm,
              description: modal.description,
              wide: modal.wide === true,
              showInput: ['new', 'rename', 'mkdir', 'move', 'settings'].includes(modal.kind),
              extraText: modal.extraText,
              onExtra: () => {
                if (modal.kind === 'unsaved') {
                  setModal(null)
                  setDirty(false)
                  setMode('view')
                  loadFile(modal.next)
                }
                if (modal.kind === 'settings') {
                  setModal(Object.assign({}, modal, { value: '~/.dsh/knowledge' }))
                }
              },
              onChange: (value) => setModal(Object.assign({}, modal, { value })),
              onCancel: () => setModal(null),
              onConfirm: submitModal,
            })
          : null,
        menu
          ? h(ContextMenu, {
              x: menu.x,
              y: menu.y,
              items: menuItems(menu.node),
              onClose: () => setMenu(null),
            })
          : null,
        importOpen
          ? h(ImportDialog, {
              onClose: () => setImportOpen(false),
              onFiles: () => {
                setImportOpen(false)
                if (fileInputRef.current) fileInputRef.current.click()
              },
              onFolder: () => {
                setImportOpen(false)
                if (dirInputRef.current) dirInputRef.current.click()
              },
              onBundled: () => {
                setImportOpen(false)
                setModal({
                  kind: 'import',
                  title: '导入 DSH 内置文档',
                  description: '把 DSH 自带的官方中文文档复制到 reference/。已手改过的页面会被跳过，不会覆盖。首次约 100 篇。',
                  confirm: '开始导入',
                })
              },
            })
          : null,
        h('input', {
          type: 'file',
          accept: '.md,.markdown,.txt',
          multiple: true,
          style: { display: 'none' },
          ref: fileInputRef,
          onChange: (event) => {
            const files = event.target.files
            doImportFiles(files)
            event.target.value = ''
          },
        }),
        h('input', {
          type: 'file',
          multiple: true,
          webkitdirectory: '',
          directory: '',
          style: { display: 'none' },
          ref: dirInputRef,
          onChange: (event) => {
            const files = event.target.files
            doImportFiles(files)
            event.target.value = ''
          },
        }),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            { name: 'sidebar.panellist', id: 'knowledge', order: 30, label: () => '知识库' },
            PanelIcon,
          ),
        )
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: 'knowledge' }, KnowledgePanel),
        )
      },
    }
  },
})
