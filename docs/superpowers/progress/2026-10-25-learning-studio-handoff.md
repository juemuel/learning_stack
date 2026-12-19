# Learning Studio 阶段收口与续作交接

收口日期：2026-10-25。用户要求先收口代码、结束服务，后续再继续推进。

## 当前状态

- 唯一源码工作区为 `D:/proj/learning_stack`，应用为 `apps/learning-studio`；保持当前 master 和全部工作区修改，未提交或推送。
- 工作区还包含本轮之前的其他改动；保留原样，不将混合改动批量纳入一次提交。未清理历史 C 副本、`.pnpm-store`、课程档案或运行记录。
- 正式服务已关闭：停止前再次核实 PID 49412 为 D 盘 `scripts/start-cfa-learning.ts`、D data/runtime/.env、端口 4450；生成/工作台任务 BusyCount=0，助教 activeRequests=0。停止后 4450 无监听。
- 隔离验收 4458 已在上轮关闭，旧样例 4457 亦已关闭。
- 原有 2632 个 runtime 文件逐项 SHA256 与本轮开始时一致；当前总计 2633 文件，另有一个已保存的 `tutor/threads` 记录，一并保留。未读取或输出凭据内容，未删除任何问答。

## 已完成的功能

1. 学习首页与误区档案：下一章、到期复习、真实错题记录、学习/制作导航分离。
2. 原课程可见性与学习证据：首页保留旧课程入口；章节完成页汇总实际作答、订正和仍需练习的检查点；缺少旧历史时如实提示。
3. 就地追问助教：当前活动及展开回看内引用正文、提问、换例子；每个新问题从提示开始，由学习者推进至思路引导和完整讲解；问答独立持久化，刷新恢复，失败显式重试。

功能以既有真实记录和固定内容来源为依据，助教不改变判题、完成状态、复习调度或学习证据。旧 HTML 保持只读。

## 验证基线

最后一次源码验证通过：179 个测试文件通过、1 个文件跳过；1643 项测试通过、5 项跳过。`pnpm typecheck`、`pnpm build`、`git diff --check` 均通过。

全量命令（在 D 应用目录）：

```powershell
pnpm exec vitest run --testTimeout=15000 --maxWorkers=4
pnpm typecheck
pnpm build
```

全量测试使用普通系统临时目录；沙箱可能限制原子 rename、硬链接或本地回环网络，不要为此改动生产代码或断言。仅文档收尾后再次检查 diff，无产品源码变化，因此不重复全量构建。

独立审阅已修复草稿清理、延迟 GET 覆盖回复及网络不确定重试的变体。助教 UI 11 项、助教专属共 23 项回归；桌面与 390px 手机验收通过。构建仍有现有主包超过 500kB 的提示。

## 下次恢复

在 PowerShell 运行规定启动器即可，默认构建 D 盘网页资源并使用现有课程、runtime 和配置：

```powershell
& "D:\proj\learning_stack\scripts\start-learning-studio.ps1"
```

先检查路径可使用 `-CheckOnly`。正式入口为 `http://127.0.0.1:4450/learn`；目前按用户要求保持关闭。不要从历史 C 副本启动，也不要因端口占用直接停止未知进程。

下一次优先查看已保存的助教问答及实际学习反馈，评估提示是否足够启发、例子是否恰当，再决定教学提示调整或补弱练习的下一阶段范围。接口、持久化和交互已验证；未把离线假模型验收当成真实教学质量认证。

## 相关记录

- [第一轮学习体验](2026-10-25-learning-experience-round-one.md)
- [第二轮课程与学习证据](2026-10-25-learning-evidence.md)
- [第三轮就地追问助教](2026-10-25-contextual-tutor.md)
- [最终测试日志](contextual-tutor-tests-final.log)

代码入口：`src/modules/tutor`、`src/shared/tutor-contracts.ts`、`src/web/components/ActivityTutor.tsx`；详细范围与接口见第三轮设计和计划。
