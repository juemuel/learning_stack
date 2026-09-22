# Activity Teaching Page Progress

计划：[2026-09-22-activity-teaching-page-plan.md](../plans/2026-09-22-activity-teaching-page-plan.md)  
设计：[2026-09-22-activity-teaching-page-design.md](../specs/2026-09-22-activity-teaching-page-design.md)  
状态：`in-progress`（Task 0 done，基线全绿）

| Task | 内容 | 状态 | Commit | 验证 | 风险/备注 |
|---|---|---|---|---|---|
| 0 | 计划落盘 + 基线回归 | done | docs: activity teaching page plan and progress scaffold | `pnpm test`（528 passed / 5 skipped） | 基线全绿 |
| 1 | Activity 轨道与单 Activity 退化 | not-started | — | — | 纯前端，无 API 改动 |
| 2 | 锚点题就地渲染 | not-started | — | — | 暂停点①：视觉验收 |
| 3 | AI 增强判定（aiEnhanceFeedback） | not-started | — | — | 暂停点②：降级/隐私/锁语义复核 |
| 4 | judgedBy 标注 + 提示词引导 + 收尾 | not-started | — | — | 暂停点③：最终回归收口 |

验证命令：`pnpm test` / `pnpm typecheck` / `pnpm build`

## 执行记录

- 2026-09-22 Task 0 done：基线回归全绿（528 passed / 5 skipped）；计划「关键实现缝隙」已逐条对拍代码确认（submitAttempt 现状全程持锁、judgeAnswer 精确匹配、aiEnhanceFeedback 停留 schema、placement 为 unknown、Collapse/grid 断点先例在位）。
