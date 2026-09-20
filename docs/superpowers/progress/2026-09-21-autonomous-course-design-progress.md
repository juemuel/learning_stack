# Autonomous Course Design Progress

计划：[2026-09-21-autonomous-course-design-plan.md](../plans/2026-09-21-autonomous-course-design-plan.md)  
设计：[2026-09-21-autonomous-course-design-design.md](../specs/2026-09-21-autonomous-course-design-design.md)  
状态：`not-started`（Plan 已完成，等待执行方式确认）

| Task | 内容 | 状态 | Commit | 验证 | 风险/备注 |
|---|---|---|---|---|---|
| 1 | CourseSeed、Contract identity、独立 ContractStore | not-started | — | — | 先裁定 Contract 独立持久化 |
| 2 | AI Contract 推导与确定性 Contract Gate | not-started | — | — | 不引入学科词表 |
| 3 | Contract Draft/Approve 与 SyllabusService API | not-started | — | — | 已确认 Contract 可无大纲恢复 |
| 4 | SyllabusDraft/Revision 绑定 ApprovedContract | not-started | — | — | 历史 revision 只读兼容 |
| 5 | VersionSnapshot contractRevisionId 溯源 | not-started | — | — | 生成、读取、恢复均校验 identity |
| 6 | 无前置问卷 Web 流程与跨学科验收 | not-started | — | — | Contract 摘要确认暂停点 |
| 7 | 全量回归、文档和最终收口 | not-started | — | — | `pnpm test/typecheck/build` |

## 执行记录

- 2026-09-21：设计规范获批准，附 4 条 Plan 裁定。
- 2026-09-21：完成 Plan，明确 Contract 独立存储、快照绑定和跨学科夹具策略。
