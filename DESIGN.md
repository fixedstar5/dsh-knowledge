# dsh-knowledge 详细设计

> 在 DSH 内部直接读写 Markdown 知识库的 bundle。文件存放在 Windows 文件系统，
> 不依赖任何外部编辑器，可独立分发给社区。

- 状态：**M1–M5 主路径已实现并在本机验证**（见文末「实现记录」）
- 目标版本：DSH `>=0.3.0-rc.1`（本机实测 0.3.0-rc.1，profile `desktop`）
- 前序调研：[PLAN.md](PLAN.md)（本文取代其中「待确认」三项：包名 `dsh-knowledge`、根目录 `~/.dsh/knowledge`、导入功能纳入 v1）

---

## 1. 目标与非目标

### 目标

1. **在 DSH 里读**：侧边栏一个图标进入知识库面板，左侧目录树，右侧渲染后的 Markdown。
2. **在 DSH 里改**：点「编辑」就地变成编辑器，`Ctrl+S` 落盘到原文件；新建、重命名、删除、搜索。
3. **人和 agent 共用一份文件**：agent 通过工具读写同一目录，等价于直接改磁盘。
4. **一条命令灌入官方文档**：把 DSH 内建的 756 篇中文文档导入 `reference/`，从此查文档不必进 `app.asar`。
5. **可分发**：标准 DSH bundle，`plugin_manager install_bundle` 安装，升级不丢数据。

### 非目标（v1 明确不做）

- 不做双链图谱、反向链接索引、关系视图。
- 不做附件/图片预览（图片链接降级为文字提示）。
- 不做多人协同、冲突自动合并（只做 mtime 冲突检测）。
- 不做内置全文检索引擎（用逐文件扫描 + 上限保护，规模够用）。
- 不接管 DSH 会话存储，不引入 MySQL / Redis。

### 为什么是文件系统而不是数据库

| 维度 | 文件系统 | MySQL/Redis |
| --- | --- | --- |
| 人可读可编辑 | 任何编辑器直接打开 | 需要专门客户端 |
| 版本/回滚 | git diff 天然可用 | 无 diff 语义 |
| 与 agent 协作 | 工具直接读写 | 需要连接串、凭据、协议 |
| 故障面 | 磁盘 + 权限 | 服务、端口、密码、驱动 |
| 分发 | 复制目录 | 用户先装数据库 |

知识库的「索引」是可再生派生物；真值必须是纯文本文件。

---

## 2. 已核实的平台事实

全部来自本机运行中的 DSH，不是文档推测。

| 事项 | 结论 | 证据 |
| --- | --- | --- |
| 版本 | `0.3.0-rc.1` | `D:\dsh\resources\app.asar\dsh\package.json` |
| profile | `desktop`，目录 `%USERPROFILE%\.dsh\profiles\desktop` | 环境变量 `DSH_PROFILE` / `DSH_PROFILE_DIR` |
| 主面板挂载 | `main`，keyed，key = 侧边栏条目 id；已被 `conversation`/`plugins`/`schedules`/`forge-review` 占用 | `Slots.listSubTree` root=`main` |
| 侧边栏入口 | `sidebar.panellist`，list，id 对应 main 的 key，`label` 由侧边栏读取 | 同上，root=`sidebar.panellist` |
| 侧边栏图标 props | 仅 `{ size: number; active: boolean }`，按钮与选中态由侧边栏渲染 | catalog.ownerProps |
| 客户端包约定 | `package.json` 的 `dsh.client` + `exports['./client']` | 官方模板 `templates/decoration/package.json` |
| 客户端文件格式 | `window.__ModuleLoader__.load({ id, factory(require) { ... } })` | 同模板；已装插件 `dsh-whale-widget`、`@linxin666/dsh-remote-web-ui` 均为此格式 |
| 宿主入口 | `export function apply(ctx, config)`，路由用 `ctx.webServer.register` | `references/host-plugin.md`；两个已装插件实测调用 |
| HTTP 路由 | `{ kind: 'prefix' \| 'exact', path, handler(req,res), auth? }` | `Service.listService` → `webServer` |
| 工具定义 | `defineTool({ name, description, parameters, output, execute })`，`ctx.tools.register(...)` | `@deepseek-ai/dsh-tools` README |
| Config | `export const Config = z.object({...})`，`z` 来自 `@deepseek-ai/schemastery`（DSH 自带，无需声明依赖） | `dsh-tool-bash` 入口 |
| 主题 token | 仅 `--dsw-alias-*`：`bg-base`、`bg-layer-1`、`bg-layer-2`、`border-l1`、`border-l2`、`label-primary`、`label-secondary`、`brand-primary`、`state-error-primary`、`state-success-primary`、`state-warn-primary`、`state-idle-primary` | `Theme.listTokens` |
| 客户端服务 | `ctx.slots`、`ctx.locale`、`ctx.theme`、`ctx.layout`、`ctx.effects`、`ctx.sessions` 等 | `Service.listService`（client） |
| 内建文档规模 | 756 个 md，共 9.6 MB，中英双语（`.zh.md` 与 `.md` 成对） | 遍历 `app.asar\dsh\node_modules\@deepseek-ai\dsh\docs` |
| 文档目录 | `user/guide`（12 篇）、`user/develop`、`architecture`、`subsystems`（25 篇）、`cookbook`、`cordis-*`、`upgrade-guide`、`config-catalog`、`persistence-catalog` 等 | 同上 |

### 尚未验证、实现时必须先打通的假设

