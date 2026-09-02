# Learning Studio — Slice 1（基础与只读导入）

本地学习与制作工作区。Slice 1 只提供**只读的旧课程导入**：扫描 `data/` 下的课程目录，
规范化旧状态并展示，legacy HTML（学习页/总结页/进度页）只能在无权限的沙箱 iframe 中打开。
本 slice **不会写入或修改 `data/` 下的任何文件**，也**不会保存学习进度**。

## 本地运行

```powershell
cd apps/learning-studio
pnpm install
pnpm dev       # 开发模式：Vite(4311) + API(4310)，带热更新
```

生产模式：

```powershell
cd apps/learning-studio
pnpm build     # 构建 web 与 server 到 dist/
pnpm start     # 单进程同时提供 web 与 API
```

默认访问地址：**http://127.0.0.1:4310**

## 常用命令

```powershell
pnpm test       # Vitest 全部测试
pnpm typecheck  # web + server 双 tsc 检查
pnpm build      # vite build + tsc 编译 server
```

## 只读导入行为

- 启动 / 点击「重新扫描」时会遍历 `data/` 下所有课程目录，读取 `course-state.json` 并规范化状态。
- 课程状态（`planned`/`current`/`teaching`/`version-completed`/`mastered` 等）会映射为
  `not-started` / `in-progress` / `reviewing` / `needs-review` / `mastered`。
- 无法解析的状态文件会给出 `INVALID_STATE_FILE` 警告；旧状态会给出 `UNKNOWN_STATUS` 警告；
  引用了但未生成对应 HTML 的版本会给出 `MISSING_LEGACY_FILE` 警告。
- 警告不会中断扫描，也不会写入 `data/`。

## 沙箱限制

Legacy HTML 只在满足以下 CSP 的 iframe 中打开：

```text
sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:
```

- iframe 使用 `sandbox=""`（无 `allow-scripts` / `allow-same-origin`），脚本与顶层导航被禁用。
- 服务端通过词法 + `realpath` 双重校验包含关系，并捕获读取错误返回 404，防止目录穿越与绝对路径泄露。
- 任何旧版页面都无法获得权限或写入本地状态——它只是被展示。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `LEARNING_STUDIO_HOST` | `127.0.0.1` | 监听地址 |
| `LEARNING_STUDIO_PORT` | `4310` | 监听端口（1–65535） |
| `LEARNING_STUDIO_DATA_DIR` | `<仓库根>/data` | 数据根目录，必须位于仓库根内 |
| `LEARNING_STUDIO_RUNTIME_DIR` | `<仓库根>/.learning-studio` | 运行时/草稿目录（本 slice 仅占位） |

配置绝不读取 `HOME` 或 `CODEX_HOME`。

## 工作区

- **学习**（`/learn/courses`）：课程卡片、课程详情、版本与 legacy 学习入口、沙箱查看器。
- **制作**（`/author/courses`）：只读导入报告（摘要 → 按课程分组 → 按代码聚合 → 技术详情折叠）。

## 说明

- 课程进度、连续天数、统计等目前**一律不展示**——Slice 1 不保存学习进度。
- UI 为占位视觉方向，正式视觉由独立的设计审批流程决定。
