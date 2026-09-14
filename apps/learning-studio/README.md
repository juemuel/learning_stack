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

## AI 运行时（S-A/S-B）

### 环境变量（AI provider）

| 变量 | 说明 |
| --- | --- |
| `LEARNING_STUDIO_AI_BASE_URL` + `LEARNING_STUDIO_AI_MODEL` | 配置后启用真实 AI（OpenAI 兼容 `POST {base}/chat/completions`）；二者缺一 → 大纲/版本生成返回 `503 AI_UNAVAILABLE`，绝不静默回落模板 |
| `LEARNING_STUDIO_AI_API_KEY` | 可选；默认以 `Authorization: Bearer` 发送 |
| `LEARNING_STUDIO_AI_AUTH_HEADER=api-key` | Dots 等 provider 使用 `api-key: <key>` 时设置；省略则使用 Bearer |
| `LEARNING_STUDIO_AI_TIMEOUT_MS` | 可选；默认 30000 |
| `LEARNING_STUDIO_OUTLINE_GENERATOR=fake` / `LEARNING_STUDIO_VERSION_GENERATOR=fake` | 显式开发离线模式（确定性 Fake）；测试经 `buildServer` 注入同等效果 |

### 大纲/版本生成的 AI 请求计量（Generic Learning Design Contract，2026-09-14）

- **初次大纲生成按两次 AI provider 请求计量**：先推导 LearningDesignContract（学习设计契约），
  再生成含该契约的完整大纲；两阶段共享同一 provider 与 RPM/并发预算。大纲微调同样先
  重新推导契约再整份再生。
- **Contract 阶段失败时不调用大纲阶段**：整体按受控失败处理（503/502 语义不变），绝不回落模板。
- **用户参考资料（可选，只来自请求输入）**：至多 4 条、每条内容 4,000 字符、进入 prompt 的
  资料总量 12,000 字符，以显式分隔标记包裹；参考资料参与幂等请求指纹。
- **语义审查（LearningDesignReviewer）当前未配置**：内容生成只经过确定性质量门
  （Schema/引用闭合 + 契约自洽 + 声明负载上限），服务以 `reviewMode` 显式暴露
  "deterministic-only"，不假装完成语义审查。

SSRF 守卫：AI endpoint 仅允许公网 http/https；固定已验证 IP 直连、拒绝重定向与数字字面量 host。

服务端启动时会读取 `apps/learning-studio/.env`（显式进程环境变量优先）。Dots OpenAI 兼容配置示例：

```env
LEARNING_STUDIO_AI_BASE_URL=https://note3-prev-api.askdiandian.com/v1
LEARNING_STUDIO_AI_MODEL=dots3-note-prev
LEARNING_STUDIO_AI_API_KEY=your-key
LEARNING_STUDIO_AI_AUTH_HEADER=api-key
```

### 运行时布局

```text
.learning-studio/
├── authoring/events.jsonl        # 幂等事件（大纲激活 + 版本生成 attempt），末行截断自动隔离 *.corrupt
├── authoring/jobs.jsonl          # 生成 Job（append-only，状态机 queued→running→succeeded/failed/recovery-required）
├── syllabus/<courseId>/          # course.json / draft.json / current.json / rev-N（原子包）
├── versions/<courseId>/<syl>/<bp>/snap-<id>/.   # 不可变 Version 快照（manifest/content/questions）
├── learning/sessions|progress/   # LearningSession 与主线进度
└── quarantine/                   # 损坏/身份不符的包隔离区（保留证据，交运维裁决）
```

### 启动恢复

每次启动依次执行 authoring → syllabus → generation 三个恢复器：临时目录清理、事件对账
（激活闭环补 completed；生成 Job queued 续跑、running 按快照/manifest/事件对账为
succeeded / failed(retryable) / recovery-required+隔离）。损坏状态 fail-closed，不自动改写。

## 说明

- 课程进度、连续天数、统计等目前**一律不展示**——Slice 1 不保存学习进度。
- UI 为占位视觉方向，正式视觉由独立的设计审批流程决定。
