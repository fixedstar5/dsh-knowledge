# DSH 知识库插件（dsh-knowledge）方案 v1

> 目标：在 DSH 内部直接读、写、搜 Markdown 知识库，文件落在 Windows 文件系统上，
> 不依赖 Typora / VS Code / Obsidian；打包成可分发社区的 DSH bundle。

## 1. 边界

做：

- DSH Web/桌面界面里一个独立主面板（侧边栏图标进入），浏览目录树、看渲染后的 md、就地编辑保存。
- 新建 / 重命名 / 删除页面与文件夹，全文搜索。
- 知识库默认根目录 `%USERPROFILE%\.dsh\knowledge`，可在插件配置里改。
- 同目录结构可被 agent 通过工具读写（查文档、写笔记）。
- 一条命令把 DSH 自带官方中文文档导入知识库（给用户和我们自己用）。

不做（v1）：

- 不做双链图谱、不做多人同步、不做二进制附件预览。
- 不复用 Obsidian vault 语义（`[[wikilink]]` 只做解析跳转，不建索引库）。

## 2. 已核实的技术事实（本机 0.3.0-rc.1 实测）

| 事项 | 结论 |
| --- | --- |
| 全页面板挂载点 | `main`（keyed slot，key = 侧边栏条目 id，已占用 `conversation`/`plugins`/`schedules`/`forge-review`） |
| 侧边栏入口 | `sidebar.panellist`（list，id 对应 main 的 key；sidebar 自己渲染按钮和选中态，owner props 只有 `{ size, active }`） |
| 客户端半 | `dsh.client` + `exports['./client']`，文件格式为 `window.__ModuleLoader__.load({ id, factory(require) })` |
| 客户端可用能力 | `React`（经 `require('react')`）、`ctx.slots`、`ctx.locale`、`ctx.theme`、`ctx.layout`、`ctx.effects` 等 Cordis 上下文 |
| 宿主半 | `export function apply(ctx, config)`；`ctx.webServer.register({ kind, path, handler })` 注册 HTTP 路由 |
| 文件系统 | 宿主半直接用 `node:fs`（Electron 主进程权限），无需额外沙箱授权 |
| 主题 | 只允许 `--dsw-alias-*` token（`bg-base` / `bg-layer-1` / `border-l1` / `label-primary` / `brand-primary` 等） |
| 国际化 | `ctx.locale.register(ns, dict)` + `ctx.locale.bind(ns)`，附 `locale/en.json`、`locale/zh.json` |
| 已装第三方插件的做法 | `dsh-whale-widget`、`@linxin666/dsh-remote-web-ui` 都是「宿主 `webServer.register` 路由 + 客户端 bundle 相对路径 fetch」，可作范本 |

## 3. 架构

```
dsh-knowledge/
├── package.json          dsh.bundle.patch + dsh.client
├── cordis.patch.yml      insert 两行：host 插件、client 插件
├── index.js              宿主半：fs CRUD + HTTP 路由 + agent 工具 + Config
├── client.js             客户端半：main 面板 + 侧边栏图标（单文件，无构建）
├── locale/{en,zh}.json   meta.title / meta.description / 界面文案
├── icon.svg
├── docs/DETAIL.md        插件市场详情页
└── tools/import-docs.mjs 从 app.asar 导入官方文档（一次性脚本）
```

宿主半职责：

- 解析根目录（Config `root`，默认 `~/.dsh/knowledge`），首次启动时创建并写入欢迎页。
- 路径安全：所有入参路径 `path.resolve` 后必须仍在根目录内，拒绝 `..` 越界与符号链接逃逸。
- 路由：`/dsh-knowledge/api/*`（prefix），JSON over HTTP，仅回环请求放行。
- agent 工具：`knowledge_list` / `knowledge_read` / `knowledge_write` / `knowledge_search`。

客户端半职责：

- `sidebar.panellist` 注册 `knowledge` 图标；`main` 注册 key `knowledge` 面板。
- 面板三栏：目录树 / 文档视图 / 编辑器（编辑态替换视图）。
- 渲染：内置轻量 markdown 渲染（标题、列表、表格、代码块、引用、链接、加粗斜体），
  链接点击拦截：站内相对链接与 `[[双链]]` 在同一面板内跳转。
- 保存：`Ctrl+S` 与按钮；脏标记；保存后刷新树。

## 4. 数据流

```
client (React) --fetch /dsh-knowledge/api/tree--> host (fs.readdir)
               --fetch .../read?path=...-------> host (fs.readFile)
               --fetch .../write (POST)--------> host (fs.writeFile + 原子替换)
agent tool knowledge_read  --------------------→ 同一个 service 方法（唯一实现）
```

规则：一个操作只实现一次（宿主 service 方法），HTTP 路由与 agent 工具都是薄封装。

## 5. 界面（v1）

```
┌ 知识库 ────────────────────────────────────────────┐
│ [搜索…]            [＋新建] [↻]      [查看|编辑]    │
├──────────────┬─────────────────────────────────────┤
│ ▸ 01-入门    │  # 标题                             │
│   ▸ 会话     │  正文（渲染后）                     │
│     · 压缩   │                                     │
│ ▸ 02-工具    │  —— 或编辑态 ——                     │
│              │  [ textarea 全宽，等宽字体 ]        │
└──────────────┴─────────────────────────────────────┘
```

## 6. 里程碑

1. **M1 骨架可跑**：宿主路由 + 客户端面板 + 读写单个文件，装进 profile 能看见面板（先验证挂载点和 fetch 通路）。
2. **M2 完整 CRUD**：树、新建、重命名、删除、搜索、脏标记与保存。
3. **M3 渲染**：markdown 渲染 + 站内链接跳转 + frontmatter 顶部折叠。
4. **M4 agent 工具**：四个工具，和 UI 共用同一实现。
5. **M5 内容与分发**：导入官方文档脚本、欢迎页、README、DETAIL.md、图标、locale。

## 7. 风险与备选

| 风险 | 备选 |
| --- | --- |
| `main` / `sidebar.panellist` 组合在插件侧不可用 | 退到 `settings.section` 独立设置页（空间小），或 `shell.overlay` 全屏弹层 |
| 路由鉴权在桌面端拒绝同源 fetch | 改为不加 `auth` + 只监听回环地址校验；参考 whale 的自家 fence |
| 手写 markdown 渲染质量不足 | 引入 esbuild + markdown-it，打成单 bundle |

## 8. 待确认

- 插件包名：`dsh-knowledge`（社区通用）还是 `@你的scope/dsh-knowledge`。
- 根目录默认值：`~/.dsh/knowledge`（推荐，升级不丢）还是安装目录下 `knowledge/`。
- 是否 v1 就带「从内置文档导入」按钮（会把 756 篇官方中文文档复制进知识库）。