| # | 假设 | 验证方式 | 不成立时的退路 |
| --- | --- | --- | --- |
| A1 | 第三方插件能同时注册 `main`(key) 与 `sidebar.panellist`(id) 并被正确选中 | M1 装上后点图标看面板切换 | 退到 `settings.section` 独立设置页 |
| A2 | 客户端 bundle 内的相对 `fetch('dsh-knowledge/api/...')` 能到达宿主路由 | M1 面板显示 `status.root` 即证 | 改用 `auth` 关闭 + 自定义回环校验（参考 whale 的 fence） |
| A3 | 宿主路由默认鉴权对同源页面放行 | 同上 | 同上 |
| A4 | `main` 面板注册只需 `key`，无需额外 props | M1 渲染成功 | 查 `Slots.listSubTree` root=`main` 的 catalog |

A1–A4 全部集中在 M1 骨架里，最坏情况一天内可以证伪并换路。

---

## 3. 包结构

```
dsh-knowledge/
├── package.json
├── cordis.patch.yml
├── index.js               宿主半：Config、服务、路由、工具、导入
├── client.js              客户端半：面板 UI（单文件，无构建）
├── locale/
│   ├── en.json
│   └── zh.json
├── icon.svg
├── docs/
│   └── DETAIL.md          插件市场详情页
├── tools/
│   └── import-docs.mjs     开发期从 app.asar 抽取文档（供导入器复用算法）
├── README.md
├── README.zh.md
└── PLAN.md / DESIGN.md     设计与调研记录（不进 files 也可）
```

### 3.1 `package.json`

```json
{
  "name": "dsh-knowledge",
  "version": "0.1.0",
  "description": "Browse, edit and search a Markdown knowledge base inside DSH.",
  "type": "module",
  "main": "index.js",
  "exports": {
    ".": "./index.js",
    "./client": "./client.js",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg"
  },
  "files": [
    "index.js", "client.js", "cordis.patch.yml",
    "locale", "docs", "icon.svg", "README.md", "README.zh.md"
  ],
  "dsh": {
    "engines": { "dsh": ">=0.3.0-rc.1" },
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "immediately": true,
      "inject": [
        "@deepseek-ai/dsh-client-ui-slots",
        "@deepseek-ai/dsh-client-locale"
      ]
    }
  },
  "peerDependencies": { "react": "^18.2.0", "react-dom": "^18.2.0" },
  "license": "MIT"
}
```

要点：

- `immediately: true`：面板必须在页面启动时就注册，不能等某个会话出现。
- `inject` 只做激活顺序，不 import 任何 Harness Client 包（规范禁止）。
- 不声明 `@deepseek-ai/schemastery` 等 DSH 自带包的依赖，它们从安装处解析。

### 3.2 `cordis.patch.yml`

```yaml
- insert:
    - id: dsh-knowledge
      name: 'dsh-knowledge'
      config:
        root: '~/.dsh/knowledge'
        maxFileBytes: 2097152
        trash: true
```

两半共用一个包名：宿主半由 `.` 导出，客户端半由 `.` 的 `dsh.client` 装载。参考模板的写法，客户端不需要单独再插一行。

---

## 4. 宿主半 `index.js`

### 4.1 结构与注入

```js
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

export const name = 'dsh-knowledge'
export const inject = ['webServer', 'tools']   // 缺失则插件不激活，而不是抛错

export const Config = z.object({
  root: z.string().default('~/.dsh/knowledge'),
  maxFileBytes: z.number().default(2 * 1024 * 1024),
  trash: z.boolean().default(true),
})

export function apply(ctx, config) { /* 见下 */ }
```

`root` 解析：`~` 展开为 `os.homedir()`；相对路径按 profile 目录解析；绝对路径原样。启动时 `mkdir -p`，失败则记 `ctx.logger.error` 并在 `status` 接口里报告 `initError`，面板显示可读的错误而不是空树。

### 4.2 唯一实现层

所有操作实现为内部函数，路由和工具都只是它的薄封装：

| 函数 | 语义 |
| --- | --- |
| `listDir(rel)` | 列一层，目录在前、按名称自然排序，跳过 `_meta` 与隐藏文件 |
| `readDoc(rel, offset, limit)` | 读 UTF-8 文本，返回 `{ content, size, mtime, truncated }` |
| `writeDoc(rel, content, expectedMtime)` | 原子写；mtime 不匹配抛 `CONFLICT` |
| `mkdir(rel)` | 建目录，已存在则幂等成功 |
| `rename(from, to)` | 同根内重命名/移动，目标存在抛 `EXISTS` |
| `remove(rel)` | 默认移到 `_meta/.trash/<timestamp>/`，`permanent` 才真删 |
| `search(q, limit)` | 遍历根下 `*.md`，逐行匹配，返回带行号片段 |
| `resolveLink(fromRel, href)` | 把相对链接/`[[双链]]` 解析成库内相对路径 |

### 4.3 路径安全（必须）

```js
function resolveInside(root, rel) {
  if (typeof rel !== 'string' || rel.includes('\0')) throw err('BAD_PATH')
  const abs = path.resolve(root, rel)
  const relToRoot = path.relative(root, abs)
  if (relToRoot === '' ) return root
  if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) throw err('OUTSIDE_ROOT')
  return abs
}
```

补充规则：

- 拒绝 Windows 保留名（`CON`、`NUL`、`AUX`、`COM1`…）与尾部空格/点。
- 符号链接：`lstat` 为 symlink 时拒绝，防逃逸。
- 只允许 `.md` 与 `.markdown` 作为文档读写；目录操作不限扩展名但拒绝二进制。
- 单文件超过 `maxFileBytes` 时 `readDoc` 截断并置 `truncated`，写入直接拒绝（`TOO_LARGE`）。

