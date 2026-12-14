/**
 * dsh-knowledge — host half.
 *
 * Owns the knowledge base directory, exposes it over HTTP for the Client half,
 * and (when resolvable) registers agent tools that share the same implementation.
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

export const name = 'dsh-knowledge'
export const inject = ['webServer']

const API_PREFIX = '/dsh-knowledge/api'
const DOC_EXT = new Set(['.md', '.markdown'])
const HIDDEN = new Set(['_meta', 'node_modules'])

const DEFAULTS = {
  root: '~/.dsh/knowledge',
  maxFileBytes: 2 * 1024 * 1024,
  trash: true,
}

const STATUS_BY_CODE = {
  BAD_PATH: 400,
  OUTSIDE_ROOT: 403,
  BAD_REQUEST: 400,
  NOT_FOUND: 404,
  EXISTS: 409,
  CONFLICT: 409,
  TOO_LARGE: 413,
  IMPORT_UNAVAILABLE: 503,
  SETTINGS_UNAVAILABLE: 503,
  IO_ERROR: 500,
}

function fail(code, message) {
  const error = new Error(message || code)
  error.code = code
  return error
}

function expandRoot(value) {
  let raw = typeof value === 'string' && value.trim() ? value.trim() : DEFAULTS.root
  if (raw === '~') raw = os.homedir()
  else if (raw.startsWith('~/') || raw.startsWith('~\\')) raw = path.join(os.homedir(), raw.slice(2))
  return path.resolve(raw)
}

function insideRoot(root, rel) {
  if (typeof rel !== 'string') throw fail('BAD_PATH', 'path must be a string')
  if (rel.includes('\0')) throw fail('BAD_PATH', 'path contains a null byte')
  const cleaned = rel.replace(/\\/g, '/').replace(/^\/+/, '')
  if (cleaned.split('/').some((part) => part === '..')) throw fail('OUTSIDE_ROOT', 'path leaves the knowledge root')
  const abs = path.resolve(root, cleaned)
  const relative = path.relative(root, abs)
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw fail('OUTSIDE_ROOT', 'path leaves the knowledge root')
  return abs
}

function assertWritableName(rel) {
  const base = path.basename(rel)
  if (/[<>:"|?*]/.test(base)) throw fail('BAD_PATH', 'name contains a character Windows forbids')
  if (/[. ]$/.test(base)) throw fail('BAD_PATH', 'name may not end with a dot or space')
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i.test(base)) throw fail('BAD_PATH', 'name is reserved on Windows')
}

function send(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Length', Buffer.byteLength(body))
  res.end(body)
}

function sendError(res, error) {
  const code = error && error.code && STATUS_BY_CODE[error.code] ? error.code : 'IO_ERROR'
  const status = STATUS_BY_CODE[code] || 500
  send(res, status, { error: { code, message: String((error && error.message) || error) } })
}

function readJson(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(fail('TOO_LARGE', 'request body is too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(fail('BAD_REQUEST', 'request body is not valid JSON'))
      }
    })
    req.on('error', reject)
  })
}

function hashText(value) {
  return crypto.createHash('sha1').update(value).digest('hex')
}

function welcomePage() {
  return [
    '# 欢迎使用知识库',
    '',
    '- 左侧是目录，点击 `.md` 文件打开；点右上角「编辑」即可修改，`Ctrl+S` 保存。',
    '- 想查 DSH 自己的文档，点工具栏的「导入内置文档」，会复制到 `reference/`。',
    '- 这个目录就是硬盘上的普通文件夹，任何编辑器都能同时打开。',
    '',
    '目录约定见 [README.md](README.md)。',
    '',
  ].join('\n')
}

const README_PAGE = [
  '# 知识库说明',
  '',
  '## 目录',
  '',
  '- `reference/`：从 DSH 内置文档导入的页面，会被增量同步覆盖，不建议手改。',
  '- `_meta/`：导入清单与回收站，界面里不显示。',
  '- 其余目录：你自己的笔记，随便建。',
  '',
  '## 约定',
  '',
  '- 一页一个主题，80–200 行；太长就拆。',
  '- 页面之间用相对路径链接：`[标题](子目录/页面.md)`。',
  '- 顶部可以写 frontmatter：',
  '',
  '```',
  '---',
  'title: 页面标题',
  'tags: [dsh, 插件]',
  '---',
  '```',
  '',
].join('\n')

export function apply(ctx, config) {
  const cfg = { ...DEFAULTS, ...(config && typeof config === 'object' ? config : {}) }
  const root = expandRoot(cfg.root)
  let initError = null
  let toolCount = 0
  const ownEntry = (() => {
    try {
      return ctx.fiber && ctx.fiber.entry
    } catch {
      return undefined
    }
  })()

  try {
    fs.mkdirSync(root, { recursive: true })
    fs.mkdirSync(path.join(root, '_meta', '.trash'), { recursive: true })
    const readme = path.join(root, 'README.md')
    if (!fs.existsSync(readme)) fs.writeFileSync(readme, README_PAGE, 'utf8')
    const index = path.join(root, 'INDEX.md')
    if (!fs.existsSync(index)) fs.writeFileSync(index, welcomePage(), 'utf8')
  } catch (error) {
    initError = String((error && error.message) || error)
  }

  // ---- operations (the single implementation shared by HTTP and tools) ----

  function treeOf(rel, depth) {
    const abs = insideRoot(root, rel)
    let stat
    try {
      stat = fs.statSync(abs)
    } catch {
      throw fail('NOT_FOUND', 'directory does not exist')
    }
    if (!stat.isDirectory()) throw fail('BAD_REQUEST', 'not a directory')
    const entries = []
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || HIDDEN.has(entry.name)) continue
      if (entry.isSymbolicLink()) continue
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        const node = { name: entry.name, path: childRel, type: 'dir' }
        if (depth < 8) {
          try {
            node.children = treeOf(childRel, depth + 1)
          } catch {
            node.children = []
          }
        }
        entries.push(node)
      } else if (DOC_EXT.has(path.extname(entry.name).toLowerCase())) {
        const info = fs.statSync(path.join(abs, entry.name))
        entries.push({ name: entry.name, path: childRel, type: 'file', size: info.size, mtime: info.mtimeMs })
      }
    }
    entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'zh') : a.type === 'dir' ? -1 : 1))
    return entries
  }

  function readDoc(rel) {
    const abs = insideRoot(root, rel)
    assertWritableName(rel)
    let stat
    try {
      stat = fs.statSync(abs)
    } catch {
      throw fail('NOT_FOUND', 'file does not exist')
    }
    if (!stat.isFile()) throw fail('BAD_REQUEST', 'not a file')
    if (!DOC_EXT.has(path.extname(abs).toLowerCase())) throw fail('BAD_REQUEST', 'only Markdown files can be read')
    const limit = Math.max(1024, Number(cfg.maxFileBytes) || DEFAULTS.maxFileBytes)
    const size = stat.size
    const take = Math.min(size, limit)
    const buffer = Buffer.alloc(take)
    const fd = fs.openSync(abs, 'r')
    try {
      fs.readSync(fd, buffer, 0, take, 0)
    } finally {
      fs.closeSync(fd)
    }
    let content = buffer.toString('utf8')
    if (content.charCodeAt(0) === 0xfeff) content = content.slice(1)
    return { path: rel, content, mtime: stat.mtimeMs, size, truncated: size > take }
  }

  function writeDoc(rel, content, expectedMtime) {
    const abs = insideRoot(root, rel)
    assertWritableName(rel)
    if (!DOC_EXT.has(path.extname(abs).toLowerCase())) throw fail('BAD_REQUEST', 'only Markdown files can be written')
    if (typeof content !== 'string') throw fail('BAD_REQUEST', 'content must be a string')
    const bytes = Buffer.byteLength(content, 'utf8')
    const limit = Math.max(1024, Number(cfg.maxFileBytes) || DEFAULTS.maxFileBytes)
    if (bytes > limit) throw fail('TOO_LARGE', `content exceeds ${limit} bytes`)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    if (expectedMtime !== undefined && expectedMtime !== null) {
      try {
        const current = fs.statSync(abs).mtimeMs
        if (Math.abs(current - Number(expectedMtime)) > 1) {
          const conflict = fail('CONFLICT', 'the file changed on disk since it was opened')
          conflict.currentMtime = current
          throw conflict
        }
      } catch (error) {
        if (error && error.code === 'CONFLICT') throw error
      }
    }
    const tmp = `${abs}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmp, content, 'utf8')
    fs.renameSync(tmp, abs)
    const stat = fs.statSync(abs)
    return { path: rel, mtime: stat.mtimeMs, size: stat.size }
  }

  function makeDir(rel) {
    const abs = insideRoot(root, rel)
    assertWritableName(rel)
    fs.mkdirSync(abs, { recursive: true })
    return { path: rel }
  }

  function renameEntry(from, to) {
    const source = insideRoot(root, from)
    const target = insideRoot(root, to)
    assertWritableName(to)
    if (!fs.existsSync(source)) throw fail('NOT_FOUND', 'source does not exist')
    if (fs.existsSync(target)) throw fail('EXISTS', 'target already exists')
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.renameSync(source, target)
    return { from, to }
  }

  function trashDir() {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    return path.join(root, '_meta', '.trash', stamp)
  }

  function removeEntry(rel, permanent) {
    const abs = insideRoot(root, rel)
    if (rel.replace(/\\/g, '/').split('/')[0] === '_meta') throw fail('BAD_PATH', 'the meta directory cannot be removed here')
    if (!fs.existsSync(abs)) throw fail('NOT_FOUND', 'target does not exist')
    if (permanent) {
      fs.rmSync(abs, { recursive: true, force: true })
      return { path: rel, permanent: true }
    }
    const stamp = trashDir()
    fs.mkdirSync(stamp, { recursive: true })
    const target = path.join(stamp, path.basename(abs))
    fs.renameSync(abs, target)
    return { path: rel, trashPath: path.relative(root, target).replace(/\\/g, '/') }
  }

  function walkDocs(rel, visit) {
    const abs = insideRoot(root, rel)
    let entries = []
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || HIDDEN.has(entry.name) || entry.isSymbolicLink()) continue
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walkDocs(childRel, visit)
      else if (DOC_EXT.has(path.extname(entry.name).toLowerCase())) visit(childRel)
    }
  }

  function search(q, limit) {
    const needle = String(q || '').trim().toLowerCase()
    const max = Math.min(Math.max(Number(limit) || 20, 1), 50)
    if (!needle) return { hits: [], scanned: 0, truncated: false }
    const hits = []
    let scanned = 0
    let bytes = 0
    walkDocs('', (rel) => {
      if (hits.length >= max || scanned >= 3000 || bytes > 25 * 1024 * 1024) return
      scanned += 1
      let text
      try {
        const abs = insideRoot(root, rel)
        const stat = fs.statSync(abs)
        if (stat.size > 512 * 1024) return
        bytes += stat.size
        text = fs.readFileSync(abs, 'utf8')
      } catch {
        return
      }
      const lines = text.split(/\r?\n/)
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].toLowerCase().includes(needle)) {
          hits.push({ path: rel, line: i + 1, text: lines[i].trim().slice(0, 200) })
          if (hits.length >= max) return
        }
      }
    })
    return { hits, scanned, truncated: hits.length >= max }
  }

  function normaliseRef(fromDir, raw) {
    if (!raw) return null
    let value = raw.replace(/\\/g, '/').trim()
    if (/^[a-z]+:/i.test(value)) return null
    value = value.split('#')[0]
    if (!value) return null
    const joined = value.startsWith('/') ? value.slice(1) : (fromDir ? `${fromDir}/${value}` : value)
    const parts = []
    for (const part of joined.split('/')) {
      if (!part || part === '.') continue
      if (part === '..') parts.pop()
      else parts.push(part)
    }
    let result = parts.join('/')
    if (result && !DOC_EXT.has(path.extname(result).toLowerCase())) result += '.md'
    return result || null
  }

  function backlinks(targetRel) {
    const target = String(targetRel || '').replace(/\\/g, '/')
    if (!target) throw fail('BAD_PATH', 'path is required')
    const targetBase = path.posix.basename(target).replace(DOC_EXT_RE, '').toLowerCase()
    const refs = []
    let scanned = 0
    walkDocs('', (rel) => {
      if (rel === target || refs.length >= 100) return
      scanned += 1
      let text
      try {
        const abs = insideRoot(root, rel)
        const stat = fs.statSync(abs)
        if (stat.size > 512 * 1024) return
        text = fs.readFileSync(abs, 'utf8')
      } catch {
        return
      }
      const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
      const lines = text.split(/\r?\n/)
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]
        let hit = false
        const links = line.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)
        for (const match of links) {
          if (normaliseRef(dir, match[2]) === target) {
            hit = true
            break
          }
        }
        if (!hit) {
          const wikis = line.matchAll(/\[\[([^\]]+)\]\]/g)
          for (const match of wikis) {
            const name = match[1].split('|')[0].trim().replace(DOC_EXT_RE, '').toLowerCase()
            if (name === targetBase) {
              hit = true
              break
            }
          }
        }
        if (hit) {
          refs.push({ path: rel, line: index + 1, text: line.trim().slice(0, 200) })
          break
        }
      }
    })
    return { path: target, refs, scanned }
  }

  const DOC_EXT_RE = /\.(md|markdown)$/i

  function status() {
    let docs = 0
    let dirs = 0
    try {
      walkDocs('', () => {
        docs += 1
      })
      const countDirs = (rel) => {
        let entries = []
        try {
          entries = fs.readdirSync(insideRoot(root, rel), { withFileTypes: true })
        } catch {
          return
        }
        for (const entry of entries) {
          if (entry.name.startsWith('.') || HIDDEN.has(entry.name) || entry.isSymbolicLink()) continue
          if (entry.isDirectory()) {
            dirs += 1
            countDirs(rel ? `${rel}/${entry.name}` : entry.name)
          }
        }
      }
      countDirs('')
    } catch {
      /* counts are diagnostic only */
    }
    return { root, docs, dirs, initError, version: '0.4.0', tools: toolCount }
  }

  // ---- import: DSH bundled docs into reference/ ----

  const SKIP_FILES = [/^config-catalog/i, /^persistence-catalog/i, /^dependency-catalog/i, /^experimental-persistence-catalog/i]
  const SKIP_DIRS = new Set(['upgrade-guide', 'assets'])

  function manifestPath() {
    return path.join(root, '_meta', 'import-manifest.json')
  }

  function loadManifest() {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath(), 'utf8'))
      return parsed && typeof parsed === 'object' && parsed.files ? parsed : { files: {} }
    } catch {
      return { files: {} }
    }
  }

  function collectSources(dir, rel, out) {
    let entries = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        collectSources(path.join(dir, entry.name), childRel, out)
        continue
      }
      if (!entry.name.endsWith('.md')) continue
      if (SKIP_FILES.some((pattern) => pattern.test(entry.name))) continue
      out.push(childRel)
    }
  }

  function transformDoc(raw, sourceRel) {
    let text = raw.replace(/\r\n/g, '\n')
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
    let lines = text.split('\n')
    if (lines[0] === '---') {
      const end = lines.indexOf('---', 1)
      if (end > 0) lines = lines.slice(end + 1)
    }
    let body = lines.join('\n')
    body = body.replace(/\.zh\.md/g, '.md')
    body = body.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, target) => `\`图片：${alt || target}（未导入）\``)
    const sourceDir = path.posix.dirname(sourceRel)
    const depth = sourceDir === '.' ? 0 : sourceDir.split('/').length
    body = body.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, (whole, label, rawTarget) => {
      const target = rawTarget.trim()
      if (/^(https?:|mailto:|#)/i.test(target)) return whole
      const [rawPath, anchor] = target.split('#')
      if (!rawPath) return whole
      const suffix = anchor ? `#${anchor}` : ''
      let pathPart = rawPath
      if (pathPart.startsWith('/')) pathPart = `${'../'.repeat(depth)}${pathPart.replace(/^\/+/, '')}`
      const normalized = path.posix.normalize(pathPart)
      if (normalized === '.' || normalized.startsWith('..')) return label
      const base = normalized.split('/').pop() || ''
      if (base.includes('.')) {
        if (/\.md$/i.test(base)) return `[${label}](${normalized}${suffix})`
        return `\`${label}\``
      }
      if (normalized.endsWith('/')) return `[${label}](${normalized}index.md${suffix})`
      return `[${label}](${normalized}.md${suffix})`
    })
    body = body
      .split('\n')
      .filter((line) => !/^\s*(\[English\]\([^)]*\)|English)\s*\|\s*(\[中文\]\([^)]*\)|中文)\s*$/i.test(line))
      .filter((line) => !/^\s*<a\s+id="[^"]*"\s*><\/a>\s*$/i.test(line))
      .filter((line) => !/^\s*<a\s+id='[^']*'\s*><\/a>\s*$/i.test(line))
      .join('\n')
    body = body.replace(/^\s*\n/, '')
    const heading = body.match(/^#\s+(.+)$/m)
    const title = heading ? heading[1].trim() : path.posix.basename(sourceRel).replace(/\.(zh\.)?md$/, '')
    const front = ['---', `title: ${JSON.stringify(title)}`, `source: ${JSON.stringify(sourceRel)}`, `imported: ${new Date().toISOString()}`, '---', ''].join('\n')
    return `${front}${body}`
  }

  function importDocs() {
    const docsRoot = resolveDocsRoot()

    const sources = []
    collectSources(docsRoot, '', sources)
    const available = new Set(sources)
    const manifest = loadManifest()
    const result = { imported: 0, updated: 0, skipped: 0, conflicts: [], manifest: '_meta/import-manifest.json' }

    for (const sourceRel of sources) {
      if (sourceRel.endsWith('.zh.md')) {
        // preferred variant
      } else if (available.has(sourceRel.replace(/\.md$/, '.zh.md'))) {
        continue
      }
      const targetRel = `reference/${sourceRel.replace(/\.zh\.md$/, '.md').replace(/\.md$/, '.md')}`
      const targetAbs = insideRoot(root, targetRel)
      let sourceText
      try {
        sourceText = fs.readFileSync(path.join(docsRoot, sourceRel), 'utf8')
      } catch {
        continue
      }
      const content = transformDoc(sourceText, sourceRel)
      const sourceHash = hashText(sourceText)
      const record = manifest.files[targetRel]
      const exists = fs.existsSync(targetAbs)
      if (exists) {
        const currentHash = hashText(fs.readFileSync(targetAbs, 'utf8'))
        if (record && record.sourceHash === sourceHash && record.targetHash === currentHash && hashText(content) === currentHash) {
          result.skipped += 1
          continue
        }
        if (record && record.targetHash !== currentHash) {
          result.conflicts.push(targetRel)
          continue
        }
      }
      fs.mkdirSync(path.dirname(targetAbs), { recursive: true })
      fs.writeFileSync(targetAbs, content, 'utf8')
      manifest.files[targetRel] = { source: sourceRel, sourceHash, targetHash: hashText(content), importedAt: new Date().toISOString() }
      if (exists) result.updated += 1
      else result.imported += 1
    }

    manifest.updatedAt = new Date().toISOString()
    fs.mkdirSync(path.dirname(manifestPath()), { recursive: true })
    fs.writeFileSync(manifestPath(), JSON.stringify(manifest, null, 2), 'utf8')

    const indexLines = ['# 官方文档索引', '', '> 由导入器生成，请勿手改。', '']
    const referenceRoot = path.join(root, 'reference')
    const walkReference = (rel) => {
      let entries = []
      try {
        entries = fs.readdirSync(path.join(referenceRoot, rel), { withFileTypes: true })
      } catch {
        return
      }
      entries.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name, 'zh') : a.isDirectory() ? -1 : 1))
      for (const entry of entries) {
        const childRel = rel ? `${rel}/${entry.name}` : entry.name
        if (entry.isDirectory()) {
          indexLines.push('', `## ${childRel}`, '')
          walkReference(childRel)
        } else if (entry.name.endsWith('.md') && entry.name !== 'INDEX.md') {
          indexLines.push(`- [${entry.name.replace(/\.md$/, '')}](${childRel})`)
        }
      }
    }
    if (fs.existsSync(referenceRoot)) {
      walkReference('')
      fs.writeFileSync(path.join(referenceRoot, 'INDEX.md'), `${indexLines.join('\n')}\n`, 'utf8')
    }
    return result
  }

  function resolveDocsRoot() {
    const candidates = []
    if (typeof cfg.docsRoot === 'string' && cfg.docsRoot.trim()) candidates.push(expandRoot(cfg.docsRoot))
    if (process.env.DSH_INSTALL_DIR) candidates.push(path.join(process.env.DSH_INSTALL_DIR, 'docs'))
    if (process.resourcesPath) {
      candidates.push(path.join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'docs'))
      candidates.push(path.join(process.resourcesPath, 'app', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'docs'))
    }
    if (process.execPath) {
      candidates.push(path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'docs'))
    }
    for (const candidate of candidates) {
      try {
        if (candidate && fs.existsSync(candidate)) return candidate
      } catch {
        /* try the next candidate */
      }
    }
    throw fail('IMPORT_UNAVAILABLE', `bundled docs not found; tried: ${candidates.join(' | ')}`)
  }

  // ---- import user files (uploaded by the Client's file picker) ----

  const IMPORTABLE = { '.md': '.md', '.markdown': '.md', '.txt': '.md' }

  function safeImportName(name) {
    const parts = name.replace(/\\/g, '/').split('/').filter((part) => part && part !== '.')
    if (parts.some((part) => part === '..')) throw fail('BAD_PATH', '导入路径不能包含 ..')
    return parts
      .map((part) => {
        let clean = part.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '')
        if (!clean) clean = '_'
        if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i.test(clean)) clean = `_${clean}`
        return clean
      })
      .join('/')
  }

  function importFiles(body) {
    const list = Array.isArray(body && body.files) ? body.files : []
    if (!list.length) throw fail('BAD_REQUEST', '没有要导入的文件')
    const stamp = new Date().toISOString().replace('T', '_').replace(/[:.]/g, '-').slice(0, 19)
    let dir = `imports/${stamp}`
    let n = 1
    while (fs.existsSync(path.join(root, dir))) dir = `imports/${stamp}-${n++}`
    const imported = []
    const skipped = []
    let total = 0
    for (const item of list) {
      const rawName = item && typeof item.path === 'string' ? item.path : ''
      const ext = path.posix.extname(rawName).toLowerCase()
      const targetExt = IMPORTABLE[ext]
      if (!rawName || !targetExt) {
        skipped.push(rawName || '(unnamed)')
        continue
      }
      const content = typeof item.content === 'string' ? item.content : ''
      if (Buffer.byteLength(content, 'utf8') > 2 * 1024 * 1024) {
        skipped.push(rawName)
        continue
      }
      total += content.length
      if (total > 30 * 1024 * 1024) throw fail('TOO_LARGE', '一次导入超过 30 MB')
      let rel
      try {
        rel = safeImportName(rawName.slice(0, -ext.length) + targetExt)
      } catch {
        skipped.push(rawName)
        continue
      }
      const targetRel = `${dir}/${rel}`
      const abs = insideRoot(root, targetRel)
      fs.mkdirSync(path.dirname(abs), { recursive: true })
      fs.writeFileSync(abs, content, 'utf8')
      imported.push(targetRel)
    }
    if (!imported.length) throw fail('BAD_REQUEST', '没有可导入的 Markdown 文件（只接受 .md / .markdown / .txt）')
    return { dir, imported: imported.length, files: imported, skipped: skipped.slice(0, 50) }
  }

  // ---- HTTP surface ----

  async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://localhost')
    if (!url.pathname.startsWith(API_PREFIX)) return send(res, 404, { error: { code: 'NOT_FOUND', message: 'unknown route' } })
    const route = url.pathname.slice(API_PREFIX.length) || '/'
    const method = (req.method || 'GET').toUpperCase()

    if (method === 'GET' && route === '/status') return send(res, 200, status())
    if (method === 'GET' && route === '/tree') return send(res, 200, { path: url.searchParams.get('path') || '', entries: treeOf(url.searchParams.get('path') || '', 0) })
    if (method === 'GET' && route === '/file') return send(res, 200, readDoc(url.searchParams.get('path') || ''))
    if (method === 'GET' && route === '/search') return send(res, 200, search(url.searchParams.get('q'), url.searchParams.get('limit')))
    if (method === 'GET' && route === '/backlinks') return send(res, 200, backlinks(url.searchParams.get('path') || ''))

    if (method === 'POST') {
      const body = await readJson(req)
      if (route === '/file') {
        const written = writeDoc(body.path || '', typeof body.content === 'string' ? body.content : '', body.expectedMtime)
        return send(res, 200, written)
      }
      if (route === '/mkdir') return send(res, 200, makeDir(body.path || ''))
      if (route === '/rename') return send(res, 200, renameEntry(body.from || '', body.to || ''))
      if (route === '/delete') return send(res, 200, removeEntry(body.path || '', body.permanent === true))
      if (route === '/import') return send(res, 200, importDocs())
      if (route === '/import-files') return send(res, 200, importFiles(body))
      if (route === '/settings') {
        const raw = typeof body.root === 'string' ? body.root.trim() : ''
        if (!raw) throw fail('BAD_REQUEST', '根目录不能为空')
        const next = expandRoot(raw)
        const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined
        if (!editor || typeof editor.edit !== 'function') throw fail('SETTINGS_UNAVAILABLE', 'configEditor 服务不可用')
        let entry = ownEntry
        if (!entry && typeof editor.entries === 'function') {
          const list = editor.entries() || []
          entry = list.find((item) => item && item.name === 'dsh-knowledge')
        }
        if (!entry) throw fail('SETTINGS_UNAVAILABLE', '找不到本插件的配置条目')
        if (next === root) return send(res, 200, { root: next, unchanged: true })
        await editor.edit(entry, (current) => ({ ...(current || {}), root: next }))
        return send(res, 200, { root: next })
      }
    }
    return send(res, 404, { error: { code: 'NOT_FOUND', message: `unknown route ${method} ${route}` } })
  }

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      handler: (req, res) => {
        handle(req, res).catch((error) => {
          if (res.headersSent) return
          sendError(res, error)
        })
      },
    }),
  )

  // ---- agent tools ----

  function tool(spec) {
    const properties = {}
    const required = []
    for (const [key, value] of Object.entries(spec.parameters || {})) {
      properties[key] = value.schema
      if (value.required) required.push(key)
    }
    const parameters = { type: 'object', properties, additionalProperties: false }
    if (required.length) parameters.required = required
    return {
      name: spec.name,
      description: spec.description,
      parameters,
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: String(value) }],
      },
      async execute(args) {
        return spec.execute(args || {})
      },
    }
  }

  const definitions = [
    tool({
      name: 'knowledge_list',
      description: 'List one directory of the user Markdown knowledge base. Paths are relative to the knowledge root.',
      parameters: {
        path: { schema: { type: 'string', description: 'Relative directory path; omit for the root.' } },
      },
      execute(args) {
        const base = typeof args.path === 'string' ? args.path : ''
        const entries = treeOf(base, 1)
        if (!entries.length) return `empty directory: ${base || '/'}`
        const lines = entries.map((entry) => (entry.type === 'dir' ? `${entry.path}/` : `${entry.path} (${entry.size} B)`))
        return `${entries.length} entries under ${base || '/'}\n${lines.join('\n')}`
      },
    }),
    tool({
      name: 'knowledge_read',
      description: 'Read a Markdown page from the user knowledge base.',
      parameters: {
        path: { required: true, schema: { type: 'string', description: 'Relative path to a .md page.' } },
        maxBytes: { schema: { type: 'number', description: 'Byte cap; defaults to 65536.' } },
      },
      execute(args) {
        const doc = readDoc(String(args.path))
        const limit = Math.max(1024, Number(args.maxBytes) || 65536)
        let content = doc.content.slice(0, limit)
        if (doc.content.length > limit) content += `\n\n[truncated at ${limit} chars; file is ${doc.content.length} chars]`
        return content
      },
    }),
    tool({
      name: 'knowledge_write',
      description: 'Write or append to a Markdown page in the user knowledge base.',
      parameters: {
        path: { required: true, schema: { type: 'string', description: 'Relative path to a .md page.' } },
        content: { required: true, schema: { type: 'string', description: 'Markdown text to write.' } },
        mode: { schema: { type: 'string', enum: ['overwrite', 'append'], description: 'Defaults to overwrite.' } },
      },
      execute(args) {
        let content = String(args.content)
        if (args.mode === 'append') {
          let existing = ''
          try {
            existing = readDoc(String(args.path)).content
          } catch {
            existing = ''
          }
          content = existing ? `${existing.replace(/\s*$/, '')}\n\n${content}` : content
        }
        const written = writeDoc(String(args.path), content)
        return `wrote ${written.size} bytes to ${written.path}`
      },
    }),
    tool({
      name: 'knowledge_search',
      description: 'Search the user knowledge base for a literal string and return matching lines.',
      parameters: {
        query: { required: true, schema: { type: 'string', description: 'Literal text to find, case-insensitive.' } },
        limit: { schema: { type: 'number', description: 'Maximum matches; defaults to 20, capped at 50.' } },
      },
      execute(args) {
        const found = search(String(args.query), args.limit || 20)
        if (!found.hits.length) return `no match for "${args.query}" (scanned ${found.scanned} pages)`
        return found.hits.map((hit) => `${hit.path}:${hit.line}: ${hit.text}`).join('\n')
      },
    }),
  ]

  try {
    const toolsService = typeof ctx.get === 'function' ? ctx.get('tools') : ctx.tools
    if (toolsService && typeof toolsService.register === 'function') {
      ctx.effect(() => {
        const disposers = definitions.map((definition) => toolsService.register(definition))
        toolCount = definitions.length
        return () => {
          toolCount = 0
          for (const dispose of disposers.reverse()) {
            try {
              dispose()
            } catch {
              /* best effort */
            }
          }
        }
      })
    }
  } catch (error) {
    try {
      ctx.logger?.warn?.(`dsh-knowledge: agent tools unavailable: ${String((error && error.message) || error)}`)
    } catch {
      /* logging is optional */
    }
  }
}
