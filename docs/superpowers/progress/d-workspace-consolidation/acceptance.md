# D 盘统一运行验收

2026-10-12：源码、构建、启动统一为 `D:/proj/learning_stack`。4450 已由固定 D 入口启动；C 历史副本保留为参考，未更改。

原因：历史部署脚本显式以 C 工作副本为 working directory，虽然 data/runtime/env 指向 D，但源码与网页资源仍来自 C。D 的修改因此未进入服务。

完成 381 个 scoped source 文件整合：保留 D 新增文件及最新版本筛选、继续学习界面，承接完整工作台/归档/预览/课程返回/逐 Activity 功能。原 D 文件完整备份于 before/，所有冲突均经独立审阅；`.git`、依赖和 `.env` 不纳入覆盖。

固定入口：根 `scripts/start-learning-studio.ps1`。默认构建 D 网页后启动 D 绝对源码路径，默认 4450，保留 D data/runtime/env 与 240000ms AI timeout；复制至其他目录拒绝启动。`-CheckOnly` 只查看路径。根 AGENTS.md 规定后续仅使用 D，不复用 C 历史附件。

## 验证

- 全量默认 Vitest：166 files passed，1 skipped；1572 tests passed，5 skipped，exit0（all-tests-final.log）。默认高并发引起 Windows I/O 超时，经控制并发证实后仅限制 Windows maxWorkers4；未改 timeout/assertion/skip。
- 前后端 tsc、Vite 网页构建和 server 构建 exit0。既有大 chunk 提示仍在，不影响构建。
- 原提示词 oracle 原文哈希未变。旧测试错误比较历史 oracle 与新版检查题指导；新增历史配置输入验证原18请求，并验证当前18请求仅在三个节点的指定指导块变化，独立审阅通过。未改生产提示词。
- 新父/子 node 55036 / 56088，绝对 D start-cfa-learning.ts；旧47220 / 59500已退出。new-process-identity.json、live-launch.json及stdout记录启动证据。
- live-assets.json：HTTP HTML/JS/CSS 与 D dist/web SHA256 一致。
- 实页 course-default.txt：已完成默认、v1 details、继续学习v2；course-all.txt：全部10版本和锁定次序；course-zero-completed.txt：零完成默认全部，返回创作记录。
- workbench-current.txt、workbench-archived.txt、workbench.png：已有记录、七业务节点、课程预览/正式课程入口、归档按钮及归档筛选正常。此次不新增 AI 请求、不发布新课程、不修改归档状态。
- 最终 data/runtime 全1941文件 SHA256与迁移前一致，无新增/修改（data-final-diff.json）；C scoped源文件未改（final-source-hashes.json）。

后续从 D 根目录执行 `./scripts/start-learning-studio.ps1`；已有服务占用端口时会报错，脚本不盲杀进程。前端源码修改后需重新构建并重启，默认固定入口会完成构建。

审阅：design-plan-review、merge-review、operations-rereview、golden-config-review、integrated-predeploy-review；final-review 最终部署证据独立审阅 PASS，迁移完成。