### 4.4 写入语义

- **原子写**：写 `foo.md.<pid>.tmp` → `fsync` → `rename` 覆盖。Windows 上 `rename` 覆盖已存在文件是允许的。
- **冲突检测**：客户端带 `expectedMtime`（打开时的 mtime）。不等于当前 mtime 时返回 `409 CONFLICT` 并附当前 mtime，客户端提示「文件已被修改，覆盖 / 重新载入」。
- **换行**：保留原文件风格（检测首个 `\n` 前是否有 `\r`），不做全局转换。
- **BOM**：读取时剥离，保存时不再写回。
- **删除**：默认进 `_meta/.trash/`，保留 30 天由用户自行清理（v1 不自动清理）。

### 4.5 HTTP API

前缀 `dsh-knowledge/api`，全部 JSON，`kind: 'prefix'`。

| 方法 | 路径 | 请求 | 响应 |
| --- | --- | --- | --- |
| GET | `/status` | — | `{ root, version, counts:{docs,dirs}, initError? }` |
| GET | `/tree` | `?path=` | `{ path, entries:[{name,path,type,size,mtime}] }` |
| GET | `/file` | `?path=&offset=&limit=` | `{ path, content, mtime, size, truncated }` |
| POST | `/file` | `{ path, content, expectedMtime? }` | `{ path, mtime, size }` |
| POST | `/mkdir` | `{ path }` | `{ path }` |
| POST | `/rename` | `{ from, to }` | `{ from, to }` |
| POST | `/delete` | `{ path, permanent? }` | `{ path, trashPath? }` |
| GET | `/search` | `?q=&limit=50` | `{ hits:[{path,line,text}], scanned, truncated }` |
| POST | `/import` | `{ source:'docs' }` | `{ imported, updated, skipped, manifest }` |

错误统一 `{ error: { code, message } }`，状态码：

| code | HTTP | 场景 |
| --- | --- | --- |
| `BAD_PATH` / `OUTSIDE_ROOT` | 400 / 403 | 路径非法或越界 |
| `NOT_FOUND` | 404 | 目标不存在 |
| `EXISTS` | 409 | 重命名目标已存在 |
| `CONFLICT` | 409 | mtime 不匹配 |
| `TOO_LARGE` | 413 | 写入超限 |
| `IO_ERROR` | 500 | 磁盘错误，附系统消息 |

实现约束：

- 路由注册必须包在 `ctx.effect(() => ctx.webServer.register(route))` 里，卸载即撤。
- 请求体上限 4 MiB，超限直接 413，不读取剩余流。
- 只接受 `Content-Type: application/json`；GET 参数用 `URL` 解析。
- 不做任何跨源放开：不返回 `Access-Control-Allow-Origin`。

### 4.6 agent 工具

四个工具，全部调用 4.2 的内部函数。

```js
ctx.tools.register(defineTool({
  name: 'knowledge_list',
  description: 'List one directory of the user Markdown knowledge base. Paths are relative to the knowledge root.',
  parameters: {
    path: { type: 'string', description: 'Relative directory path; omit for the root.' },
  },
  output: {
    schema: { type: 'string' },
    render: (_a, v) => [{ type: 'text', text: v }],
  },
  async execute(args) { return formatListing(await listDir(args.path ?? '')) },
}))
```

| 工具 | 参数 | 返回 |
| --- | --- | --- |
| `knowledge_list` | `path?` | 每行 `dir/` 或 `file.md`，附数量行 |
| `knowledge_read` | `path`, `offset?`, `limit?` | 文件内容；超限时末尾标 `[truncated at N bytes]` |
| `knowledge_write` | `path`, `content`, `mode: 'overwrite'\|'append'` | 写入后的路径与字节数 |
| `knowledge_search` | `query`, `limit?` | 命中行，每行 `path:line: text`，最多 50 条 |

设计规则（遵循 tool-design）：

- 描述只写行为与返回，不写实现。
- 参数约束写在参数上，不写进工具描述。
- 返回有界：`knowledge_read` 默认最多 200 行 / 64 KB；`knowledge_search` 默认 20 条、参数上限 50。
- 工具名带 `knowledge_` 前缀，避免与未来的通用文件工具冲突。
- 不提供 `knowledge_delete`：删除是破坏性操作，只留给 UI 用户手动执行。

### 4.7 导入器

**源**：`<DSH_INSTALL_DIR>/docs`，只读遍历。

**选取规则**：

1. 优先 `.zh.md`；同名英文版跳过（同一页面只导一份）。
2. 跳过 `upgrade-guide/**`（历史迁移指南，噪音大）与 `config-catalog`、`persistence-catalog`、`dependency-catalog.json`（单文件 300–400 KB，不适合作为知识库页面）。
3. 其余全部导入，含 `user/guide`、`user/develop`、`architecture`、`subsystems`、`cookbook`、`cordis-*`、`experimental-persistence-catalog`。

**目标映射**：

```
docs/user/guide/schedule.zh.md   →  reference/user/guide/schedule.md
docs/subsystems/jobs.zh.md       →  reference/subsystems/jobs.md
docs/user/index.zh.md            →  reference/user/index.md
```

**转换**：

- 剥离 VitePress frontmatter（`layout:`、`head:`），替换为 `---\ntitle: <H1>\nsource: <原相对路径>\nimported: <ISO 日期>\n---`。
- 链接重写：`(./x.md)` → `(x.md)`；`(/guide/x)` → `(x.md)` 或 `(index.md)`（按目标是否存在）；`(x.zh.md)` → `(x.md)`；保留锚点；图片链接改为反引号代码文本并加 `（图片未导入）`。
- 英文 `English | [中文](...)` 行整行删除。
- 文件名去掉 `.zh`。

