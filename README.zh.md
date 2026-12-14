# dsh-knowledge

在 DeepSeek Harness 内部浏览、编辑、搜索 Markdown 知识库的插件。

文件就是磁盘上的普通 `.md`，不经过数据库，任何编辑器都能同时打开。

![知识库面板](docs/preview.png)

## 特性

- 独立主面板 + 侧边栏入口
- 目录树、渲染视图、就地编辑、`Ctrl+S` 保存
- 新建 / 重命名 / 删除（回收站）/ 全文搜索
- 文件与文件夹各自独立的右键菜单：文件是「打开 / 重命名文件 / 删除页面」，文件夹是「新建页面 / 新建文件夹 / 重命名文件夹 / 删除文件夹」
- 未保存修改保护：切换页面时提示「保存并打开 / 放弃修改 / 取消」
- 移动到…、新建文件夹、刷新（重新读盘）
- 反向链接：每页底部列出引用它的页面（相对链接与 `[[双链]]`）
- 记住上次打开的页面与展开的目录
- 任务列表 `- [ ]` / `- [x]`、字符数统计
- 导入自己的 Markdown：「导入…」→ 选择文件 / 选择文件夹（保留子目录），落到 `imports/<时间戳>/`；支持 .md / .markdown / .txt（.txt 改名为 .md），单文件 ≤ 2 MB
- 阅读位置：按知识库根目录记住每个页面滚动到哪里，切页面、切面板、重启后回来接着读
- LaTeX 公式：`$...$`、`$$...$$`、`\(...\)`、`\[...\]` 与 ```` ```math ```` 围栏经 Temml 转成 MathML 渲染；代码块、行内代码、`$5` 这类金额不受影响
- 一键导入 DSH 内置官方中文文档到 `reference/`（本机实测 97 篇，增量同步，手改过的页面不会被覆盖）
- 向 agent 暴露 `knowledge_list` / `knowledge_read` / `knowledge_write` / `knowledge_search`
- 零运行时依赖：不 import 任何 `@deepseek-ai/*` 包，`dsh-tools` 缺失时自行注册工具定义

## 安装

在 DSH 的「插件」页面选择「添加插件」，指向本目录；或安装后由 Plugin Manager 链接本目录。
安装即生效，无需重启。

## 配置

```yaml
- insert:
    - id: dsh-knowledge
      name: 'dsh-knowledge'
      config:
        root: '~/.dsh/knowledge'
        # docsRoot: 'D:\dsh\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\docs'  # 可选，导入源
        # maxFileBytes: 2097152
```

`root` 默认 `~/.dsh/knowledge`；写相对路径时按当前进程目录解析。目录会在首次启动时创建，并写入 `README.md` 与 `INDEX.md`。

也可以不改 YAML：点面板工具栏的「设置」，填绝对路径（或以 `~` 开头）确认即可。值通过 DSH 的
configEditor 写进 profile 的 `cordis.patch.yml` 覆盖层，插件升级不会丢。切换不会移动旧目录里的文件。

## 目录约定

```
knowledge/
├── INDEX.md
├── reference/       导入区，增量同步
└── _meta/
    ├── import-manifest.json
    └── .trash/
```

## 限制

- 只处理 `.md` / `.markdown` 文本；图片链接显示为占位文字。
- 渲染器不执行原始 HTML。
- 公式用 Chromium 原生 MathML 渲染（没有 KaTeX 那套字体）；复杂宏支持以 Temml 为准。
- 界面不会监听磁盘变化：外部改了文件，重新点开该页才会看到。
- 保存带 `expectedMtime` 冲突检测，但只提示、不自动合并。
- 删除进入 `_meta/.trash/`，不会自动清理。

## 开发

`index.js` 是宿主半。客户端半是生成的：改 `src/client.js`，然后运行 `node tools/build-client.mjs`
（或 `npm run build`），它会把 `vendor/temml.min.js` 内联进去并写出 `client.js`。之后对插件行
重新启用（插件 → 该行 → 启用）触发重组即可热更新。
