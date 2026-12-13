# 知识库

在 DSH 里直接读写 Markdown 知识库，不需要 Typora、VS Code 或 Obsidian。

## 能做什么

- 侧边栏打开独立面板：左侧目录树，右侧渲染后的文档。
- 点「编辑」就地改，`Ctrl+S` 保存回原文件；新建、重命名、删除、全文搜索。
- 文件就是磁盘上的 `.md`，任何编辑器都能同时打开，git 也能直接版本化。
- 内置导入：把 DSH 自带的官方中文文档复制进 `reference/`（默认过滤迁移指南与超大 catalog，约 97 篇），人和 agent 都能查。
- 同时向 agent 暴露 `knowledge_list` / `knowledge_read` / `knowledge_write` / `knowledge_search` 四个工具。

## 默认位置

`%USERPROFILE%\.dsh\knowledge`，可在 `cordis.patch.yml` 的 `root` 里改。

## 限制

- 只处理 `.md` / `.markdown` 文本，不预览图片和二进制附件。
- 不执行原始 HTML；Markdown 渲染器只覆盖常用子集（标题、列表、表格、代码块、引用、链接）。
- 界面不监听磁盘变化，外部修改后需重新打开页面。
- 删除默认进 `_meta/.trash/`，不会立即物理删除。
- 同一文件被外部修改后保存会提示冲突，不自动合并。