**幂等**：`_meta/import-manifest.json` 记录 `{ source, target, sourceHash, targetHash, importedAt }`。再次导入时：

- 源与目标都未变 → `skipped`。
- 源变了、目标仍是上次导入的哈希 → 覆盖，计入 `updated`。
- 目标被用户改过 → 不覆盖，列入 `conflicts` 由 UI 列出。

**规模**：预计 300–400 篇、约 4–5 MB，首次导入耗时 < 2 秒（纯文本复制）。

**执行位置**：导入在宿主半执行，直接从 `ctx` 拿不到安装路径时用 `process.execPath` 同级推断不可靠，改为读环境变量 `DSH_INSTALL_DIR`（profile 启动必有），缺失则从 `status` 返回 `importUnavailable` 并禁用按钮。

---

## 5. 客户端半 `client.js`

### 5.1 注册

```js
window.__ModuleLoader__.load({
  id: 'dsh-knowledge',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    function KnowledgeIcon({ size, active }) { /* 单色 SVG，currentColor */ }
    function KnowledgePanel(props) { /* 见 5.3 */ }

    return {
      inject: ['slots', 'locale', 'theme'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
          { name: 'sidebar.panellist', id: 'knowledge', order: 30, label: () => t('panel.title') },
          KnowledgeIcon,
        ))
        ctx.slots.inject('main', () => ctx.slots.register(
          { name: 'main', key: 'knowledge' },
          KnowledgePanel,
        ))
      },
    }
  },
})
```

`label` 用 thunk，切换语言时侧边栏会重新读取；`order: 30` 排在 `schedules`(10)、`forge-review`(20) 之后。

### 5.2 状态模型

```js
{
  root: string,              // 来自 /status
  tree: Map<path, entries>,  // 按目录懒加载并缓存
  expanded: Set<path>,       // 展开的目录
  selected: string | null,   // 当前文档相对路径
  doc: { content, mtime } | null,
  mode: 'view' | 'edit',
  draft: string,             // 编辑态缓冲区
  dirty: boolean,
  search: { q, hits, active },
  busy: boolean,
  error: string | null,
}
```

用 `useReducer` + 一个 `api()` 封装 fetch；所有请求带 `AbortController`，切换文档时取消上一个。

### 5.3 组件树

```
KnowledgePanel
├── Toolbar          [搜索框][＋ 新建][⟳ 刷新][导入][查看/编辑 切换]
├── Body
│   ├── Tree
│   │   └── TreeNode ×N   （目录可折叠，文件点击打开）
│   └── Content
│       ├── DocView       （渲染态；顶部显示路径与修改时间）
│       ├── DocEditor     （编辑态；textarea + 保存/取消 + 脏标记）
│       └── EmptyState    （无选中时的目录概览与新建入口）
└── StatusBar        路径 · 字数 · 保存状态 · 错误
```

尺寸：面板占满 `main` 列，左栏 260px 可拖拽（v1 固定亦可），内容区自适应。

### 5.4 Markdown 渲染子集

自实现解析器，输出 React 元素，覆盖：

- 标题 `#`–`######`
- 段落、换行（两空格）
- 粗体 `**`、斜体 `*`、行内代码 <code>`</code>、删除线 `~~`
- 围栏代码块 ```` ``` ````（带语言标识，等宽 + 横向滚动，不做语法高亮）
- 无序/有序列表，支持 2 空格缩进嵌套
- 引用 `>`
- 分隔线 `---`
- 表格（GFM 管道表，含对齐行）
- 链接 `[文字](目标)` 与 `[[页面名]]`
- frontmatter：`---` 开头块折叠成一行可点开的元信息
- 图片 `![]()`：渲染为 `🖼 图片：<alt 或路径>` 的占位文本

不渲染原始 HTML（安全），遇到 `<tag>` 按文本显示。

### 5.5 链接与跳转

- 相对链接：以当前文件目录为基准 `resolve`，带 `.md` 的正常跳转；无扩展名时依次尝试 `<name>.md`、`<name>/index.md`。
- `[[页面名]]`：在已加载路径集合里按 basename 匹配；唯一命中直接跳转，多命中弹选择列表，零命中提示「新建该页面」。
- 外链 `http(s)`：交给系统浏览器（`window.open(href, '_blank', 'noopener')`）。
- 锚点：跳转后滚动到对应标题（标题 slug 与 markdown 规约一致）。

### 5.6 快捷键

| 键 | 行为 |
| --- | --- |
| `Ctrl+S` | 保存（编辑态），阻止浏览器默认 |
| `Ctrl+E` | 查看/编辑切换 |
| `Ctrl+P` | 快速打开（按文件名模糊匹配） |
| `Ctrl+N` | 新建页面 |
| `Esc` | 编辑态且未脏则退出；脏则提示 |

### 5.7 样式

- 只用 `--dsw-alias-*`，不写死颜色；暗色/亮色自动跟随。
- 字体、行高、圆角、行高密度对齐 DSH 自带设置页：正文 14px、代码 12.5px、行高 1.6。
- 所有类名加前缀 `.dsk-`，样式用 `styles.insert(css)` 注入并在 effect 清理。
- 图标 16px 线性、`currentColor`。

### 5.8 国际化

`locale/zh.json`、`locale/en.json`：

```json
{
  "meta": { "title": "知识库", "description": "在 DSH 内浏览、编辑和搜索 Markdown 知识库。", "detail": "docs/DETAIL.md" },
  "panel": { "title": "知识库", "new": "新建", "import": "导入内置文档", "empty": "还没有页面，点「新建」开始。" }
}
```

