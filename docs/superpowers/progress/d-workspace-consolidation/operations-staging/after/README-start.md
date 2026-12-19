## 固定 D 盘启动 Learning Studio

源码、构建和启动目录统一为 `D:\proj\learning_stack\apps\learning-studio`。从任意工作目录运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\proj\learning_stack\scripts\start-learning-studio.ps1
```

默认端口 4450，先构建 D 项目的网页资源，再启动现有 CFA 学习服务。保持原数据目录 `D:\proj\learning_stack\data`、运行目录 `.learning-studio\cfa-adaptive`、课程 `cfa--level-1` 和应用内 `.env`。AI 超时默认 240000 ms，可用 `-AiTimeoutMs` 指定。

只检查解析出的路径（不加载 `.env`、不构建、不启动服务）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\proj\learning_stack\scripts\start-learning-studio.ps1 -CheckOnly
```

已有 D 网页构建可使用 `-SkipBuild`；需要其他端口时加 `-Port 4451`。入口不会自动停止现有服务，也不会根据端口杀进程。迁移后 D 的 `scripts\start-cfa-learning.ts` 必须存在；缺文件时会明确失败，不能转回历史 C 副本。

本段为 README 合入候选，建议追加到应用 README 的本地运行说明中；不要替换其既有内容。