客户端用 `ctx.locale.register('dsh-knowledge', dicts)` + `bind`，禁止硬编码中文。

---

## 6. 知识库内容规范

工具不规定分类，但随包提供一份约定，导入区与手写区严格分离：

```
~/.dsh/knowledge/
├── INDEX.md            总入口：一句话说明 + 分区链接
├── README.md           给第一次打开的人 / agent 的用法说明
├── 00-收件箱/          随手记，定期归档
├── 01-入门/            自建主题页（可选）
├── ...
├── reference/          导入区，勿手改（会被增量导入覆盖）
│   ├── INDEX.md        自动生成的目录
│   ├── user/
│   ├── subsystems/
│   └── ...
└── _meta/
    ├── import-manifest.json
    └── .trash/
```

页面规范：

- 一页一个主题，80–200 行；超过就拆。
- frontmatter 至少 `title`，可选 `tags`、`updated`。
- 链接一律用相对路径 `[标题](子目录/页面.md)`，人可读、GitHub 可点、Obsidian 可识别。
- `reference/INDEX.md` 由导入器生成，每条一行：`- [标题](相对路径) — 一句话摘要（取 H1 后首段前 40 字）`。

---

## 7. 安装、升级、卸载

| 动作 | 方式 | 影响 |
| --- | --- | --- |
| 安装 | `plugin_manager install_bundle`，target 为包绝对路径 | 写 profile 的 `package.json` 与 patch，激活 |
| 开发迭代 | 改 `client.js` 后对该行 `set_plugin(enabled: true)` 触发重组 | Client bundle 经 HMR 到达已开页面 |
| 升级 DSH | 根目录在 `~/.dsh/knowledge`，升级不动 | 导入器重跑可同步新文档 |
| 卸载 | `remove_bundle` | 知识库文件保留，不删除用户数据 |

发布到 npm 时：`files` 必须覆盖 `index.js`、`client.js`、`cordis.patch.yml`、`locale/**`、`icon.svg`、`docs/**`；`engines.dsh` 声明最低版本。

---

## 8. 验证计划

每个里程碑都有可观测的验收条件，不靠「装上就算成功」。

### M1 骨架（先证伪 A1–A4）

1. 面板出现在侧边栏，图标可辨认，点击切到知识库面板。
2. 面板显示 `/status` 返回的 `root`，说明客户端 fetch 到达宿主。
3. `~/.dsh/knowledge` 被创建，含 `README.md`。
4. 树能列出根目录；点开 `README.md` 显示原文。
5. 重启 DSH 后仍然正常（不是只在热重载下可用）。

### M2 CRUD

1. 新建页面 → 资源管理器里能看到文件。
2. 编辑保存 → 文件 mtime 变化，内容正确，中文不乱码（UTF-8）。
3. 两个窗口同时打开同一页，后保存者收到冲突提示。
4. `path=../../Windows/win.ini` 返回 403；`path=CON.md` 返回 400。
5. 重命名、删除（进回收站）、搜索各跑通一次。

### M3 渲染

1. 逐项检查 5.4 的语法的渲染结果。
2. `[[不存在的页面]]` 给出新建入口。
3. 表格、代码块在窄窗口下横向滚动而不撑破布局。
4. 暗色/亮色切换下无写死颜色。

### M4 工具

1. `Tool.listTools` 能看到四个工具，描述与参数正确。
2. 通过 `knowledge_read` 读一篇，与 UI 显示一致。
3. `knowledge_write` 写入后 UI 刷新可见。
4. 工具返回被截断时明确标注。

### M5 导入与分发

1. 点「导入内置文档」，导入数量与预期一致（记录实际值）。
2. 抽查 10 篇：frontmatter 已转换、链接可点、中文正常。
3. 第二次导入：`imported=0, updated=0`。
4. 手动改一篇 `reference/` 页面后重导：该篇进入 `conflicts` 而非被覆盖。
5. 干净 profile 安装一次，确认 locale、图标、详情页、包名都正确。

---

## 9. 里程碑与工作量

| 里程碑 | 内容 | 预估 |
| --- | --- | --- |
| M1 | 包骨架、宿主路由、面板与树、单文件读写 | 0.5–1 天 |
| M2 | 完整 CRUD、冲突检测、路径安全、搜索 | 1 天 |
| M3 | markdown 渲染、链接解析、快捷键 | 1–1.5 天 |
| M4 | 四个 agent 工具 + 与 UI 一致性测试 | 0.5 天 |
| M5 | 导入器、欢迎页、locale、图标、README/DETAIL | 1 天 |

合计约 4–5 个工作日，M1 结束时即可判断是否需要换挂载点。

---

## 10. 风险

| 风险 | 概率 | 影响 | 处置 |
| --- | --- | --- | --- |
| A1 不成立：第三方插件不能挂 `main` | 低 | 架构要换 | M1 首日验证；退 `settings.section` 或 `shell.overlay` |
| A2/A3 不成立：fetch 或鉴权被拒 | 中 | 通信要换 | 用自定义回环校验，或改用 `host.call` 包私有 RPC（需再查宿主侧注册方式） |
| 手写 markdown 渲染质量不足 | 中 | 观感差 | 引入 esbuild + markdown-it 打单 bundle |
| 官方文档链接改写规则覆盖不全 | 中 | 死链 | 导入后跑死链检查，列出未解析链接清单 |
| 大文件（config-catalog 300 KB）拖慢面板 | 低 | 卡顿 | 默认不导入；打开超 256 KB 文件先提示 |
| 用户在多台设备间同步导致冲突 | 低 | 丢改动 | v1 只做冲突提示，不做合并 |

---

## 11. 附录：接口证据

| 结论 | 来源 |
| --- | --- |
| `main` 槽位已占用键与 catalog | `cordis_inspect` → client `Slots.listSubTree` root=`main` |
| `sidebar.panellist` 的 id 与 main key 对应 | 同 root=`sidebar.panellist`，catalog 描述「Each list id addresses the matching main panel」 |
| 侧边栏图标 props | 同上，`SidebarPanelIconOwnerProps` |
| 路由注册签名与默认鉴权字段 | host `Service.listService` → `webServer` |
| 工具定义形状 | `@deepseek-ai/dsh-tools` README |
| Config 形状 | `@deepseek-ai/dsh-tool-bash` 入口文件 |
| 主题 token 清单 | client `Theme.listTokens` |
| 客户端 bundle 格式 | 官方模板 `templates/decoration/client.js`；`dsh-whale-widget`、`@linxin666/dsh-remote-web-ui` 实测 |
| 文档规模与目录 | 遍历 `app.asar\dsh\node_modules\@deepseek-ai\dsh\docs` |

---

## 12. 实现记录（2026-12-13）

### 已在本机验证

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 插件安装 | `application: applied`，entryId `include:dsh-knowledge` | `plugin_manager install_bundle` |
| 侧边栏入口 | `sidebar.panellist` 出现 `knowledge`（order 30，active） | `Slots.listSubTree` |
| 主面板 | 点击图标切到知识库面板，根目录与统计正确 | 截图 |
| 客户端→宿主通路 | 面板能读到 `/status`、`/tree`、`/file` | 面板显示 `%USERPROFILE%\.dsh\knowledge`、100 篇 |
| 新建页面 | 生成 `reference/subsystems/tmp-smoke.md` 并自动打开 | 截图 + 磁盘核对 |
| 保存 | 点「保存」后 docbar 时间更新为写入时刻 | 截图（23:33:22） |
| 删除 | 文件移入 `_meta/.trash/<ISO>/tmp-smoke.md`，界面清空选择 | 磁盘核对 |
| 搜索 | 中文关键词命中 5 条，带路径与行号，点击可打开 | 截图 |
| 链接渲染与跳转 | `reference/INDEX.md` 的链接可点，跳到 `reference/cookbook/adding-a-tool.md` | 截图 |
| 代码围栏 | 支持 ```` ```ts type-equiv ```` 这类带注解的围栏 | jobs 页面渲染 |
| 导入 | 首次 `新增 97`；二次 `更新 97`（转换器变更后）；三次 `跳过 97` | 界面提示 |
| agent 工具 | `knowledge_list` / `knowledge_search` 实际调用成功 | 工具调用结果 |
| 越界防护 | `knowledge_read ../../Windows/win.ini` → `path leaves the knowledge root` | 工具调用结果 |

### 与设计的偏差（都已按实际改动）

1. **不 import `@deepseek-ai/dsh-tools`**：profile 的 `node_modules` 里解析不到该包，动态 import 失败导致工具未注册。改为自己构造工具定义（`defineTool` 运行时只产出 `{name, description, parameters, output, execute}`），并通过 `ctx.get('tools')` 取服务，不再依赖该包。
2. **不导出 `Config` schema**：同样为了零依赖，改为在 `apply` 里对 `config` 做默认值合并；因此 patch 里的未知字段（如 `docsRoot`）也能直接生效。
3. **导入规模是 97 篇而非 300–400**：`upgrade-guide`（历史迁移指南）与四个 catalog 大文件被跳过，中英成对时只留中文；无中文对应页的英文页单独导入。
4. **路由未设 `auth`**：页面内同源 fetch 正常；外部无凭据请求由 DSH 自身的 Web 网关挡掉（401）。
5. **链接改写更严格**：非 `.md` 目标（如 `types.ts`）降级为行内代码，指向 docs 目录之外的相对链接降级为纯文本，避免死链。
6. **`status` 增加 `tools` 计数**：面板概览显示「4 个 agent 工具」，便于确认工具是否注册成功。

### 尚未验证

- mtime 冲突提示、`[[双链]]` 跳转：代码已实现，未在界面上走通。
- 外部编辑器改文件后界面的刷新行为（设计上就是「重新打开才刷新」）。

### 第二轮修复（用户反馈后）

| 反馈 | 原因 | 修复 |
| --- | --- | --- |
| 保存后没有正确显示 | 保存后仍停在编辑态；`doc` 用的是本地 draft，没有重新读盘；编辑态没有「取消」，只能靠未公开的 `Ctrl+E` 退出 | 保存后重新 `GET /file` 以磁盘内容为准，写回 `doc`/`draft`，自动切回渲染视图；编辑态新增「取消」按钮 |
| 文件夹不能重命名 | 树上只有文件能被选中，`重命名`/`删除` 只看 `selected`（已打开文档），目录行点击只做展开 | 新增 `picked` 树选中状态（文件或目录）；点目录同时选中并展开；`重命名`/`删除` 按 `picked` 的类型区分文案与行为；目录改名后把正在打开的文档路径一起重映射 |

验证：

- `cookbook` → `cookbook-renamed` → 改回 `cookbook`，树与标题同步，内容完整。
- 新建 `reference/tmp-save.md`，编辑后 `Ctrl+S`：回到渲染视图并显示新写入的一行，磁盘 mtime 更新。
- 目录删除、页面删除均进入 `_meta/.trash/`。

### 第三轮调整（右键菜单）

用户要求：重命名走右键，且文件与目录不要共用一个重命名入口。

| 改动 | 说明 |
| --- | --- |
| 工具栏瘦身 | 移除「重命名」「删除」两个按钮，工具栏只剩 新建 / 导入内置文档 / 编辑（编辑态为 取消 / 保存） |
| 右键菜单 | 树节点右键弹出菜单，菜单项按节点类型分别构造，没有合并入口 |
| 文件菜单 | 打开 / 重命名文件 / 删除页面 |
| 文件夹菜单 | 新建页面（落在该目录下）/ 新建文件夹 / 重命名文件夹 / 删除文件夹 |
| 新建文件夹 | 新增 `mkdir` 弹窗，调用已有 `POST /mkdir`，创建后自动展开并选中 |

验证：右键文件与右键文件夹分别弹出各自菜单；「重命名文件夹」弹窗标题、说明、预填路径均正确；「重命名文件」弹出 `reference/architecture.md` 并选中文件名。文件改名的执行延续上一轮目录改名已验证的同一宿主路径。

### 第四轮调整（改名只改名称）

用户要求：重命名不要带上级目录。

| 改动 | 说明 |
| --- | --- |
| 输入只填名称 | 弹窗预填 `basename`（`architecture.md`、`cookbook`），不再预填 `reference/...` |
| 父目录固定 | 提交时 `dest = parentOf(node.path) + '/' + 名称`，目录不参与改名 |
| 拒绝带路径 | 名称里出现 `/` 或 `\` 时直接报错「只改名称，不要包含目录」，不做隐式移动 |
| 扩展名 | 文件未写扩展名时自动补 `.md`；写了 `.md` / `.markdown` 则原样使用 |

验证：右键 `reference/architecture.md` 的「重命名文件」，弹窗只显示 `architecture.md`，说明为「只改文件名，位置不变。」；文件夹同样只显示 `cookbook`，位置固定在 `reference` 下。

### 第五轮（demo 丰富，0.2.0）

| 功能 | 实现 | 验证 |
| --- | --- | --- |
| 未保存保护 | `openFile` 在 `dirty` 且目标不同时不再直接载入，弹三键对话框：保存并打开 / 放弃修改 / 取消；`Ctrl+E` 在有脏数据时拒绝切回视图 | 编辑后点 README → 弹窗出现；点「保存并打开」→ 改动落盘且切到 README |
| 记住上次状态 | `localStorage['dsh-knowledge:ui:' + root]` 存 `{selected, expanded[]}`；挂载时恢复 | 切到插件面板再切回 → 仍在 `jobs`，目录仍展开 |
| 刷新 | 工具栏「刷新」：重读 `/status`、`/tree`，并在非脏时 `loadFile(selected)` | 点击后提示「已刷新」，外部新增的页面出现在树里 |
| 移动 | 右键「移动到…」：输入目标目录（留空为根），`POST /rename` 移动；禁止把目录移入自身 | 对话框标题「移动文件」、预填当前父目录、说明「文件名不变」 |
| 新建文件夹 | 工具栏按钮 + 右键菜单，`POST /mkdir` | 由右键菜单已有路径复用 |
| 任务列表 | `renderList` 识别 `[ ]` / `[x]`，渲染只读 checkbox | 临时页截图：已勾选、未勾选、嵌套、普通条目、表格都对 |
| 字符数 | docbar 显示 `字符数 · KB · 时间` | jobs 页显示 25,827 字符 |
| 反向链接 | 宿主 `GET /backlinks?path=` 扫描全部 md，匹配相对链接与 `[[双链]]`；客户端在正文底部列出 `路径:行号` | jobs 页显示「被 5 篇页面引用」并可点；README 显示「被 1 篇页面引用 INDEX.md:7」 |

版本：`package.json` 与 `status.version` 升到 `0.2.0`（demo，未发布 npm / 未打 tag）。

### 第六轮（知识库根目录可配置）

现状：默认 `~/.dsh/knowledge`，在 Windows 上即 `C:\Users\Lenovo\.dsh\knowledge`；此前只存在于
bundle 自带的 `cordis.patch.yml`，profile 里没有覆盖项，也没有界面入口。

| 改动 | 说明 |
| --- | --- |
| 宿主 `POST /settings { root }` | 用 `ctx.get('configEditor').edit(ctx.fiber.entry, current => ({...current, root}))` 把新根目录写进 profile 覆盖层；先解析 `~` 与相对路径 |
| 找不到配置条目时 | 回退到 `editor.entries()` 里 `name === 'dsh-knowledge'` 的条目；都没有则报 `SETTINGS_UNAVAILABLE` |
| 工具栏「设置」 | 弹窗预填当前绝对路径，提交后轮询 `/status` 直到 `root` 变化，再清空选择、重读目录树 |
| 切换语义 | 新目录首次使用时自动建 `README.md` / `INDEX.md`；旧目录文件不移动，切回去仍在 |

验证：设置 `D:\dev\kb-test` → 面板提示「已切换根目录: D:\dev\kb-test」，树里出现新建的 INDEX/README，
profile 的 `cordis.patch.yml` 末尾出现 `id: dsh-knowledge` 的 `root` 覆盖项；再切回
`C:\Users\Lenovo\.dsh\knowledge`，回到 100 篇页面与之前打开的 README。测试目录已删除。

### 第七轮（设置弹窗样式）

反馈：配置框样式不行。原因：`.dsk-input` 是为工具栏的 flex 行写的（`flex:1`），放进不设宽度的
块级弹窗里退化成浏览器默认的窄 input，长路径被截成 `…\Lenovo\.dsh\knowledge`；弹窗固定 420px 也偏窄。

| 改动 | 说明 |
| --- | --- |
| 弹窗基础尺寸 | 440px，`max-width: min(92vw, 640px)`；新增 `wide` 变体 600px 供设置用 |
| 输入框 | `.dsk-modal .dsk-input { display:block; width:100%; box-sizing:border-box }`，所有弹窗（新建/重命名/移动/设置）统一受益 |
| 当前根目录块 | 设置弹窗里单独一块只读代码区显示完整当前路径（等宽、可折行、可选中复制） |
| 按钮 | 取消 / 填入默认位置（把输入填成 `~/.dsh/knowledge`，需再点确认） / 切换根目录 |
| 其他 | 标题 15px、描述 13px、圆角 12px、actions 对齐与间距 |

验证：1792×963 窗口下重开弹窗，当前路径与输入框均完整显示 `C:\Users\Lenovo\.dsh\knowledge`，无截断。

### 第八轮（导入自有 Markdown + 记录阅读位置，0.3.0）

| 功能 | 实现 | 验证 |
| --- | --- | --- |
| 导入弹窗 | 工具栏「导入…」→ `ImportDialog`：选择 Markdown 文件… / 选择文件夹… / 导入 DSH 内置文档 | 弹窗三个选项显示正常 |
| 文件导入 | 隐藏 `<input type="file" multiple accept=".md,.markdown,.txt">`，`file.text()` 读出内容后 `POST /import-files`；宿主写入 `imports/<YYYY-MM-DD_HH-mm-ss>/`，冲突追加 `-1`、`-2` | 导入 `D:\dev\import-test.md` → 提示「已导入 1 篇到 imports/2026-12-14_14-44-55」，树展开并打开该页，任务列表 / 正文正常 |
| 文件夹导入 | 第二个隐藏 input 带 `webkitdirectory`，用 `webkitRelativePath` 保留子目录 | 与文件导入共用同一接口（走的是同一段 `doImportFiles`） |
| 导入规则 | 仅 .md/.markdown/.txt（.txt 目标名改 .md）；单文件 ≤ 2 MB，一次 ≤ 30 MB；路径清理非法字符 / 保留名 / `..`；返回 `{dir, imported, files, skipped}` | — |
| 导入后 | 刷新树并展开 `imports` 与目标目录，自动打开导入的第一篇 | 截图确认 |
| 阅读位置 | `localStorage['dsh-knowledge:pos:' + root] = { 页面路径: scrollTop }`；`.dsk-content` 的 `onScroll` 300ms 防抖写入；`doc / mode / selected` 变化后恢复，恢复后 150ms 内忽略滚动事件避免把 0 写回去；仅 view 模式记录 | 111,648 字符长文滚到「3.2.3 隔离与拦截」→ 切 README 再切回，同一位置；切到插件面板再切回知识库，同一位置 |

清理：测试用的 `imports/` 目录和 `D:\dev\import-test.md` 已删除；`_meta/.trash` 与用户自己的 `01-学习` 未动。

### 第九轮（LaTeX，0.4.0）

选型：**Temml 0.14.1（MIT）**，TeX → MathML。`temml.min.js` 166 KB（比 KaTeX 273 KB + 260 KB 字体 + 25 KB CSS 小得多），
输出 Chromium 原生 MathML，不需要字体文件。

构建结构变化：

- `src/client.js` 成为客户端源码；`tools/build-client.mjs` 把 `vendor/temml.min.js` 注入源码里的
  `/*__INLINE_TEMML__*/` 占位符，生成 `client.js`（约 231 KB）。`npm run build` 即运行它。
- vendor 的 `var temml = function(){...}()` 落在 `factory(require)` 函数作用域内，成为局部变量 `temml`。

解析规则：

| 形式 | 处理 |
| --- | --- |
| `$$...$$`（单行或多行） | 块级公式 → `<div class="dsk-math-wrap"><span class="dsk-math-block"><math>…` |
| `\[...\]`（单行或多行） | 同上 |
| ```` ```math ```` / ```` ```latex ```` / ```` ```tex ```` | 围栏内容当块级公式，不显示成代码 |
| `$...$` | 行内公式：开 `$` 后不能是空白，闭 `$` 前不能是空白；`\$` 转义、反引号内不解析 |
| `\(...\)` | 行内公式 |
| 段落收集 | 遇到行首 `$$` / `\[` 时截断段落，让块级公式成立 |

渲染：`temml.renderToString(tex, { displayMode, throwOnError: false, annotate: false })` 的结果通过
`dangerouslySetInnerHTML` 放进 `span.dsk-math-inline` / `span.dsk-math-block`；抛错时回退为
`code.dsk-math-error` 并带 `title` 显示错误。块级外层 `overflow-x:auto`，长公式可横向滚动。
math 字体栈 `"Cambria Math", "STIX Two Math", "Noto Sans Math", math`。

验证（临时页 `tmp-math-test.md`，测后已删）：

- 行内 `$E = mc^2$`、`$\frac{a}{b}$`、`\(x^2+y^2=z^2\)` 都渲染出公式
- `花 $5 买两个，一共 $10` 保持纯文本，没有误判
- `$$ \int_0^1 x^2 dx = \frac{1}{3} $$` 与 `\[ \begin{pmatrix}…\end{pmatrix} \]` 正常显示
- ```` ```math ```` 的求和公式渲染，```` ```bash ```` 里的 `$HOME`、`$5` 原样
- 行内代码 `` `$x$` `` 与转义 `\$10` 均不被渲染
